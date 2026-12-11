import { runFileOp, transferables, type FileOp, type FileOpResults } from './file-ops';

type Pending = { resolve: (v: unknown) => void; reject: (e: unknown) => void };

let worker: Worker | null | undefined;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./file.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent) => {
      const { id, ok, result, error } = e.data;
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      if (ok) {
        p.resolve(result);
      } else {
        const err = new Error(typeof error === 'string' ? error : error.message);
        if (typeof error !== 'string') err.name = error.name;
        p.reject(err);
      }
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(e.message || 'erreur du worker'));
      pending.clear();
    };
  } catch (err) {
    console.warn('Worker de fichiers indisponible, traitement sur le thread principal', err);
    worker = null;
  }
  return worker;
}

/**
 * Exécute une opération d'encodage / décodage dans le worker. Les buffers du
 * message sont **transférés** : l'appelant ne doit plus les utiliser ensuite.
 */
export function fileOp<M extends FileOp>(msg: M): Promise<FileOpResults[M['op']]> {
  const w = getWorker();
  if (!w) {
    return new Promise((resolve) => resolve(runFileOp(msg) as FileOpResults[M['op']]));
  }
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    w.postMessage({ id, msg }, { transfer: transferables(msg) });
  });
}
