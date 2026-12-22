/** Types shared by the Electron main process, the preload bridge and the renderer. */

/** guitarpro: any Guitar Pro or TuxGuitar file to import; gp: the .gp format C-Tab exports. */
export type FileKind = 'song' | 'guitarpro' | 'gp' | 'midi' | 'text' | 'pdf' | 'soundfont' | 'audio' | 'any';

export interface OpenedFile {
  path: string;
  name: string;
  data: Uint8Array;
}

export interface SaveRequest {
  /** Existing path to overwrite; null asks the user with a save dialog. */
  path: string | null;
  kind: FileKind;
  suggestedName?: string;
  data: Uint8Array | string;
}

/** Paper for the PDF export and the printer. */
export interface PageOptions {
  landscape?: boolean;
  pageSize?: 'A4' | 'Letter';
  /** Printer set to greyscale (the printer only). */
  greyscale?: boolean;
}

/** Commands sent from the native menu to the renderer. */
export type MenuCommand = string;

export type NativeEdit = 'copy' | 'cut' | 'paste' | 'selectAll' | 'undo' | 'redo';

export interface CTabBridge {
  platform: string;
  openFile(kind: FileKind): Promise<OpenedFile | null>;
  readFile(path: string): Promise<OpenedFile | null>;
  saveFile(req: SaveRequest): Promise<string | null>;
  printToPdf(options: PageOptions, suggestedName: string): Promise<string | null>;
  print(options: PageOptions): Promise<boolean>;
  setDirty(dirty: boolean, title: string): void;
  closeNow(): void;
  writeAutosave(json: string | null): Promise<void>;
  readAutosave(): Promise<string | null>;
  getRecentFiles(): Promise<string[]>;
  addRecentFile(path: string): Promise<void>;
  getSettings(): Promise<Record<string, unknown>>;
  setSettings(settings: Record<string, unknown>): Promise<void>;
  onMenu(cb: (cmd: MenuCommand, arg?: unknown) => void): () => void;
  pathForFile(file: File): string;
  /** The browser's own edit command in the focused field (macOS: Cmd+C/X/V/A/Z in text fields). */
  nativeEdit(cmd: NativeEdit): void;
}

declare global {
  interface Window {
    ctab: CTabBridge;
  }
}
