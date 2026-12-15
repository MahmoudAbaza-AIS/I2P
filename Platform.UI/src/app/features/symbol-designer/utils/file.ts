/** File-system-safe base name (POC `safeFileName`). */
export function safeFileName(value: string): string {
  return (
    (value || 'symbol')
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-') || 'symbol'
  );
}

/** "tile-bed.svg" → "Tile bed". */
export function displayNameFromFile(file: string): string {
  const base = file
    .replace(/\.svg$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return base ? base[0].toUpperCase() + base.slice(1) : file;
}

/** A file to save, plus what the save dialog shows for its type. */
export interface FileToSave {
  readonly suggestedName: string;
  readonly content: Blob;
  /** e.g. `application/zip`. */
  readonly mime: string;
  /** e.g. `.zip`. */
  readonly extension: string;
  /** File-type label in the save dialog (already translated). */
  readonly description: string;
}

/**
 * - `saved`: written to the location the user chose in the save dialog.
 * - `downloaded`: the browser has no save dialog API; handed to its download flow.
 * - `cancelled`: the user dismissed the save dialog.
 */
export type SaveFileResult =
  | { readonly outcome: 'saved' | 'downloaded'; readonly fileName: string }
  | { readonly outcome: 'cancelled' };

interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: { description?: string; accept: Record<string, string[]> }[];
  excludeAcceptAllOption?: boolean;
}

/** File System Access API (Chromium); not in TypeScript's DOM lib. */
interface WindowWithSavePicker {
  showSaveFilePicker?: (options?: SaveFilePickerOptions) => Promise<FileSystemFileHandle>;
}

/** How long the object URL of a fallback download stays valid. */
const DOWNLOAD_URL_TTL_MS = 60_000;

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/**
 * Save a file to a user-chosen location. Uses the native "Save as"
 * dialog where available; otherwise falls back to a regular download (the
 * browser's own setting then decides whether it asks for a location).
 * Must be called from a user gesture (a click), and only once per gesture.
 * Write errors reject; dismissing the dialog resolves `cancelled`.
 */
export async function saveFile(doc: Document, file: FileToSave): Promise<SaveFileResult> {
  const picker = (doc.defaultView as (Window & WindowWithSavePicker) | null)?.showSaveFilePicker;
  if (picker) {
    let handle: FileSystemFileHandle;
    try {
      handle = await picker.call(doc.defaultView, {
        suggestedName: file.suggestedName,
        types: [{ description: file.description, accept: { [file.mime]: [file.extension] } }],
      });
    } catch (error) {
      if (isAbort(error)) return { outcome: 'cancelled' };
      // SecurityError (e.g. cross-origin iframe) or no user gesture: fall back to a download.
      downloadBlob(doc, file.suggestedName, file.content);
      return { outcome: 'downloaded', fileName: file.suggestedName };
    }
    const writable = await handle.createWritable();
    try {
      await writable.write(file.content);
    } catch (error) {
      // Discard the partial write instead of committing a truncated file.
      await writable.abort().catch(() => undefined);
      throw error;
    }
    await writable.close();
    return { outcome: 'saved', fileName: handle.name };
  }
  downloadBlob(doc, file.suggestedName, file.content);
  return { outcome: 'downloaded', fileName: file.suggestedName };
}

/** Trigger a browser download of a blob. */
export function downloadBlob(doc: Document, filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = doc.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  // Attached so the click is honoured in every browser; the URL outlives the click,
  // because revoking it right away can cancel the download.
  doc.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_TTL_MS);
}
