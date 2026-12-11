import { describe, expect, it } from 'vitest';
import { rgba } from '../color';
import { ImageDocument } from '../document/document';
import { Layer } from '../document/layer';
import { saveProject } from './epg';
import {
  baseName,
  detectFormat,
  exportFormatFromPath,
  extensionOf,
  flattenDocument,
  formatFromPath,
  withExtension,
} from './formats';
import { encodePng } from './png';

describe('paths', () => {
  it('extracts names and extensions on every platform', () => {
    expect(baseName('/home/a/photo.PNG')).toBe('photo.PNG');
    expect(baseName('C:\\Users\\a\\b.jpg')).toBe('b.jpg');
    expect(extensionOf('/a/photo.PNG')).toBe('png');
    expect(extensionOf('/a.b/.hidden')).toBe('');
    expect(extensionOf('/a/noext')).toBe('');
  });

  it('replaces extensions', () => {
    expect(withExtension('/a/photo.png', 'epg')).toBe('/a/photo.epg');
    expect(withExtension('/a.b/photo', 'epg')).toBe('/a.b/photo.epg');
    expect(withExtension('Sans titre', 'png')).toBe('Sans titre.png');
  });

  it('maps extensions to formats', () => {
    expect(formatFromPath('x.jpeg')).toBe('jpeg');
    expect(formatFromPath('x.JPG')).toBe('jpeg');
    expect(formatFromPath('x.epg')).toBe('epg');
    expect(formatFromPath('x.gif')).toBeNull();
    expect(exportFormatFromPath('x.webp')).toBe('webp');
    expect(exportFormatFromPath('x.bmp')).toBeNull();
    expect(exportFormatFromPath('x.epg')).toBeNull();
  });
});

describe('detectFormat', () => {
  it('recognises signatures', () => {
    const png = encodePng({ width: 1, height: 1, data: new Uint8ClampedArray(4) });
    expect(detectFormat(png)).toBe('png');
    expect(detectFormat(saveProject(new ImageDocument(1, 1)))).toBe('epg');
    expect(detectFormat(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0))).toBe('jpeg');
    expect(detectFormat(Uint8Array.of(0x42, 0x4d, 0, 0))).toBe('bmp');
    const webp = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
    expect(detectFormat(webp)).toBe('webp');
    expect(detectFormat(Uint8Array.of(1, 2, 3))).toBeNull();
  });
});

describe('flattenDocument', () => {
  it('composites visible layers and keeps alpha by default', () => {
    const doc = new ImageDocument(2, 1);
    doc.addLayer(new Layer(1, 1, { fill: rgba(255, 0, 0, 128) }));
    const { data } = flattenDocument(doc);
    expect([...data]).toEqual([255, 0, 0, 128, 0, 0, 0, 0]);
  });

  it('flattens onto an opaque background color', () => {
    const doc = new ImageDocument(2, 1);
    doc.addLayer(new Layer(1, 1, { fill: rgba(255, 0, 0, 128) }));
    const { data } = flattenDocument(doc, rgba(0, 0, 255));
    expect([...data.subarray(0, 4)]).toEqual([128, 0, 127, 255]);
    expect([...data.subarray(4)]).toEqual([0, 0, 255, 255]);
  });
});
