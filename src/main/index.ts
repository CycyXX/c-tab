import { app, BrowserWindow, dialog, ipcMain, net, protocol, Menu, session } from 'electron';
import { promises as fs, existsSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join, normalize, extname, resolve, sep } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import type { FileKind, NativeEdit, OpenedFile, PageOptions, SaveRequest } from '../shared/ipc';
import { buildMenu } from './menu';
import { MAX_READ_BYTES, PathPolicy } from './paths';

const here = dirname(fileURLToPath(import.meta.url));

/** Development automation (scripts, screenshots); never active in the installed app. */
const automation = !app.isPackaged && !!(process.env.CTAB_EVAL || process.env.CTAB_SCREENSHOT);

// Automated runs must never touch the user's settings, recent files or autosave.
if (automation) app.setPath('userData', join(app.getPath('temp'), 'c-tab-automation'));

// Audio may start from keyboard shortcuts without an extra click.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// A privileged custom scheme so workers, worklets and fetch() of the SoundFont work in the
// packaged app (they are restricted on file://).
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

const FILTERS: Record<FileKind, Electron.FileFilter[]> = {
  song: [{ name: 'C-Tab Song', extensions: ['ctab'] }],
  guitarpro: [
    { name: 'Guitar Pro and TuxGuitar', extensions: ['gp', 'gpx', 'gp5', 'gp4', 'gp3', 'gtp', 'tg'] },
    { name: 'Guitar Pro', extensions: ['gp', 'gpx', 'gp5', 'gp4', 'gp3', 'gtp'] },
    { name: 'TuxGuitar', extensions: ['tg'] },
  ],
  gp: [{ name: 'Guitar Pro 7/8', extensions: ['gp'] }],
  midi: [{ name: 'MIDI', extensions: ['mid', 'midi'] }],
  text: [{ name: 'Text', extensions: ['txt'] }],
  pdf: [{ name: 'PDF', extensions: ['pdf'] }],
  soundfont: [{ name: 'SoundFont', extensions: ['sf2', 'sf3'] }],
  audio: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac'] }],
  any: [{ name: 'All Files', extensions: ['*'] }],
};

const userData = () => app.getPath('userData');
const settingsPath = () => join(userData(), 'settings.json');
const autosavePath = () => join(userData(), 'autosave.ctab');

let win: BrowserWindow | null = null;
/** Paths the user chose; see paths.ts. */
const paths = new PathPolicy();
let dirty = false;
let allowClose = false;

function readSettings(): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(settingsPath(), 'utf8'));
  } catch {
    return {};
  }
}

/**
 * Writes to a temporary file first and renames it, so a crash never leaves a half-written file.
 * On failure the temporary file is removed and the error is passed on.
 */
async function writeAtomic(path: string, data: string | Buffer) {
  const tmp = path + '.tmp';
  try {
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, path);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}

async function writeSettings(s: Record<string, unknown>) {
  await fs.mkdir(userData(), { recursive: true });
  await writeAtomic(settingsPath(), JSON.stringify(s, null, 2));
}

function recentFiles(): string[] {
  const r = readSettings().recentFiles;
  const list = Array.isArray(r) ? (r as unknown[]).filter((p): p is string => typeof p === 'string' && existsSync(p)) : [];
  list.forEach((p) => paths.approve(p));
  return list;
}

function refreshMenu() {
  const prefs = readSettings().app as { keymap?: unknown; view?: unknown } | undefined;
  if (win) Menu.setApplicationMenu(buildMenu(win, recentFiles(), prefs?.keymap, prefs?.view));
}

async function readOpened(path: string): Promise<OpenedFile> {
  const { size } = await fs.stat(path);
  if (size > MAX_READ_BYTES) throw new Error(`${basename(path)} is too large (${Math.round(size / 1048576)} MB).`);
  const buf = await fs.readFile(path);
  return { path, name: basename(path), data: new Uint8Array(buf) };
}

const WINDOW_BACKGROUND = '#1e1f24';

/**
 * Prints with a white window background: Chromium paints the window's background into the
 * page margins, which gave every printed or exported page a dark frame.
 */
async function onWhitePaper<T>(w: BrowserWindow, run: () => Promise<T>): Promise<T> {
  w.setBackgroundColor('#ffffff');
  try {
    return await run();
  } finally {
    w.setBackgroundColor(WINDOW_BACKGROUND);
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'C-Tab',
    backgroundColor: WINDOW_BACKGROUND,
    // Windows and macOS take the icon from the installed app; on Linux the window sets it.
    ...(process.platform === 'linux' ? { icon: join(app.isPackaged ? process.resourcesPath : join(here, '../../build'), 'icon.png') } : {}),
    show: false,
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  refreshMenu();
  win.once('ready-to-show', () => win?.show());

  // The window only ever shows C-Tab itself: no pop-ups, and no navigating away (a file
  // dropped outside the drop handler would otherwise replace the app and lose the song).
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const home = process.env.ELECTRON_RENDERER_URL ?? 'app://ctab/';
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(home)) e.preventDefault();
  });

  win.on('close', (e) => {
    if (allowClose) return;
    if (!dirty) {
      // Nothing unsaved: a crash-recovery copy left from earlier edits is stale.
      rmSync(autosavePath(), { force: true });
      return;
    }
    e.preventDefault();
    const choice = dialog.showMessageBoxSync(win!, {
      type: 'question',
      buttons: ['Save', "Don't Save", 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      message: 'Save changes to the song before closing?',
    });
    if (choice === 0) win!.webContents.send('menu', 'file.saveAndClose');
    else if (choice === 1) {
      allowClose = true;
      void fs.rm(autosavePath(), { force: true }).finally(() => win?.close());
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadURL('app://ctab/index.html');

  // A song given on the command line (double-click in the file manager) opens once the UI is up.
  const initial = fileArg(process.argv) ?? pendingFile;
  pendingFile = null;
  if (initial) win.webContents.once('did-finish-load', () => setTimeout(() => openInWindow(initial), 500));

  setupAutomation(win);
}

/** Development helper: run a script in the renderer and/or take a screenshot, then quit. */
function setupAutomation(w: BrowserWindow) {
  if (!automation) return;
  const evalFile = process.env.CTAB_EVAL;
  const shot = process.env.CTAB_SCREENSHOT;
  w.webContents.setBackgroundThrottling(false);
  w.webContents.on('console-message', (e) => {
    if (e.level === 'warning' || e.level === 'error') console.log(`[renderer ${e.level}] ${e.message}`);
  });
  w.webContents.once('did-finish-load', async () => {
    await new Promise((r) => setTimeout(r, Number(process.env.CTAB_DELAY ?? 2500)));
    try {
      if (evalFile) {
        const result = await w.webContents.executeJavaScript(readFileSync(evalFile, 'utf8'), true);
        if (result !== undefined) console.log('[CTAB_EVAL]', typeof result === 'string' ? result : JSON.stringify(result));
      }
      if (shot) {
        w.webContents.invalidate();
        await new Promise((r) => setTimeout(r, 1200));
        const img = await w.webContents.capturePage();
        await fs.writeFile(shot, img.toPNG());
        console.log('[CTAB_SCREENSHOT]', shot);
      }
    } catch (err) {
      console.error('[CTAB_EVAL error]', err);
    }
    if (process.env.CTAB_KEEP_OPEN !== '1') {
      allowClose = true;
      app.quit();
    }
  });
}

function registerIpc() {
  ipcMain.handle('file:open', async (_e, kind: FileKind) => {
    const r = await dialog.showOpenDialog(win!, {
      properties: ['openFile'],
      filters: [...FILTERS[kind], ...FILTERS.any],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    paths.approve(r.filePaths[0]);
    return readOpened(r.filePaths[0]);
  });

  ipcMain.handle('file:read', async (_e, path: string) => {
    const refusal = paths.readRefusal(path);
    if (refusal) {
      console.warn(`[C-Tab] Not reading ${String(path)}: ${refusal}`);
      return null;
    }
    try {
      return await readOpened(path);
    } catch {
      return null;
    }
  });

  ipcMain.handle('file:save', async (_e, req: SaveRequest) => {
    if (!FILTERS[req.kind]) throw new Error('Unknown file type.');
    let path = req.path;
    if (path) {
      const refusal = paths.writeRefusal(path, FILTERS[req.kind][0].extensions);
      if (refusal) throw new Error(`C-Tab does not write to ${path}: it is ${refusal}.`);
    } else {
      const r = await dialog.showSaveDialog(win!, {
        defaultPath: req.suggestedName,
        filters: FILTERS[req.kind],
      });
      if (r.canceled || !r.filePath) return null;
      path = r.filePath;
      const want = FILTERS[req.kind][0]?.extensions[0];
      if (want && want !== '*' && !extname(path)) path += '.' + want;
      paths.approve(path);
    }
    const data = typeof req.data === 'string' ? req.data : Buffer.from(req.data);
    await writeAtomic(path, data);
    return path;
  });

  ipcMain.handle('file:pdf', async (_e, options: PageOptions, suggestedName: string) => {
    // CTAB_PDF_OUT: automation hook that skips the save dialog.
    const r = !app.isPackaged && process.env.CTAB_PDF_OUT
      ? { canceled: false, filePath: process.env.CTAB_PDF_OUT }
      : await dialog.showSaveDialog(win!, { defaultPath: suggestedName, filters: FILTERS.pdf });
    if (r.canceled || !r.filePath) return null;
    const pdf = await onWhitePaper(win!, () =>
      win!.webContents.printToPDF({
        landscape: options.landscape ?? false,
        pageSize: options.pageSize ?? 'A4',
        printBackground: true,
        margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
        // Page numbers at the bottom of every page, in the margin.
        displayHeaderFooter: true,
        headerTemplate: '<div></div>',
        footerTemplate:
          '<div style="width:100%;text-align:center;font:9px sans-serif;color:#555">' +
          '<span class="pageNumber"></span> / <span class="totalPages"></span></div>',
      }),
    );
    await fs.writeFile(r.filePath, pdf);
    return r.filePath;
  });

  ipcMain.handle('file:print', (_e, options: PageOptions) =>
    onWhitePaper(
      win!,
      () =>
        new Promise<boolean>((resolve) =>
          win!.webContents.print(
            {
              printBackground: true,
              landscape: options?.landscape ?? false,
              pageSize: options?.pageSize ?? 'A4',
              // Turns on Chromium's header and footer, which number the pages.
              header: options?.title ?? ' ',
              footer: ' ',
            },
            (ok) => resolve(ok),
          ),
        ),
    ),
  );

  const NATIVE_EDITS: readonly NativeEdit[] = ['copy', 'cut', 'paste', 'selectAll', 'undo', 'redo'];
  ipcMain.on('edit:native', (e, cmd: NativeEdit) => {
    if (NATIVE_EDITS.includes(cmd)) e.sender[cmd]();
  });

  ipcMain.on('app:dirty', (_e, d: boolean, title: string) => {
    dirty = d;
    win?.setTitle(title);
  });

  ipcMain.on('app:close-now', () => {
    allowClose = true;
    void fs.rm(autosavePath(), { force: true }).finally(() => win?.close());
  });

  ipcMain.handle('autosave:write', async (_e, json: string | null) => {
    if (json === null) await fs.rm(autosavePath(), { force: true });
    else {
      await fs.mkdir(userData(), { recursive: true });
      await fs.writeFile(autosavePath(), json, 'utf8');
    }
  });

  ipcMain.handle('autosave:read', async () => {
    try {
      return await fs.readFile(autosavePath(), 'utf8');
    } catch {
      return null;
    }
  });

  ipcMain.handle('recent:get', () => recentFiles());
  ipcMain.handle('recent:add', async (_e, path: string) => {
    // Only files the user really opened or saved go into the list (it approves network paths).
    if (typeof path !== 'string' || paths.readRefusal(path) || !existsSync(path)) return;
    const s = readSettings();
    const list = [path, ...recentFiles().filter((p) => p !== path)].slice(0, 10);
    await writeSettings({ ...s, recentFiles: list });
    refreshMenu();
  });

  ipcMain.handle('settings:get', () => readSettings().app ?? {});
  ipcMain.handle('settings:set', async (_e, appSettings: Record<string, unknown>) => {
    await writeSettings({ ...readSettings(), app: appSettings });
    // The menu shows the shortcuts, which may have changed.
    refreshMenu();
  });
}

const OPENABLE = new Set(['.ctab', '.gp', '.gpx', '.gp5', '.gp4', '.gp3', '.gtp', '.tg']);

/** The song named on a command line; a relative path counts from the folder C-Tab was started in. */
function fileArg(argv: string[], cwd = process.cwd()): string | null {
  for (const a of argv.slice(1)) {
    if (a.startsWith('-') || !OPENABLE.has(extname(a).toLowerCase())) continue;
    const path = resolve(cwd, a);
    if (existsSync(path)) {
      paths.approve(path);
      return path;
    }
  }
  return null;
}

function openInWindow(path: string) {
  win?.webContents.send('menu', 'file.openPath', path);
}

/**
 * Content Security Policy of the built app (the dev server's hot reload needs inline scripts,
 * so it only applies to app://). Scripts, workers and worklets come from the app itself; blob:
 * is for the reference recording and alphaTab's generated audio.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob: data:",
  "connect-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** A file handed over by a second launch before the window existed. */
let pendingFile: string | null = null;

function start() {
  // macOS: a song opened from Finder (double-click, Open With, drop on the Dock icon).
  app.on('open-file', (e, path) => {
    e.preventDefault();
    if (!OPENABLE.has(extname(path).toLowerCase()) || !existsSync(path)) return;
    paths.approve(path);
    if (win) openInWindow(path);
    else pendingFile = path;
  });

  app.on('second-instance', (_e, argv, workingDirectory) => {
    const f = fileArg(argv, workingDirectory);
    if (!win) {
      if (f) pendingFile = f;
      return;
    }
    if (win.isMinimized()) win.restore();
    win.focus();
    if (f) openInWindow(f);
  });

  app.whenReady().then(() => {
    // Electron grants every permission by default. The app's own page may use the microphone
    // (the tuner) and write to the clipboard (Copy as Text Tab); no other page gets anything.
    const ownPage = (url: string) => url.startsWith('app://ctab/') || (!!process.env.ELECTRON_RENDERER_URL && url.startsWith(process.env.ELECTRON_RENDERER_URL));
    session.defaultSession.setPermissionRequestHandler((wc, permission, done, details) => {
      const audioOnly = permission === 'media' && (details as { mediaTypes?: string[] }).mediaTypes?.every((t) => t === 'audio');
      done((!!audioOnly || permission === 'clipboard-sanitized-write') && ownPage(wc.getURL()));
    });
    session.defaultSession.setPermissionCheckHandler(
      (_wc, permission, origin) => (permission === 'media' || permission === 'clipboard-sanitized-write') && ownPage(origin + '/'),
    );
    const root = normalize(join(here, '../renderer'));
    protocol.handle('app', async (req) => {
      let file: string;
      try {
        file = normalize(join(root, decodeURIComponent(new URL(req.url).pathname)));
      } catch {
        return new Response('Bad request', { status: 400 });
      }
      if (!file.startsWith(root + sep)) return new Response('Forbidden', { status: 403 });
      const res = await net.fetch(pathToFileURL(file).toString());
      if (!file.endsWith('.html')) return res;
      const headers = new Headers(res.headers);
      headers.set('Content-Security-Policy', CSP);
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
    });
    // The SoundFont chosen in Preferences (picked in a dialog in an earlier session).
    const app_ = readSettings().app as Record<string, unknown> | undefined;
    if (typeof app_?.soundFont === 'string') paths.approve(app_.soundFont);
    recentFiles();
    registerIpc();
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}

// One window: a second launch (another file double-clicked) hands its file to the first and exits.
if (!automation && !app.requestSingleInstanceLock()) app.exit(0);
else start();
