/// <reference lib="webworker" />
import { runFileOp, transferables, type FileOp } from './file-ops';

/** Worker d'encodage / décodage des fichiers (cf. architecture §7 et §9). */
self.onmessage = (e: MessageEvent<{ id: number; msg: FileOp }>) => {
  const { id, msg } = e.data;
  try {
    const result = runFileOp(msg);
    self.postMessage({ id, ok: true, result }, { transfer: transferables(result) });
  } catch (err) {
    const error = err instanceof Error ? { name: err.name, message: err.message } : String(err);
    self.postMessage({ id, ok: false, error });
  }
};
