import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { rgba } from '../color';
import { ImageDocument } from '../document/document';
import { Layer } from '../document/layer';
import { compositeAll } from '../render/composite';
import {
  EPG_MIME,
  ProjectError,
  decodeProject,
  documentToProject,
  encodeProject,
  loadProject,
  saveProject,
} from './epg';

function noisyLayer(width: number, height: number, seed: number, options = {}): Layer {
  const layer = new Layer(width, height, options);
  let s = seed;
  for (let i = 0; i < layer.data.length; i++) {
    s = (s * 1664525 + 1013904223) >>> 0;
    layer.data[i] = s >>> 24;
  }
  return layer;
}

/** Document multi-couches couvrant toutes les propriétés sauvegardées. */
function sampleDocument(): ImageDocument {
  const doc = ImageDocument.create({ width: 40, height: 30 });
  doc.layers[0]!.fill(rgba(10, 20, 30), { x: 5, y: 5, width: 10, height: 10 });
  doc.addLayer(
    noisyLayer(20, 15, 1, {
      name: 'Bruit « semi-transparent »',
      offsetX: -5,
      offsetY: 12,
      opacity: 0.37,
      blendMode: 'multiply',
    }),
  );
  doc.addLayer(
    new Layer(40, 30, { name: 'Caché', visible: false, lockAlpha: true, fill: rgba(0, 255, 0, 3) }),
  );
  doc.addLayer(noisyLayer(7, 9, 2, { name: '🎨 emoji', offsetX: 35, offsetY: -2 }));
  doc.setActiveLayer(doc.layers[1]!.id);
  return doc;
}

function expectSameDocument(a: ImageDocument, b: ImageDocument): void {
  expect(b.width).toBe(a.width);
  expect(b.height).toBe(a.height);
  expect(b.layers).toHaveLength(a.layers.length);
  a.layers.forEach((la, i) => {
    const lb = b.layers[i]!;
    expect(lb.props()).toEqual(la.props());
    expect([lb.width, lb.height]).toEqual([la.width, la.height]);
    expect(lb.data).toEqual(la.data);
  });
  expect(b.indexOfLayer(b.activeLayerId!)).toBe(a.indexOfLayer(a.activeLayerId!));
  expect(compositeAll(b)).toEqual(compositeAll(a));
}

describe('.epg round trip', () => {
  it('reopens a multi-layer project identical to the original', () => {
    const doc = sampleDocument();
    const reopened = loadProject(saveProject(doc));
    expectSameDocument(doc, reopened);
  });

  it('is stable across several save / open cycles', () => {
    const doc = sampleDocument();
    let current = doc;
    for (let i = 0; i < 3; i++) current = loadProject(saveProject(current));
    expectSameDocument(doc, current);
  });

  it('gives reopened layers fresh ids, distinct from the originals', () => {
    const doc = sampleDocument();
    const reopened = loadProject(saveProject(doc));
    const ids = new Set(doc.layers.map((l) => l.id));
    expect(reopened.layers.some((l) => ids.has(l.id))).toBe(false);
  });

  it('keeps the current colors given by the caller', () => {
    const fg = rgba(1, 2, 3);
    const doc = loadProject(saveProject(sampleDocument()), { foreground: fg });
    expect(doc.foreground).toEqual(fg);
  });

  it('handles a document without layers', () => {
    const doc = new ImageDocument(3, 2);
    const reopened = loadProject(saveProject(doc));
    expect(reopened.layers).toHaveLength(0);
    expect(reopened.activeLayerId).toBeNull();
  });

  it('can copy the pixel buffers of the snapshot', () => {
    const doc = sampleDocument();
    const shared = documentToProject(doc);
    const copied = documentToProject(doc, { copy: true });
    expect(shared.layers[0]!.data).toBe(doc.layers[0]!.data);
    expect(copied.layers[0]!.data).not.toBe(doc.layers[0]!.data);
    expect(copied.layers[0]!.data).toEqual(doc.layers[0]!.data);
  });
});

describe('.epg archive layout', () => {
  it('stores mimetype first, document.json and one PNG per layer', () => {
    const files = unzipSync(saveProject(sampleDocument()));
    expect(Object.keys(files)[0]).toBe('mimetype');
    expect(strFromU8(files['mimetype']!)).toBe(EPG_MIME);
    const json = JSON.parse(strFromU8(files['document.json']!));
    expect(json).toMatchObject({
      format: 'epigimp',
      version: 1,
      width: 40,
      height: 30,
      activeLayer: 1,
    });
    expect(json.layers).toHaveLength(4);
    expect(json.layers[1]).toMatchObject({
      name: 'Bruit « semi-transparent »',
      offsetX: -5,
      opacity: 0.37,
      blendMode: 'multiply',
      src: 'layers/1.png',
    });
    for (const l of json.layers) expect(files[l.src]).toBeDefined();
  });
});

describe('.epg errors', () => {
  const project = () => unzipSync(saveProject(sampleDocument()));
  const rezip = (files: Record<string, Uint8Array>) => zipSync(files);
  const withJson = (patch: (json: Record<string, unknown>) => void) => {
    const files = project();
    const json = JSON.parse(strFromU8(files['document.json']!));
    patch(json);
    files['document.json'] = strToU8(JSON.stringify(json));
    return rezip(files);
  };

  it('rejects files that are not zip archives', () => {
    expect(() => decodeProject(Uint8Array.of(1, 2, 3, 4))).toThrow(ProjectError);
  });

  it('rejects zips with another mimetype', () => {
    const files = project();
    files['mimetype'] = strToU8('application/zip');
    expect(() => decodeProject(rezip(files))).toThrow(/pas un projet/);
  });

  it('rejects a missing or unreadable document.json', () => {
    const files = project();
    delete files['document.json'];
    expect(() => decodeProject(rezip(files))).toThrow(/document.json manquant/);
    files['document.json'] = strToU8('{oops');
    expect(() => decodeProject(rezip(files))).toThrow(/illisible/);
  });

  it('rejects projects from a newer format version', () => {
    expect(() => decodeProject(withJson((j) => (j['version'] = 99)))).toThrow(/plus récente/);
  });

  it('validates layer properties', () => {
    const layer = (patch: Record<string, unknown>) =>
      withJson((j) => Object.assign((j['layers'] as Record<string, unknown>[])[0]!, patch));
    expect(() => decodeProject(layer({ blendMode: 'dodge' }))).toThrow(/dodge/);
    expect(() => decodeProject(layer({ opacity: 2 }))).toThrow(/opacité/);
    expect(() => decodeProject(layer({ width: 0 }))).toThrow(/couche 0/);
    expect(() => decodeProject(layer({ offsetX: 0.5 }))).toThrow(/offsetX/);
    expect(() => decodeProject(withJson((j) => (j['activeLayer'] = 12)))).toThrow(/active/);
  });

  it('rejects missing or mismatched layer pixels', () => {
    const files = project();
    delete files['layers/2.png'];
    expect(() => decodeProject(rezip(files))).toThrow(/couche 2/);
    expect(() =>
      decodeProject(withJson((j) => ((j['layers'] as { width: number }[])[0]!.width = 41))),
    ).toThrow(/40 × 30, 41 × 30 attendu/);
  });

  it('reads projects written before lockAlpha existed', () => {
    const doc = decodeProject(
      withJson((j) => {
        for (const l of j['layers'] as Record<string, unknown>[]) delete l['lockAlpha'];
      }),
    );
    expect(doc.layers.every((l) => l.lockAlpha === false)).toBe(true);
    const layer = (patch: Record<string, unknown>) =>
      withJson((j) => Object.assign((j['layers'] as Record<string, unknown>[])[0]!, patch));
    expect(() => decodeProject(layer({ lockAlpha: 'yes' }))).toThrow(/alpha/);
  });

  it('reports which layer has corrupted pixels', () => {
    const files = project();
    files['layers/1.png'] = Uint8Array.of(1, 2, 3);
    expect(() => decodeProject(rezip(files))).toThrow(/couche 1 illisibles/);
  });

  it('encodes from plain project data', () => {
    const bytes = encodeProject({
      width: 1,
      height: 1,
      activeLayer: 0,
      layers: [
        {
          name: 'a',
          width: 1,
          height: 1,
          offsetX: 0,
          offsetY: 0,
          opacity: 1,
          visible: true,
          blendMode: 'normal',
          lockAlpha: false,
          data: Uint8ClampedArray.of(9, 8, 7, 6),
        },
      ],
    });
    expect(decodeProject(bytes).layers[0]!.data).toEqual(Uint8ClampedArray.of(9, 8, 7, 6));
  });
});
