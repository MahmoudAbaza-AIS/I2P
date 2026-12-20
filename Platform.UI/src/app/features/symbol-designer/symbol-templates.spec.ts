import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SymbolLibraryEntry } from './models/symbol.model';
import { DEFINITION_ID, exportSymbol } from './services/symbol-export.service';
import { SYMBOLS_DIR, docFrom } from './testing/symbol-fixtures';

/**
 * Template symbols are stored in the same single-file form the designer exports:
 * the artwork with its JSON definition embedded in `<metadata id="symbol-definition">`.
 *
 * Regenerate after adding or changing a sample SVG (run `npm run symbols:manifest` first),
 * with BAKE_SYMBOLS=1 set, via `npx ng test --watch=false --include` and this file's path.
 */
const BAKE = (globalThis as unknown as { process?: { env: Record<string, string> } }).process?.env[
  'BAKE_SYMBOLS'
] === '1';
const CREATED_AT = '2026-12-20T00:00:00.000Z';
const entries: SymbolLibraryEntry[] = JSON.parse(
  readFileSync('src/assets/symbol-designer/library.json', 'utf8'),
);

/**
 * The template's own artwork exported through the designer's exporter. The
 * automatic fill conversion is deliberately not baked in: it still runs when a
 * template is opened, and the sample files stay valid raw fixtures for the specs.
 */
function bake(source: string, entry: SymbolLibraryEntry): string {
  // The generated English part names stay in the definition but are not written as
  // `data-name`: on import that attribute counts as a name someone typed, which would
  // switch off the designer's automatic, localized shape names for the template.
  return exportSymbol(docFrom(source), entry.name, CREATED_AT).svg.replace(/ data-name="[^"]*"/g, '');
}

function embedded(svg: string): { definition: any; root: Element } {
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  const nodes = root.querySelectorAll(`metadata[id="${DEFINITION_ID}"]`);
  expect(nodes.length).toBe(1);
  return { definition: JSON.parse(nodes[0].textContent!), root };
}

describe('template symbols', () => {
  it('library manifest is not empty', () => expect(entries.length).toBeGreaterThan(0));

  if (BAKE) {
    it('bakes the definition into every template', () => {
      for (const e of entries) {
        const path = `${SYMBOLS_DIR}/${e.category}/${e.file}`;
        writeFileSync(path, bake(readFileSync(path, 'utf8'), e), 'utf8');
      }
    });
    return;
  }

  describe.each(entries.map((e) => [`${e.category}/${e.file}`, e] as const))('%s', (_n, e) => {
    const source = readFileSync(`${SYMBOLS_DIR}/${e.category}/${e.file}`, 'utf8');

    it('carries its embedded definition', () => {
      const { definition, root } = embedded(source);
      expect(definition.schemaVersion).toBe(2);
      expect(definition.name).toBe(e.name);
      expect(definition.viewBox).toBe(root.getAttribute('viewBox')!.split(/[\s,]+/).join(' '));
      const ids = new Set(Array.from(root.querySelectorAll('[id]')).map((n) => n.id));
      expect(definition.elements.length).toBeGreaterThan(0);
      for (const part of definition.elements) expect(ids.has(part.id), part.id).toBe(true);
    });

    it('is stable: reopening and exporting changes nothing', () => {
      expect(bake(source, e)).toBe(source);
    });
  });
});
