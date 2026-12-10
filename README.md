# EpiGimp

> Paint mais du pauvre : un éditeur d'images raster inspiré de GIMP.

Projet professionnel simulé Epitech : refaire un éditeur graphique raster avec les fonctionnalités clés de GIMP (outils de dessin et de sélection, couches et masques, filtres, formats multiples).

**Stack** : Electron, React, TypeScript, rendu Canvas 2D / WebGL, build via [electron-vite](https://electron-vite.org).

Roadmap : [GitHub Project](https://github.com/users/Noctoa/projects/4)

## Lancer en local

Prérequis : Node.js ≥ 24.

```sh
npm install
npm run dev
```

> Avec npm ≥ 12, les scripts d'installation sont bloqués par défaut. Electron est autorisé via `allowScripts` dans `package.json` ; si le binaire manque malgré tout, lancer `node node_modules/electron/install.js`.

## Scripts

| Commande            | Rôle                                          |
| ------------------- | --------------------------------------------- |
| `npm run dev`       | Lance l'app avec rechargement à chaud         |
| `npm run build`     | Compile main, preload et renderer dans `out/` |
| `npm run lint`      | ESLint                                        |
| `npm run format`    | Prettier (écriture)                           |
| `npm run typecheck` | Vérification TypeScript (node + web)          |
| `npm test`          | Tests unitaires du moteur (Vitest)            |
| `npm run coverage`  | Tests + couverture de `src/core`              |

## Structure

```
src/
  main/       Processus principal Electron (fenêtre, menus, I/O fichiers)
  preload/    Pont sécurisé main ↔ renderer (contextBridge)
  renderer/   Interface React
  core/       Moteur image : document, couches, outils, filtres (sans dépendance UI)
docs/         Documentation de conception (architecture.md)
samples/      Images d'exemple
```

`src/core` ne doit importer ni Electron, ni React, ni le DOM : c'est vérifié par ESLint. Il s'importe via l'alias `@core/…`.

## Architecture

Pipeline de rendu, historique (undo/redo), outils et workers : voir [`docs/architecture.md`](docs/architecture.md).
