import {
  AddLayerCommand,
  Layer,
  RemoveLayerCommand,
  SetLayerPropsCommand,
  type History,
  type ImageDocument,
} from '@core/index';

/**
 * Actions de test TEMPORAIRES sur les couches, en attendant le panneau des couches
 * (issue #9). À supprimer ensuite.
 */
export function DevActions({ doc, history }: { doc: ImageDocument; history: History }) {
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
