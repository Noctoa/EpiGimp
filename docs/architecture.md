# Architecture d'EpiGimp

Document de conception de référence (issue #3). Il fixe **comment on dessine, compose et annule**, pour que les issues suivantes s'appuient dessus au lieu de tout réécrire au J5. Toute décision qui s'en écarte doit mettre ce document à jour.

## Sommaire

1. [Vue d'ensemble](#1-vue-densemble)
2. [Systèmes de coordonnées](#2-systèmes-de-coordonnées)
3. [Modèle du document](#3-modèle-du-document)
4. [Pipeline de rendu](#4-pipeline-de-rendu)
5. [Historique : pattern Command](#5-historique--pattern-command)
6. [Outils](#6-outils)
7. [Traitements lourds : Web Worker](#7-traitements-lourds--web-worker)
8. [Interface React et état](#8-interface-react-et-état)
9. [Fichiers et IPC](#9-fichiers-et-ipc)
10. [Budgets de performance](#10-budgets-de-performance)
11. [Journal des décisions](#11-journal-des-décisions)

---

## 1. Vue d'ensemble

Trois couches de code, avec une règle de dépendance stricte : **les flèches ne remontent jamais**.

```mermaid
flowchart TB
  subgraph main["src/main · processus Electron"]
    M1[Fenêtre, menu natif]
    M2[Dialogues et accès disque]
  end
  subgraph preload["src/preload"]
    P[API window.epigimp<br/>contextBridge]
  end
  subgraph renderer["src/renderer · interface"]
    R1[Composants React<br/>panneaux, boîte à outils, dialogues]
    R2[CanvasView<br/>affichage, zoom, pan, overlays]
    R3[Workers<br/>filtres]
    R4[Codecs navigateur<br/>JPEG, WebP, BMP]
  end
  subgraph core["src/core · moteur (TypeScript pur)"]
    C1[ImageDocument, Layer]
    C2[Compositing, modes de fusion]
    C3[History, Commands]
    C4[Outils]
    C5[Filtres, algorithmes]
    C6[Fichiers<br/>PNG, .epg]
  end
  M1 -- IPC --> P
  M2 -- IPC --> P
  P --> R1
  R1 --> core
  R2 --> core
  R3 --> core
  R4 --> core
```

| Module         | Rôle                                                                      | Peut importer              |
| -------------- | ------------------------------------------------------------------------- | -------------------------- |
| `src/core`     | Données, algorithmes, historique, logique des outils. Testé avec Vitest.  | rien d'autre que lui-même  |
| `src/renderer` | Interface, affichage à l'écran, workers, encodage et décodage des images. | `@core/…`, API du preload  |
| `src/preload`  | Expose une API minimale et typée au renderer.                             | `electron` (contextBridge) |
| `src/main`     | Fenêtre, menu natif, dialogues, lecture et écriture de fichiers.          | `electron`, `node:*`       |

La règle « `src/core` n'importe ni Electron, ni React, ni le DOM » est **vérifiée par ESLint**. Conséquence : tout ce qui est algorithmique (compositing, flood fill, filtres, sélection, historique) est testable en Node, sans navigateur.

## 2. Systèmes de coordonnées

| Système      | Unité                              | Origine                        | Utilisé par                    |
| ------------ | ---------------------------------- | ------------------------------ | ------------------------------ |
| **Écran**    | pixels CSS (× `devicePixelRatio`)  | coin du `<canvas>` d'affichage | événements pointeur, overlays  |
| **Document** | pixels image, flottants            | coin haut-gauche du canevas    | outils, sélection, dirty rects |
| **Couche**   | pixels image, entiers pour l'accès | coin de la couche              | `Layer.getPixel/setPixel/data` |

- Le pixel `(x, y)` couvre le carré `[x, x+1) × [y, y+1)`. Son centre est en `(x + 0.5, y + 0.5)`.
- **Écran → document** : `ViewTransform { zoom, panX, panY }` (`src/core/view`, fonctions pures et testées : `screenToDoc`, `zoomAt`, `fitToViewport`, `clampPan`…). `docX = (screenX - panX) / zoom`. C'est la seule conversion utilisée par tous les outils (issue #4).
- **Document → couche** : `localX = docX - layer.offsetX`.
- Les outils reçoivent des coordonnées document **flottantes** : le pinceau en a besoin pour interpoler et anti-aliaser. Ils arrondissent eux-mêmes quand il le faut (crayon, pot de peinture).

## 3. Modèle du document

Déjà implémenté (issue #2) dans `src/core/document`.

- `ImageDocument` : `width`, `height`, `layers` (index 0 = en bas), `activeLayerId`, `foreground` / `background`.
- `Layer` : buffer `Uint8ClampedArray` RGBA **non prémultiplié**, `offsetX/Y`, `opacity`, `visible`, `blendMode`, `lockAlpha`, `name`.
- Les méthodes de mutation (`addLayer`, `removeLayer`, `moveLayer`, `setLayerProps`, `setColors`) émettent des événements typés :

| Événement     | Contenu                                     | Qui écoute                    |
| ------------- | ------------------------------------------- | ----------------------------- |
| `pixels`      | `layerId`, `rect` (document, déjà clippé)   | le renderer, pour recomposer  |
| `layers`      | ajout, suppression, déplacement, propriétés | panneau des couches, renderer |
| `activeLayer` | `layerId`                                   | panneau des couches, outils   |
| `colors`      | `foreground`, `background`                  | sélecteur de couleurs         |

**Règle :** un code qui écrit directement dans `layer.data` (outils, filtres, undo) appelle ensuite `doc.notifyPixelsChanged(layerId, rectLocal)`. Sans cet appel, l'écran ne se met pas à jour.

Ajouts prévus, au même niveau que les couches :

- `doc.selection` (issue #12) : masque 8 bits de la taille du document, `null` = tout sélectionné.
- `layer.mask` (issue #14) : masque 8 bits de la taille de la couche, `layer.maskEnabled`.

Les buffers restent **pleins** (une allocation par couche). Le découpage en tuiles sert à l'historique (§5) et au rendu (§4, issue #17), pas au stockage. Ordre de grandeur : une image de 12 Mpx occupe 48 Mo par couche, soit 480 Mo pour 10 couches, ce qui reste acceptable pour Electron.

## 4. Pipeline de rendu

### 4.1 Les étapes

```mermaid
flowchart LR
  L["Couches<br/>(RGBA non prémultiplié)"] -->|"composite(doc, rect)"| C["Buffer composé<br/>(ImageData, taille image)"]
  C -->|"putImageData(rect)"| O["Canvas image<br/>(OffscreenCanvas, taille image)"]
  O -->|"drawImage + ViewTransform"| V["Canvas d'affichage<br/>(taille du viewport)"]
  D["Damier, bordure"] --> V
  OV["Overlays d'outils<br/>sélection, contour pinceau"] --> V
```

1. **Compositing** (`compositeRect`, `src/core/render/composite.ts`) : une fonction pure qui fusionne les couches visibles, de bas en haut, en tenant compte de l'opacité, de l'alpha, du mode de fusion et (plus tard) du masque. Elle n'écrit que dans le rectangle demandé. C'est **l'implémentation de référence** : elle sert aussi à l'export, à la pipette en mode « image fusionnée » et aux tests des modes de fusion (issue #13).
2. **Canvas image** : un canvas hors écran de la taille de l'image, mis à jour par `putImageData` sur le seul rectangle sale.
3. **Canvas d'affichage** : il a la taille de la fenêtre, pas de l'image. À chaque frame, on dessine le damier, puis le canvas image avec `drawImage` sous la transformation de vue, puis les overlays. `imageSmoothingEnabled = false` au-delà de 100 % pour un rendu pixelisé.

Conséquence : **zoomer ou se déplacer ne recompose rien**, on ne fait que redessiner l'étape 3, ce qui est peu coûteux.

### 4.2 Une boucle de rendu par frame

```mermaid
sequenceDiagram
  participant P as Pointeur
  participant T as Outil actif
  participant D as ImageDocument
  participant R as Renderer
  participant F as requestAnimationFrame

  P->>T: onPointerMove (coalescés)
  T->>D: écrit dans layer.data
  T->>D: notifyPixelsChanged(id, rect)
  D-->>R: event "pixels" { rect }
  R->>R: imageDirty = union(imageDirty, rect)
  R->>F: demande une frame (une seule)
  F->>R: frame
  R->>R: composite(imageDirty) → putImageData
  R->>R: redessine le viewport
```

- Le renderer **accumule** les rectangles sales et ne traite qu'une fois par frame. Un trait rapide qui génère 10 événements entre deux frames ne coûte qu'une recomposition.
- Deux drapeaux distincts : `imageDirty` (un rectangle à recomposer) et `viewDirty` (zoom, pan, overlay : il suffit de redessiner).
- L'union de plusieurs rectangles peut couvrir une grande zone vide (deux points aux coins opposés). On s'en contente pour la Phase 1. L'issue #17 remplacera l'union par une liste de tuiles de 256 × 256.

### 4.3 Canvas 2D d'abord, WebGL ensuite si besoin

- **Phase 1 (MVP)** : compositing CPU en TypeScript et affichage en Canvas 2D. C'est simple, exact et testable.
- **Phase 2 (issue #17)** : si les benchmarks montrent que la latence du pinceau dépasse 16 ms sur 12 Mpx × 10 couches, on ajoute un compositeur WebGL (une texture par couche, un shader par mode de fusion). Il implémente la même interface :

```ts
interface Compositor {
  /** Recompose `rect` (coordonnées document) dans la sortie d'affichage. */
  update(doc: ImageDocument, rect: Rect): void;
}
```

Le compositeur CPU reste la référence : les tests de non-régression (issue #18) comparent le WebGL au CPU avec une tolérance par pixel.

## 5. Historique : pattern Command

### 5.1 Principe

**Toute modification faite par l'utilisateur passe par `History`.** Les méthodes de `ImageDocument` sont des primitives de bas niveau : seules les commandes, les outils (pendant un trait) et le chargement de fichier les appellent directement.

```ts
interface Command {
  /** Libellé affiché dans le panneau Historique : « Pinceau », « Nouveau calque »… */
  readonly label: string;
  /** Mémoire occupée, pour la limite de l'historique. */
  readonly byteSize: number;
  apply(doc: ImageDocument): void; // do / redo
  revert(doc: ImageDocument): void; // undo
  /** Absorbe la commande suivante si possible (glissement d'un curseur d'opacité…). */
  merge?(next: Command): boolean;
}

class History {
  /** Applique la commande puis l'empile (actions instantanées : nouveau calque…). */
  execute(cmd: Command): void;
  /** Empile une commande déjà appliquée (trait de pinceau terminé, filtre). */
  push(cmd: Command): void;
  undo(): void;
  redo(): void;
  /** Revient à l'étape `index` (clic dans le panneau Historique). */
  goTo(index: number): void;
}
```

- Le nom `apply`/`revert` évite le mot réservé `do`.
- Une nouvelle action après un undo **supprime** la branche redo.
- **Limite** : 100 étapes ou 512 Mo par défaut, configurable. Les plus anciennes sont supprimées en premier.
- `History` émet un événement `change` pour le panneau Historique et l'indicateur « modifié » (issue #8).
- `markClean()` après une sauvegarde, `isClean` pour l'indicateur « modifié ». On ne fusionne jamais par-dessus l'état sauvegardé.
- Les commandes de couches (`AddLayerCommand`, `RemoveLayerCommand`, `MoveLayerCommand`, `SetLayerPropsCommand`) et `CompoundCommand` sont dans `src/core/history`. `SetLayerPropsCommand` accepte une `mergeKey` pour regrouper un glissement continu en une seule étape.

### 5.2 Deux familles de commandes

| Famille       | Exemples                                                        | Ce qu'elle stocke                                     |
| ------------- | --------------------------------------------------------------- | ----------------------------------------------------- |
| Structurelles | ajouter, supprimer, déplacer une couche, changer ses propriétés | les valeurs avant/après renvoyées par `ImageDocument` |
| Pixels        | trait de pinceau, remplissage, filtre, collage                  | les **tuiles** touchées, avant et après               |

Les commandes structurelles s'appuient sur ce que renvoie déjà le modèle : `removeLayer` renvoie `{ layer, index }` (undo : `addLayer(layer, index)`) et `setLayerProps` renvoie les anciennes valeurs.

Les commandes désignent les couches **par identifiant** (`LayerId`), jamais par position dans la pile, puisque la pile change entre deux undo.

### 5.3 Commandes de pixels : patch par tuiles

On ne copie jamais l'image entière. La couche est découpée virtuellement en **tuiles de 64 × 64** en coordonnées locales, et on ne sauvegarde que celles qui sont touchées.

```mermaid
sequenceDiagram
  participant T as Outil
  participant S as PixelTransaction
  participant L as Layer.data
  participant H as History

  T->>S: begin(layer)
  loop chaque tampon du pinceau
    T->>S: touch(rect)
    S->>S: copie "avant" des tuiles pas encore vues
    T->>L: écrit les pixels
  end
  T->>S: commit()
  S->>S: copie "après" des tuiles touchées
  S->>H: push(TilePatchCommand)
```

- `PixelTransaction` fait du **copy-on-first-write** : la première fois qu'une tuile est touchée, on copie son état d'origine. Un trait qui repasse 50 fois au même endroit ne copie donc la tuile qu'une seule fois.
- `TilePatchCommand.revert` réécrit les tuiles « avant », `apply` réécrit les tuiles « après ». Les deux appellent `notifyPixelsChanged` sur l'union des tuiles.
- Coût : un trait qui touche 20 tuiles stocke 20 × 64 × 64 × 4 × 2 ≈ 640 Ko.
- Un trait = une commande (issue #6). Un filtre = une commande (issue #15).
- Critère de l'issue #5, testé : peindre 50 traits puis tout annuler redonne l'image d'origine au pixel près.

## 6. Outils

### 6.1 Interface

La logique des outils vit dans `src/core/tools`, **sans DOM**. Le renderer leur transmet des événements déjà convertis en coordonnées document.

```ts
interface PointerInput {
  x: number; // coordonnées document, flottantes
  y: number;
  pressure: number; // 0..1, 0.5 si la souris n'en fournit pas
  button: 'primary' | 'secondary' | 'middle';
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  time: number; // ms, pour la vitesse du trait
}

interface ToolContext {
  doc: ImageDocument;
  history: History;
  zoom: number; // ex. pour adapter la tolérance de clic au zoom
}

interface Tool<Options = unknown> {
  readonly id: string; // 'brush', 'pencil', 'eraser'…
  readonly label: string;
  readonly shortcut?: string; // 'P', 'N', 'Shift+E'
  readonly cursor: ToolCursor; // 'crosshair' | { kind: 'brush', size } | …
  options: Options; // modifiées par le panneau d'options
  activate?(ctx: ToolContext): void;
  deactivate?(ctx: ToolContext): void; // annule un geste en cours
  onPointerDown(input: PointerInput, ctx: ToolContext): void;
  onPointerMove(input: PointerInput, ctx: ToolContext): void;
  onPointerUp(input: PointerInput, ctx: ToolContext): void;
  onKeyDown?(key: string, ctx: ToolContext): boolean; // true = consommé
  /** Annule le geste en cours (Échap, pointeur perdu). */
  cancel?(ctx: ToolContext): void;
  /** Ce que le renderer doit dessiner par-dessus l'image, pour un curseur en `hover`. */
  getOverlay?(hover: Point | null): Overlay | null;
}
```

- **Overlays sous forme de données**, pas de dessin : l'outil renvoie par exemple `{ kind: 'line', from, to }` pour l'aperçu du dégradé, `{ kind: 'ellipse', rect }` pour la sélection en cours ou `{ kind: 'circle', center, radius }` pour le contour du pinceau. Le renderer les dessine en coordonnées écran. Les outils restent ainsi testables sans canvas.
- Les options sont des objets simples (`{ size, hardness, opacity }`). Le panneau « Options de l'outil » les édite et l'outil les lit au moment du geste.
- Les outils se déclarent dans un **registre** (`src/core/tools/registry.ts`). Boîte à outils, raccourcis et menus sont générés à partir de ce registre.

### 6.2 Côté renderer

`CanvasView` reçoit les Pointer Events et :

- appelle `setPointerCapture` pour ne pas perdre le trait si le curseur sort du canvas ;
- utilise `getCoalescedEvents()` pour récupérer tous les points intermédiaires, ce qui donne des traits continus même rapides ;
- convertit en coordonnées document via la `ViewTransform` ;
- intercepte espace + glisser et la molette pour le pan et le zoom **avant** l'outil, puisque la navigation est commune à tous les outils.

### 6.3 Outils de peinture (issue #6)

Pinceau, crayon et gomme partagent la même mécanique (`src/core/tools`) :

- `StrokeInterpolator` pose des tampons à intervalle régulier (10 % du diamètre, 0,5 px pour le crayon) le long du chemin du pointeur, en interpolant la pression : un mouvement rapide donne un trait continu.
- `Stroke` retient, pour chaque pixel, la **couverture maximale** reçue pendant le trait, et recalcule sa couleur à partir des pixels d'origine (lus dans les tuiles « avant » de la `PixelTransaction`). Les tampons qui se chevauchent ne s'accumulent donc pas : pas de « perles », et l'opacité du trait est respectée (comme le mode non incrémental de GIMP).
- La gomme utilise la même couverture pour réduire l'alpha vers la transparence.
- Un trait = une `TilePatchCommand`. `Editor.undo()` pendant un trait abandonne le trait en cours au lieu d'annuler l'étape précédente.
- `Editor` (`src/core/editor.ts`) regroupe document, historique, outils et outil actif ; il transmet aux outils les gestes déjà convertis par `CanvasView`.

### 6.4 Couleurs et pipette (issue #7)

- `sampleColor` (`src/core/render/sample.ts`) lit la couche active ou l'image composée (`compositeRegion`), moyennée sur un carré de rayon r et pondérée par l'alpha. Un seul pixel est relu exactement.
- `ColorPickerTool` (raccourci O) applique la couleur au premier plan, Ctrl + clic à l'arrière-plan. Il lit l'image fusionnée par défaut. Les outils de peinture font une pipette rapide sur Ctrl + clic.
- Les couleurs ne passent pas par l'historique (comme dans GIMP).

### 6.5 Panneau des couches (issue #9)

- Les actions sont des fabriques de commandes dans `src/core/history/layer-ops.ts` (`newLayerCommand`, `duplicateLayerCommand`, `mergeDownCommand`, `flattenImageCommand`…). Elles renvoient `null` quand l'action est impossible (fusionner la couche du bas, supprimer la dernière couche). Le panneau, le menu Calque et les raccourcis passent tous par elles, puis par `history.execute`.
- **Fusionner vers le bas** suit GIMP (« agrandie si nécessaire ») : le résultat couvre les deux couches et garde le nom, l'opacité, le mode et la visibilité de la couche du dessous. C'est une `CompoundCommand` (deux suppressions + un ajout), donc l'annulation est exacte.
- **Aplatir l'image** compose les couches visibles sur la couleur d'arrière-plan en une couche opaque de la taille du canevas ; les couches masquées disparaissent.
- **Verrou de l'alpha** (`layer.lockAlpha`) : le pinceau et le crayon ne changent que la couleur ; la gomme peint la couleur d'arrière-plan au lieu d'effacer.
- Changer de couche active ne passe pas par l'historique (comme dans GIMP). Un glissement du curseur d'opacité forme une seule étape (`mergeKey` renouvelée à chaque nouveau geste).
- Les vignettes (`layerThumbnail`, moyenne de 4 × 4 points par pixel) sont recalculées au plus toutes les 200 ms pendant un trait.

### 6.6 Interaction avec l'historique et la sélection

- Les outils de pixels ouvrent une `PixelTransaction` au `pointerdown` et la valident au `pointerup` (§5.3).
- Les outils qui modifient des pixels respectent `doc.selection` (issue #12) : le masque module l'alpha du tampon. Ce traitement est centralisé dans une fonction utilitaire unique pour ne pas le réimplémenter dans chaque outil.

## 7. Traitements lourds : Web Worker

**Décision :** les filtres et ajustements (issue #15) s'exécutent dans un **Web Worker**. Le thread de l'interface ne doit jamais être bloqué plus de 16 ms.

```mermaid
sequenceDiagram
  participant UI as Dialogue du filtre
  participant W as filter.worker
  participant H as History

  UI->>W: { filtre, params, pixels } (buffer transféré)
  loop par bandes de lignes
    W-->>UI: progress (0..1)
  end
  W-->>UI: pixels résultat (buffer transféré)
  UI->>H: push(TilePatchCommand)
```

- Les filtres sont des **fonctions pures du core** (`(src, params, onProgress) => dst`), testées en Node. Le worker (`src/renderer/src/workers/filter.worker.ts`) ne fait qu'importer le core et gérer les messages.
- Les buffers sont **transférés** (`postMessage(msg, [buffer])`) et non copiés. On envoie une copie de la zone concernée (la couche active, limitée à la sélection), jamais l'image entière.
- **Aperçu en direct** : chaque changement de paramètre annule le calcul précédent (identifiant de requête, résultats obsolètes ignorés). L'aperçu s'affiche dans une couche temporaire, sans toucher au document tant que l'utilisateur n'a pas validé.
- Restent sur le thread principal : le flood fill et le dégradé (objectif inférieur à 100 ms sur 4000 × 3000, issue #11) et le pinceau, dont la latence doit rester minimale.

## 8. Interface React et état

- **React ne contient aucun pixel** et ne participe pas à la boucle de rendu. Le canvas est piloté de façon impérative par `CanvasView` (refs et `requestAnimationFrame`).
- Un objet `Editor` (`src/core/editor.ts`) regroupe l'état applicatif : le document ouvert, l'historique, le registre d'outils, l'outil actif et ses options. Il expose des événements comme `ImageDocument`.
- Les composants lisent l'état avec `useSyncExternalStore` sur ces événements (hooks `useLayers()`, `useActiveTool()`, `useColors()`…). Pas de bibliothèque d'état externe pour l'instant.
- Les actions de l'interface (bouton « Nouveau calque », menu, raccourci) passent toutes par `editor.history.execute(...)`.

## 9. Fichiers et IPC

Implémenté dans l'issue #8.

| Étape                         | Où                                          | Pourquoi                                       |
| ----------------------------- | ------------------------------------------- | ---------------------------------------------- |
| Dialogues, lecture / écriture | main (`src/main/files.ts`)                  | dialogues natifs, accès disque                 |
| PNG (lecture et écriture)     | core (`src/core/io/png.ts`), dans un worker | sans perte : le canvas prémultiplie l'alpha    |
| JPEG, WebP, BMP (lecture)     | renderer (`createImageBitmap`)              | codecs de Chromium, orientation EXIF appliquée |
| JPEG, WebP (écriture)         | renderer (`OffscreenCanvas.convertToBlob`)  | codecs de Chromium, avec qualité               |
| Format `.epg`                 | core (`src/core/io/epg.ts`), dans un worker | testable en Node, aller-retour sans perte      |

### 9.1 Format projet `.epg`

Une archive zip (bibliothèque `fflate`), sur le modèle d'OpenRaster :

```
mimetype          « application/x-epigimp », non compressé, en premier
document.json     { format, version, width, height, activeLayer, layers: [...] }
layers/0.png      pixels de la couche du bas (PNG RGBA, ou RGB si opaque)
layers/1.png      …
```

- Chaque entrée de `layers` contient `name`, `width`, `height`, `offsetX/Y`, `opacity`, `visible`, `blendMode` et `src` (chemin du PNG). Les futurs ajouts (masques, issue #14) incrémenteront `version` ; un fichier d'une version plus récente est refusé avec un message clair.
- Le contenu est validé à l'ouverture (types, bornes, mode de fusion connu, taille du PNG égale à celle annoncée). Une erreur indique la couche fautive.
- Les couleurs de premier plan / arrière-plan ne sont pas enregistrées : comme dans GIMP, elles appartiennent à l'application et sont conservées à l'ouverture.
- Critère de l'issue #8, testé : un projet multi-couches enregistré puis rouvert est identique (propriétés, pixels, couche active, composition).

### 9.2 Ouvrir, enregistrer, exporter

Comme dans GIMP :

- **Ouvrir** (Ctrl+O, ou glisser-déposer) : le format est détecté d'après le contenu, puis l'extension. Une image devient un document d'une couche nommée d'après le fichier.
- **Enregistrer** (Ctrl+S, Ctrl+Maj+S) écrit toujours un `.epg`. C'est le seul cas qui marque le document comme non modifié (`History.markClean`).
- **Exporter** (Ctrl+Maj+E) aplatit l'image en PNG, JPEG ou WebP, avec un dialogue d'options (compression, qualité). Ctrl+E réexporte vers le dernier fichier (ou l'image ouverte) avec les mêmes options. Le JPEG n'a pas d'alpha : la transparence prend la couleur d'arrière-plan.
- **Modifié** : `*` devant le nom dans le titre. Le renderer transmet l'état au main ; si la fenêtre est fermée avec des modifications, le main bloque la fermeture et le renderer propose « Enregistrer / Ne pas enregistrer / Annuler ». Même question avant d'ouvrir un autre fichier.
- `Editor.setDocument` remplace le document et repart d'un historique vide ; `Editor.file` retient le nom, le projet `.epg` et le dernier export.
- Pendant un encodage, l'interface est bloquée (voile « Enregistrement… ») pour que le document ne change pas entre l'instantané et `markClean`.

### 9.3 Sécurité de l'IPC

Le preload expose une API étroite (`openFile`, `showSaveDialog`, `writeFile`, `confirmDiscard`…). Le main n'écrit que dans les chemins choisis dans un dialogue ou ouverts par l'utilisateur, en passant par un fichier temporaire puis un renommage : un plantage pendant l'enregistrement n'abîme pas le fichier existant.

## 10. Budgets de performance

| Mesure                                  | Objectif                | Issue |
| --------------------------------------- | ----------------------- | ----- |
| Latence du pinceau, 12 Mpx × 10 couches | < 16 ms                 | #17   |
| Zoom / pan sur 4000 × 3000              | 60 i/s                  | #4    |
| Pot de peinture sur 4000 × 3000         | < 100 ms                | #11   |
| Flou gaussien r=10 sur 12 Mpx           | UI fluide (worker)      | #15   |
| Mémoire de l'historique                 | ≤ 512 Mo (configurable) | #5    |

Les résultats sont consignés dans `docs/benchmarks.md` (issue #17).

## 11. Journal des décisions

| #   | Décision                                                   | Alternative écartée                                   | Raison                                                                           |
| --- | ---------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1   | Moteur en TypeScript pur dans `src/core`                   | logique dans les composants React                     | testable en Node, réutilisable dans les workers                                  |
| 2   | Buffers RGBA 8 bits non prémultipliés                      | prémultiplié, ou 16/32 bits flottants                 | identique à `ImageData`, pas de perte sur les pixels peu opaques ; simple        |
| 3   | Compositing CPU de référence, Canvas 2D pour l'affichage   | WebGL dès le départ                                   | exact et testable ; WebGL seulement si les benchmarks l'exigent                  |
| 4   | Canvas d'affichage de la taille du viewport                | canvas de la taille de l'image mis à l'échelle en CSS | zoom et pan sans recomposition ; un canvas de 50 Mpx dans le DOM est trop lent   |
| 5   | Historique par commandes et patchs de tuiles 64 × 64       | instantané complet de l'image                         | mémoire proportionnelle à la zone modifiée                                       |
| 6   | Outils sans DOM, overlays décrits par des données          | outils qui dessinent dans le canvas                   | testables, découplés du renderer                                                 |
| 7   | Filtres dans un Web Worker, buffers transférés             | thread principal, ou main process                     | interface non bloquée ; le main process ajouterait une copie IPC                 |
| 8   | État exposé par événements + `useSyncExternalStore`        | Redux / Zustand                                       | le modèle émet déjà des événements ; pas de duplication de l'état dans un store  |
| 9   | Codec PNG dans le moteur                                   | `convertToBlob` / `createImageBitmap` pour le PNG     | le canvas prémultiplie l'alpha : pixels peu opaques abîmés à chaque aller-retour |
| 10  | `.epg` = zip + JSON + un PNG par couche (comme OpenRaster) | format binaire maison, ou JSON avec pixels en base64  | inspectable avec n'importe quel outil zip, extensible, compact                   |
