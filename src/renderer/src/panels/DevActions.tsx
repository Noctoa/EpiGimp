import {
  AddLayerCommand,
  Layer,
  PixelTransaction,
  RemoveLayerCommand,
  SetLayerPropsCommand,
  rgba,
  type History,
  type ImageDocument,
} from '@core/index';

/**
 * Actions de test TEMPORAIRES pour exercer l'historique avant l'arrivée des outils
 * (issue #6) et du panneau des couches (issue #9). À supprimer ensuite.
 */
export function DevActions({ doc, history }: { doc: ImageDocument; history: History }) {
  const randomStroke = () => {
    const layer = doc.activeLayer;
    if (!layer) return;
    const tx = new PixelTransaction(doc, layer.id);
    const color = rgba(Math.random() * 255, Math.random() * 255, Math.random() * 255);
    const size = 20 + Math.floor(Math.random() * 60);
    let x = Math.random() * layer.width;
    let y = Math.random() * layer.height;
    for (let i = 0; i < 80; i++) {
      const r = {
        x: Math.round(x - size / 2),
        y: Math.round(y - size / 2),
        width: size,
        height: size,
      };
      tx.touch(r);
      layer.fill(color, r);
      doc.notifyPixelsChanged(layer.id, r);
      x += (Math.random() - 0.3) * 40;
      y += (Math.random() - 0.5) * 40;
    }
    const cmd = tx.commit('Trait (test)');
    if (cmd) history.push(cmd);
  };

  const addLayer = () => {
    history.execute(new AddLayerCommand(new Layer(doc.width, doc.height)));
  };

  const removeLayer = () => {
    const id = doc.activeLayerId;
    if (id !== null && doc.layers.length > 1) history.execute(new RemoveLayerCommand(doc, id));
  };

  const toggleVisibility = () => {
    const layer = doc.activeLayer;
    if (layer) history.execute(new SetLayerPropsCommand(layer.id, { visible: !layer.visible }));
  };

  return (
    <section className="panel">
      <header className="panel__header">
        <h2>Actions de test</h2>
        <span className="panel__meta">temporaire</span>
      </header>
      <div className="dev-actions">
        <button type="button" onClick={randomStroke}>
          Trait aléatoire
        </button>
        <button type="button" onClick={addLayer}>
          Nouveau calque
        </button>
        <button type="button" onClick={removeLayer}>
          Supprimer le calque
        </button>
        <button type="button" onClick={toggleVisibility}>
          Masquer / afficher
        </button>
      </div>
    </section>
  );
}
