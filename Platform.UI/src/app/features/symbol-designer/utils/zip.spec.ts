import { describe, expect, it } from 'vitest';
import { crc32, createZip } from './zip';

interface ReadEntry {
  name: string;
  content: string;
  crc: number;
}

/** Independent reader: walks the central directory like an unzip tool does. */
function readZip(zip: Uint8Array): ReadEntry[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  expect(view.getUint32(eocd, true)).toBe(0x06054b50);
  const count = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const entries: ReadEntry[] = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(pos, true)).toBe(0x02014b50);
    expect(view.getUint16(pos + 10, true)).toBe(0); // stored
    const crc = view.getUint32(pos + 16, true);
    const size = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const local = view.getUint32(pos + 42, true);
    const name = decoder.decode(zip.subarray(pos + 46, pos + 46 + nameLen));

    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const localNameLen = view.getUint16(local + 26, true);
    const extraLen = view.getUint16(local + 28, true);
    const start = local + 30 + localNameLen + extraLen;
    const data = zip.subarray(start, start + size);
    expect(crc32(data)).toBe(crc);
    entries.push({ name, content: decoder.decode(data), crc });
    pos += 46 + nameLen;
  }
  return entries;
}

describe('zip utils', () => {
  it('computes the standard CRC-32', () => {
    const enc = new TextEncoder();
    expect(crc32(enc.encode(''))).toBe(0);
    expect(crc32(enc.encode('hello'))).toBe(0x3610a686);
    expect(crc32(enc.encode('The quick brown fox jumps over the lazy dog'))).toBe(0x414fa339);
  });

  it('writes a valid archive whose entries read back intact', () => {
    const zip = createZip([
      { name: 'pump.svg', content: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
      { name: 'pump.json', content: '{"schemaVersion":1}' },
    ]);
    expect([zip[0], zip[1]]).toEqual([0x50, 0x4b]); // "PK"
    expect(readZip(zip).map(({ name, content }) => ({ name, content }))).toEqual([
      { name: 'pump.svg', content: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
      { name: 'pump.json', content: '{"schemaVersion":1}' },
    ]);
  });

  it('keeps non-ASCII (Arabic) names and content, flagged as UTF-8', () => {
    const zip = createZip([{ name: 'مضخة.svg', content: 'ضغط المضخة' }]);
    const view = new DataView(zip.buffer);
    expect(view.getUint16(6, true) & 0x0800).toBe(0x0800);
    expect(readZip(zip)).toMatchObject([{ name: 'مضخة.svg', content: 'ضغط المضخة' }]);
  });

  it('stores the modification date in DOS format', () => {
    const zip = createZip([{ name: 'a.txt', content: 'a' }], new Date(2026, 10, 29, 13, 45, 30));
    const view = new DataView(zip.buffer);
    expect(view.getUint16(10, true)).toBe((13 << 11) | (45 << 5) | 15);
    expect(view.getUint16(12, true)).toBe(((2026 - 1980) << 9) | (11 << 5) | 29);
  });

  it('writes an empty archive as just the end record', () => {
    const zip = createZip([]);
    expect(zip).toHaveLength(22);
    expect(readZip(zip)).toEqual([]);
  });
});
