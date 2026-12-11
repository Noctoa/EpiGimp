import {
  decodePng,
  decodeProject,
  encodePng,
  encodeProject,
  type PngEncodeOptions,
  type ProjectData,
  type RgbaImage,
} from '@core/index';

/** Opérations lourdes d'encodage / décodage exécutées dans le worker. */
export type FileOp =
  | { op: 'encodeProject'; project: ProjectData }
  | { op: 'decodeProject'; bytes: Uint8Array }
  | { op: 'encodePng'; image: RgbaImage; options: PngEncodeOptions }
  | { op: 'decodePng'; bytes: Uint8Array };

export interface FileOpResults {
  encodeProject: Uint8Array;
  decodeProject: ProjectData;
  encodePng: Uint8Array;
  decodePng: RgbaImage;
}

export type FileOpResult = FileOpResults[FileOp['op']];

export function runFileOp(msg: FileOp): FileOpResult {
  switch (msg.op) {
    case 'encodeProject':
      return encodeProject(msg.project);
    case 'decodeProject':
      return decodeProject(msg.bytes);
    case 'encodePng':
      return encodePng(msg.image, msg.options);
    case 'decodePng':
      return decodePng(msg.bytes);
  }
}

/** Buffers à transférer (et non copier) avec un message. */
export function transferables(value: FileOp | FileOpResult): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  const add = (a: { buffer: ArrayBufferLike }) => {
    if (a.buffer instanceof ArrayBuffer) buffers.add(a.buffer);
  };
  const visit = (v: unknown) => {
    if (v instanceof Uint8Array || v instanceof Uint8ClampedArray) add(v);
    else if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === 'object') Object.values(v).forEach(visit);
  };
  visit(value);
  return [...buffers];
}
