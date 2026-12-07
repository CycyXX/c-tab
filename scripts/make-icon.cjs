/**
 * Renders build/icon.svg to build/icon.ico (16–256 px) with Electron itself, so no image tools
 * are needed. Run: npm run icon. The 256 px image is stored as PNG, the smaller ones as 32-bit
 * bitmaps (some Windows code reads only bitmaps at those sizes).
 */
const { app, BrowserWindow } = require('electron');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

/** A 32-bit icon bitmap: header, BGRA rows bottom-up, then an empty AND mask (alpha is used). */
function dib(bgra, size) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(size * size * 4, 20);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) bgra.copy(pixels, (size - 1 - y) * size * 4, y * size * 4, (y + 1) * size * 4);
  const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size);
  return Buffer.concat([header, pixels, mask]);
}

const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const dir = join(__dirname, '..', 'build');

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const svg = readFileSync(join(dir, 'icon.svg'), 'utf8');
  const win = new BrowserWindow({ show: false, width: 256, height: 256, frame: false, transparent: true, webPreferences: { offscreen: true } });
  const pngs = [];
  for (const size of SIZES) {
    const html = `<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`;
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    await new Promise((r) => setTimeout(r, 150));
    let img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    if (img.getSize().width !== size) img = img.resize({ width: size, height: size, quality: 'best' });
    pngs.push({ size, data: size >= 256 ? img.toPNG() : dib(img.toBitmap(), size) });
    if (size === 256) writeFileSync(join(dir, 'icon.png'), img.toPNG());
  }
  // ICO: header, one 16-byte entry per image, then the PNG data.
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + i * 16;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  writeFileSync(join(dir, 'icon.ico'), Buffer.concat([header, ...pngs.map((p) => p.data)]));
  console.log('[make-icon]', pngs.map((p) => `${p.size}:${p.data.length}`).join(' '));
  app.quit();
});
