import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileToSave, saveFile } from './file';

const CONTENT = 'PK-fake-zip-bytes';
const FILE: FileToSave = {
  suggestedName: 'pump.zip',
  content: new Blob([CONTENT], { type: 'application/zip' }),
  mime: 'application/zip',
  extension: '.zip',
  description: 'ZIP archive',
};

type PickerWindow = Window & { showSaveFilePicker?: unknown };

/** Minimal FileSystemFileHandle double that records what is written. */
function fakeHandle(name: string, opts: { failWrite?: boolean } = {}) {
  const written: Blob[] = [];
  const writable = {
    write: vi.fn(async (data: Blob) => {
      if (opts.failWrite) throw new DOMException('disk full', 'QuotaExceededError');
      written.push(data);
    }),
    close: vi.fn(async () => undefined),
    abort: vi.fn(async () => undefined),
  };
  const handle = { name, createWritable: vi.fn(async () => writable) };
  return { handle, writable, written };
}

describe('saveTextFile', () => {
  const win = window as PickerWindow;
  let clicked: string[];

  beforeEach(() => {
    clicked = [];
    // jsdom has no object URLs or real downloads.
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download);
    });
  });

  afterEach(() => {
    delete win.showSaveFilePicker;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('writes to the location chosen in the save dialog', async () => {
    const { handle, writable, written } = fakeHandle('my-pump.zip');
    const picker = vi.fn(async () => handle);
    win.showSaveFilePicker = picker;

    const result = await saveFile(document, FILE);

    expect(result).toEqual({ outcome: 'saved', fileName: 'my-pump.zip' });
    expect(picker).toHaveBeenCalledWith({
      suggestedName: 'pump.zip',
      types: [{ description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } }],
    });
    expect(written).toHaveLength(1);
    expect(await written[0].text()).toBe(CONTENT);
    expect(writable.close).toHaveBeenCalled();
    expect(clicked).toEqual([]);
  });

  it('reports cancelled when the dialog is dismissed, and downloads nothing', async () => {
    win.showSaveFilePicker = vi.fn(async () => {
      throw new DOMException('cancelled', 'AbortError');
    });
    expect(await saveFile(document, FILE)).toEqual({ outcome: 'cancelled' });
    expect(clicked).toEqual([]);
  });

  it('falls back to a download when the browser has no save dialog', async () => {
    const result = await saveFile(document, FILE);
    expect(result).toEqual({ outcome: 'downloaded', fileName: 'pump.zip' });
    expect(clicked).toEqual(['pump.zip']);
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('falls back to a download when the dialog is not allowed (e.g. cross-origin iframe)', async () => {
    win.showSaveFilePicker = vi.fn(async () => {
      throw new DOMException('not allowed', 'SecurityError');
    });
    expect(await saveFile(document, FILE)).toEqual({
      outcome: 'downloaded',
      fileName: 'pump.zip',
    });
    expect(clicked).toEqual(['pump.zip']);
  });

  it('aborts a failed write instead of committing a partial file, and rejects', async () => {
    const { handle, writable } = fakeHandle('pump.zip', { failWrite: true });
    win.showSaveFilePicker = vi.fn(async () => handle);
    await expect(saveFile(document, FILE)).rejects.toThrow('disk full');
    expect(writable.abort).toHaveBeenCalled();
    expect(writable.close).not.toHaveBeenCalled();
  });
});
