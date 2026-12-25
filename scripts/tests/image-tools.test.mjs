// Image tools 1.1: run as FilePilot runs it, with a stand-in for the
// browser's OffscreenCanvas (Node has none). node --test scripts/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { loadPlugin } from '../harness.mjs';

const dir = new URL('../../plugins/image-tools/', import.meta.url);

/** The plugin's helpers (module.exports), without FilePilot. */
async function helpers() {
  const code = await readFile(new URL('index.js', dir), 'utf8');
  const module = { exports: {} };
  const noop = () => {};
  vm.runInNewContext(code, { module, FilePilotAPI: new Proxy({}, { get: () => noop }) });
  return module.exports;
}
const H = await helpers();

// ── Pictures as files: just enough bytes for their kind and size ──────────

const be16 = (n) => [(n >> 8) & 255, n & 255];
const be32 = (n) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const le16 = (n) => [n & 255, (n >> 8) & 255];
const le24 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
const le32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const pad = (head, bytes) => {
  const out = new Uint8Array(Math.max(head.length, bytes));
  out.set(head);
  return out;
};

function png(w, h, bytes = 1000) {
  return pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...be32(w), ...be32(h), 8, 6, 0, 0, 0], bytes);
}
/** A JPEG; `orientation` adds an EXIF block (6: the phone was held upright). */
function jpeg(w, h, bytes = 1000, orientation = 0) {
  const exif = orientation
    ? (() => {
        // TIFF header (big-endian), one IFD entry: Orientation (0x0112), SHORT, 1 value.
        const tiff = [0x4d, 0x4d, 0, 42, ...be32(8), ...be16(1), ...be16(0x0112), ...be16(3), ...be32(1), ...be16(orientation), 0, 0, ...be32(0)];
        const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
        return [0xff, 0xe1, ...be16(body.length + 2), ...body];
      })()
    : [];
  const sof = [0xff, 0xc0, ...be16(17), 8, ...be16(h), ...be16(w), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return pad([0xff, 0xd8, ...exif, ...sof], bytes);
}
const gif = (w, h, bytes = 500) => pad([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, ...le16(w), ...le16(h), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], bytes);
const bmp = (w, h) => pad([0x42, 0x4d, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 40, 0, 0, 0, ...le32(w), ...le32(-h >>> 0), 1, 0, 24, 0], 200);
const riff = (chunk, body) => pad([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, ...[...chunk].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, ...body], 200);
const webpX = (w, h) => riff('VP8X', [0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)]);
const webpL = (w, h) => {
  const bits = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14);
  return riff('VP8L', [0x2f, ...le32(bits)]);
};
const webpLossy = (w, h) => riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(w), ...le16(h)]);

/** An AVIF file's first bytes: ftyp, then an "ispe" property for each size (a grid: its tiles, then the whole). */
function avif(sizes) {
  const parts = [[0, 0, 0, 24], ...'ftypavif'.split('').map((c) => [c.charCodeAt(0)]), [0, 0, 0, 0], ...'mif1avif'.split('').map((c) => [c.charCodeAt(0)])];
  for (const [w, h] of sizes) {
    const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    parts.push([0, 0, 0, 20], [...'ispe'].map((c) => c.charCodeAt(0)), [0, 0, 0, 0], u32(w), u32(h));
  }
  return new Uint8Array(parts.flat());
}

/**
 * The browser's image parts, as far as the plugin uses them: pictures are
 * "decoded" from their header, and a saved copy's size follows its pixels,
 * kind and quality. `cannot`: kinds this computer cannot save (it then
 * saves PNG, as Safari's engine does).
 */
function browser({ cannot = [] } = {}) {
  const saved = [];
  const decoded = [];
  const createImageBitmap = async (blob, options) => {
    const d = H.dimensions(new Uint8Array(await blob.arrayBuffer()));
    if (!d) throw new Error('The source image cannot be decoded');
    decoded.push({ type: blob.type, options });
    return { ...d, close() {} };
  };
  const PER_PIXEL = { 'image/png': 1, 'image/jpeg': 0.2, 'image/webp': 0.14 };
  class OffscreenCanvas {
    constructor(width, height) {
      this.width = width;
      this.height = height;
    }
    getContext() {
      return { fillRect() {}, drawImage() {} };
    }
    async convertToBlob({ type = 'image/png', quality = 1 } = {}) {
      const kind = cannot.includes(type) ? 'image/png' : type;
      const q = kind === 'image/png' ? 1 : quality;
      const bytes = Math.max(30, Math.round(this.width * this.height * PER_PIXEL[kind] * q));
      saved.push({ type: kind, width: this.width, height: this.height, quality });
      return new Blob([png(this.width, this.height, bytes)], { type: kind });
    }
  }
  return { globals: { OffscreenCanvas, createImageBitmap }, saved, decoded };
}

async function plugin({ files = {}, settings = {}, cannot, noAccess } = {}) {
  const b = browser({ cannot });
  const p = await loadPlugin({ dir, files, settings, globals: b.globals, noAccess });
  return { ...p, saved: b.saved, decoded: b.decoded };
}
const written = (p) => Object.keys(p.record.written).sort();
const sizeOf = (p, path) => H.dimensions(p.record.written[path]);

// ── Helpers ─────────────────────────────────────────────────────────────

test('names of copies, kinds and sizes', () => {
  assert.equal(H.copyPath('/a/photo.JPG', '-small', 'image/webp'), '/a/photo-small.webp');
  assert.equal(H.copyPath('C:\\p\\x.png', '', 'image/webp'), 'C:\\p\\x.webp');
  assert.throws(() => H.copyPath('/a/x.webp', '', 'image/webp'), /replace the original/);
  assert.equal(H.outputType('image/gif', 'keep'), 'image/png');
  assert.equal(H.outputType('image/avif', 'keep'), 'image/webp');
  assert.equal(H.outputType('image/png', 'jpeg'), 'image/jpeg');
  assert.equal(H.outputType('image/webp', 'keep'), 'image/webp');
  assert.deepEqual([...H.fit(4000, 3000, 1600, 1600)], [1600, 1200]);
  assert.deepEqual([...H.fit(800, 600, 1600, 1600)], [800, 600]);
  assert.deepEqual([...H.fit(4000, 3000, 0, 0)], [4000, 3000]);
  assert.deepEqual([...H.fit(4000, 3000, 1000, 0)], [1000, 750]);
  assert.equal(H.isCopy('/a/photo-web.jpg', ['-web']), true);
  assert.equal(H.isCopy('/a/-web.jpg', ['-web']), false);
  assert.equal(H.isCopy('/a/cobweb.jpg', ['-web']), false);
  assert.throws(() => H.copyPath('/a/photo.jpg', '/../../etc/x', 'image/jpeg'), /may not hold/);
  assert.throws(() => H.copyPath('/a/photo.jpg', '..', 'image/png'), /may not hold/);
  assert.deepEqual([...H.sizeBox({ size: 'custom', width: 800, height: '' }, { web: 1600, thumb: 400 })], [800, 0]);
});

test('reads width and height of every kind from the first bytes', () => {
  assert.deepEqual({ ...H.dimensions(png(640, 480)) }, { width: 640, height: 480 });
  assert.deepEqual({ ...H.dimensions(jpeg(4032, 3024)) }, { width: 4032, height: 3024 });
  // A phone photo held upright: stored 4032×3024, shown 3024×4032.
  assert.deepEqual({ ...H.dimensions(jpeg(4032, 3024, 1000, 6)) }, { width: 3024, height: 4032 });
  assert.deepEqual({ ...H.dimensions(jpeg(4032, 3024, 1000, 1)) }, { width: 4032, height: 3024 });
  assert.deepEqual({ ...H.dimensions(gif(320, 200)) }, { width: 320, height: 200 });
  assert.deepEqual({ ...H.dimensions(bmp(100, 50)) }, { width: 100, height: 50 });
  assert.deepEqual({ ...H.dimensions(webpX(2000, 1000)) }, { width: 2000, height: 1000 });
  assert.deepEqual({ ...H.dimensions(webpL(300, 150)) }, { width: 300, height: 150 });
  assert.deepEqual({ ...H.dimensions(webpLossy(1024, 768)) }, { width: 1024, height: 768 });
  assert.deepEqual({ ...H.dimensions(avif([[1920, 1080]])) }, { width: 1920, height: 1080 });
  // A grid: its tiles' sizes come first, the whole picture's is the biggest.
  assert.deepEqual({ ...H.dimensions(avif([[512, 512], [4096, 2048]])) }, { width: 4096, height: 2048 });
  assert.equal(H.dimensions(new TextEncoder().encode('not a picture at all, just text')), null);
});

test('a folder inside that cannot be read is left out, and said', async () => {
  const p = await plugin({
    files: { '/pics/a.png': png(3000, 2000, 2_000_000), '/pics/locked/b.png': png(10, 10, 100) },
    noAccess: ['/pics/locked'],
  });
  const info = (await p.runCommand('info', [{ path: '/pics', isDir: true }])).outcome;
  assert.equal(info.status, 'warn');
  assert.ok(info.details.some((d) => typeof d === 'object' && /1 folder could not be read \(locked\)/.test(d.text)), JSON.stringify(info.details));
  const made = (await p.runCommand('web-copies', [{ path: '/pics', isDir: true }])).outcome;
  assert.deepEqual(written(p), ['/pics/a-web.png']);
  assert.ok(made.details.some((d) => /Left out: .*1 folder could not be read \(locked\)/.test(typeof d === 'string' ? d : d.text)), JSON.stringify(made.details));
});

// ── Quick commands ──────────────────────────────────────────────────────

test('web-sized copies: smaller, the right way up, and a small image copied as it is', async () => {
  const p = await plugin({ files: { '/pics/photo.jpg': jpeg(4000, 3000, 3_000_000), '/pics/icon.png': png(100, 100, 2000) } });
  const r = await p.runCommand('web-copies', ['/pics/photo.jpg', '/pics/icon.png']);
  assert.deepEqual(written(p), ['/pics/icon-web.png', '/pics/photo-web.jpg']);
  assert.deepEqual({ ...sizeOf(p, '/pics/photo-web.jpg') }, { width: 1600, height: 1200 });
  // The icon would get bigger as a new PNG: the original is the copy.
  assert.equal(p.record.written['/pics/icon-web.png'].length, 2000);
  assert.equal(p.decoded[0].options.imageOrientation, 'from-image');
  assert.equal(p.saved[0].quality, 0.82);
  assert.equal(r.outcome.title, '2 web-sized copies made');
  assert.equal(r.outcome.status, 'ok');
  assert.deepEqual(
    r.outcome.stats.map((s) => s.label),
    ['Web-sized copies', 'Originals', 'Copies', 'Smaller by'],
  );
  assert.match(r.message, /2 web-sized copies made, 2\.9 MB → 309 KB \(89% smaller\)/);
  assert.ok(r.outcome.details.some((d) => /icon\.png → icon-web\.png: already small, copied as it is/.test(String(d.text ?? d))));
  assert.ok(r.log.some((l) => /photo\.jpg → photo-web\.jpg: 4000×3000 → 1600×1200/.test(l)));
  // A bar with each file, and done.
  assert.deepEqual(
    r.progress.map((x) => x.text),
    ['photo.jpg', 'icon.png', 'Done'],
  );
});

test('the settings give the sizes and quality', async () => {
  const p = await plugin({ files: { '/p/a.jpg': jpeg(3000, 2000, 900_000) }, settings: { webSize: '1000', quality: '60', thumbSize: '200' } });
  await p.runCommand('web-copies', ['/p/a.jpg']);
  await p.runCommand('thumbnails', ['/p/a.jpg']);
  assert.deepEqual({ ...sizeOf(p, '/p/a-web.jpg') }, { width: 1000, height: 667 });
  assert.deepEqual({ ...sizeOf(p, '/p/a-thumb.jpg') }, { width: 200, height: 133 });
  assert.equal(p.saved[0].quality, 0.6);
});

test('a whole folder: subfolders, not hidden ones, not its own copies, not twice', async () => {
  const files = {
    '/site/img/a.jpg': jpeg(2400, 1600, 800_000),
    '/site/img/a-web.jpg': jpeg(1600, 1067, 200_000),
    '/site/img/b.png': png(3000, 3000, 5_000_000),
    '/site/img/old/c.gif': gif(2000, 1000, 3_000_000),
    '/site/img/.cache/d.jpg': jpeg(3000, 3000, 900_000),
    '/site/img/readme.txt': 'not an image',
  };
  const p = await plugin({ files });
  const r = await p.runCommand('web-copies', [{ path: '/site/img', isDir: true }]);
  // a.jpg already had its copy; a-web.jpg is a copy; .cache is hidden.
  assert.deepEqual(written(p), ['/site/img/b-web.png', '/site/img/old/c-web.png']);
  assert.equal(r.outcome.title, '2 web-sized copies made');
  assert.ok(r.outcome.details.includes('Left out: 1 image already has this copy'));
  assert.equal(r.progress[0].text, 'Looking for images in img');
  // Again: nothing left to do, and it says why.
  const again = await p.runCommand('web-copies', [{ path: '/site/img', isDir: true }]);
  assert.equal(again.outcome.title, 'No images to work on');
  assert.match(again.message, /3 images already have this copy/);
});

test('Convert to WebP: a folder leaves WebP images alone, and a bigger copy is not saved', async () => {
  const files = {
    '/up/photo.jpg': jpeg(1200, 800, 300_000),
    '/up/logo.webp': webpX(400, 200),
    // A large picture that is almost all one colour: tiny as PNG, bigger as WebP.
    '/up/plain.png': png(1000, 1000, 2000),
  };
  const p = await plugin({ files });
  const r = await p.runCommand('to-webp', [{ path: '/up', isDir: true }]);
  assert.deepEqual(written(p), ['/up/photo.webp']);
  assert.equal(r.outcome.status, 'warn');
  assert.ok(r.outcome.details.some((d) => d.status === 'warn' && /plain\.png: not saved, the WebP copy would be bigger/.test(d.text)));
  assert.ok(r.outcome.details.includes('Left out: 1 image is already WebP'));
  // Chosen by hand, a WebP file is tried and the reason given.
  const one = await p.runCommand('to-webp', ['/up/logo.webp']);
  assert.equal(one.outcome.status, 'error');
  assert.match(one.outcome.details[0].text, /logo\.webp: The copy would replace the original/);
});

test('a resized copy is always saved, and marked when it came out bigger', async () => {
  const p = await plugin({ files: { '/r/flat.png': png(3000, 3000, 20_000) } });
  const r = await p.runCommand('web-copies', ['/r/flat.png']);
  assert.deepEqual(written(p), ['/r/flat-web.png']);
  assert.deepEqual(r.outcome.details[0], { text: 'flat.png → flat-web.png: 3000×3000 → 1600×1600, 20 KB → 2.4 MB (bigger than the original: WebP would be smaller)', status: 'warn' });
  assert.equal(r.outcome.stats.find((s) => s.label === 'Smaller by').value, 'bigger by 12700%');
  assert.equal(r.outcome.status, 'warn');
});

test('thumbnails are made even of small images', async () => {
  const p = await plugin({ files: { '/t/tiny.png': png(300, 200, 100) } });
  await p.runCommand('thumbnails', ['/t/tiny.png']);
  assert.deepEqual(written(p), ['/t/tiny-thumb.png']);
});

test('Stop: it finishes the image it is on and says how far it got', async () => {
  const files = { '/s/1.jpg': jpeg(3000, 2000, 900_000), '/s/2.jpg': jpeg(3000, 2000, 900_000), '/s/3.jpg': jpeg(3000, 2000, 900_000) };
  const p = await plugin({ files });
  const r = await p.runCommand('web-copies', Object.keys(files), { stopAfter: 1 });
  assert.equal(written(p).length, 1);
  assert.equal(r.outcome.title, 'Stopped: 1 of 3 web-sized copies made');
  assert.equal(r.outcome.status, 'warn');
});

test('a computer that cannot save WebP says so instead of saving a PNG named .webp', async () => {
  const p = await plugin({ files: { '/x/a.jpg': jpeg(2000, 1000, 500_000) }, cannot: ['image/webp'] });
  const r = await p.runCommand('to-webp', ['/x/a.jpg']);
  assert.deepEqual(written(p), []);
  assert.equal(r.outcome.status, 'error');
  assert.match(r.outcome.details[0].text, /cannot save WebP images/);
  const check = await p.check();
  assert.equal(check.ok, false);
  assert.equal(check.message, 'Saves JPEG and PNG; this computer cannot save WebP');
  assert.equal((await (await plugin()).check()).message, 'Ready: saves JPEG, PNG and WebP');
});

test('without OffscreenCanvas it says what to do', async () => {
  const p = await loadPlugin({ dir, files: { '/x/a.jpg': jpeg(2000, 1000) } });
  const r = await p.runCommand('web-copies', ['/x/a.jpg']);
  assert.match(r.outcome.details[0].text, /no OffscreenCanvas/);
  assert.equal((await p.check()).ok, false);
});

test('a damaged image fails alone; the others are made', async () => {
  const p = await plugin({ files: { '/d/broken.jpg': 'this is not a jpeg', '/d/good.jpg': jpeg(2000, 1000, 400_000) } });
  const r = await p.runCommand('web-copies', ['/d/broken.jpg', '/d/good.jpg']);
  assert.deepEqual(written(p), ['/d/good-web.jpg']);
  assert.equal(r.outcome.status, 'warn');
  assert.match(r.outcome.details[0].text, /broken\.jpg: It could not be opened as a JPEG image/);
  assert.equal(r.outcome.stats.find((s) => s.label === 'Failed').value, 1);
});

// ── Resize or convert… ──────────────────────────────────────────────────

test('Resize or convert asks first, remembers, and does what was chosen', async () => {
  const p = await plugin({ files: { '/r/a.png': png(2000, 1000, 2_000_000) } });
  const r = await p.runCommand('resize', ['/r/a.png'], { answers: { size: 'custom', width: 500, height: '', format: 'jpeg', quality: 70, suffix: '-x' } });
  const form = r.asked[0];
  assert.equal(form.title, 'Resize or convert');
  // What was chosen, read before asking: name, pixels, size, kind.
  assert.deepEqual([...form.facts], ['a.png', '2000 × 1000 px', '1.9 MB', 'PNG']);
  assert.equal(form.remember, 'resize');
  assert.equal(form.submit, 'Make the copy');
  const field = (k) => form.fields.find((f) => f.key === k);
  assert.equal(field('size').style, 'cards');
  // The sizes it would get: web pages 1600 × 800, a large screen leaves it as it is.
  assert.deepEqual(
    [...field('size').options.map((o) => o.hint)],
    ['1600 × 800 px', 'stays 2000 × 1000 px', '400 × 200 px', '2000 × 1000 px', 'Your width and height'],
  );
  assert.deepEqual({ ...field('width').showIf, is: [...field('width').showIf.is] }, { key: 'size', is: ['custom'] });
  assert.equal(field('format').style, 'buttons');
  assert.equal(field('quality').type, 'range');
  assert.equal(field('suffix').more, true);
  assert.match(field('suffix').help, /photo\.jpg → photo-small\.jpg/);
  // Folder options only when a folder was chosen.
  assert.equal(form.fields.some((f) => f.key === 'subfolders'), false);
  // The image read for the dialog is not read again.
  assert.equal(p.decoded.length, 1);
  assert.deepEqual(written(p), ['/r/a-x.jpg']);
  assert.deepEqual({ ...sizeOf(p, '/r/a-x.jpg') }, { width: 500, height: 250 });
  assert.deepEqual(p.saved[0], { type: 'image/jpeg', width: 500, height: 250, quality: 0.7 });
  assert.equal(r.outcome.title, '1 copy made');
});

test('Resize or convert: presets, folders, cancel, and copies that would replace the originals', async () => {
  const files = { '/f/a.jpg': jpeg(4000, 3000, 2_000_000), '/f/sub/b.jpg': jpeg(4000, 3000, 2_000_000) };
  const p = await plugin({ files, settings: { thumbSize: '300' } });
  const cancelled = await p.runCommand('resize', ['/f/a.jpg'], { answers: null });
  assert.equal(cancelled.outcome, undefined);
  assert.deepEqual(written(p), []);

  const replace = await p.runCommand('resize', ['/f/a.jpg'], { answers: { format: 'keep', suffix: ' ' } });
  assert.equal(replace.outcome.title, 'The copies would replace the originals');

  const r = await p.runCommand('resize', [{ path: '/f', isDir: true }], { answers: { size: 'thumb', format: 'webp', suffix: '', subfolders: false } });
  const form = r.asked[0];
  assert.deepEqual([...form.facts], ['f', 'Every image in the folder']);
  assert.equal(form.fields[0].options.find((o) => o.value === 'thumb').hint, '300 px');
  assert.equal(form.fields.find((f) => f.key === 'skipDone').more, true);
  assert.deepEqual(written(p), ['/f/a.webp']);
  assert.deepEqual({ ...sizeOf(p, '/f/a.webp') }, { width: 300, height: 225 });

  await p.runCommand('resize', ['/f/sub/b.jpg'], { answers: { size: 'same', format: 'png', suffix: '' } });
  // As PNG the photo would be bigger: not saved, unless asked for anyway.
  assert.equal(p.record.written['/f/sub/b.png'], undefined);
  await p.runCommand('resize', ['/f/sub/b.jpg'], { answers: { size: 'same', format: 'png', suffix: '', smaller: false } });
  assert.deepEqual({ ...sizeOf(p, '/f/sub/b.png') }, { width: 4000, height: 3000 });
});

// ── Show image sizes ────────────────────────────────────────────────────

test('Show image sizes: biggest first, and which are worth making smaller', async () => {
  const files = {
    '/w/hero.jpg': jpeg(4032, 3024, 3_500_000, 6),
    '/w/logo.png': png(200, 80, 6000),
    '/w/old/banner.gif': gif(1200, 300, 90_000),
  };
  const p = await plugin({ files });
  const r = await p.runCommand('info', [{ path: '/w', isDir: true }]);
  assert.equal(r.outcome.title, '3 images, 3.4 MB');
  assert.equal(r.outcome.status, 'warn');
  assert.deepEqual(r.outcome.details[0], { text: 'hero.jpg: 3024×4032, 3.3 MB, JPEG', status: 'warn' });
  assert.equal(r.outcome.details[1], 'banner.gif: 1200×300, 88 KB, GIF');
  assert.equal(r.outcome.details[2], 'logo.png: 200×80, 6 KB, PNG');
  assert.equal(r.outcome.stats.find((s) => s.label === 'Worth making smaller').value, 1);
  assert.deepEqual(written(p), []);
  const none = await p.runCommand('info', [{ path: '/w/old', isDir: true }], {});
  assert.equal(none.outcome.status, 'ok');
});

// ── Workflow blocks ─────────────────────────────────────────────────────

test('step: Resize an image', async () => {
  const p = await plugin({ files: { '/in/a.jpg': jpeg(3200, 2400, 1_500_000) } });
  const r = await p.runStep('resize', { file: p.place('/in/a.jpg'), width: 1600, height: 1600, format: 'webp', quality: 80, suffix: '-small' });
  assert.deepEqual(written(p), ['/in/a-small.webp']);
  assert.match(r.message, /a\.jpg → a-small\.webp: 3200×2400 → 1600×1200/);
  assert.equal(r.outcome.stats[2].label, 'Smaller by');
  // Older workflows, saved before the toggle: copies are still never bigger.
  const tiny = await plugin({ files: { '/in/t.png': png(1000, 1000, 500) } });
  const t = await tiny.runStep('resize', { file: tiny.place('/in/t.png'), width: 1600, height: 1600, format: 'webp' });
  assert.equal(t.outcome.status, 'warn');
  await assert.rejects(p.runStep('resize', {}), /Choose the image/);
});

test('step: Resize the images in a folder, again and again', async () => {
  const files = { '/up/a.jpg': jpeg(3000, 2000, 900_000), '/up/x/b.png': png(2000, 2000, 3_000_000), '/up/a-small.webp': webpX(1600, 1067) };
  const p = await plugin({ files });
  const params = { folder: p.place('/up'), subfolders: true, width: 1200, height: 1200, format: 'webp', quality: 80, suffix: '-small', skipDone: true };
  const r = await p.runStep('resize-folder', params);
  assert.deepEqual(written(p), ['/up/x/b-small.webp']);
  assert.equal(r.outcome.status, 'ok');
  const again = await p.runStep('resize-folder', params);
  assert.equal(again.message, 'No images to work on: 2 images already have this copy');
  // A file outside the folder cannot be touched.
  await assert.rejects(p.runStep('resize', { file: p.place('/elsewhere/z.jpg') }), /No such file/);
  await assert.rejects(p.runStep('resize-folder', { ...params, suffix: '', format: 'keep' }), /replace the originals/);
});

test('step: a folder with a damaged image fails the step', async () => {
  const p = await plugin({ files: { '/b/a.jpg': 'broken', '/b/c.jpg': jpeg(3000, 2000, 900_000) } });
  const r = await p.runStep('resize-folder', { folder: p.place('/b'), width: 1000, height: 1000, format: 'webp' });
  assert.equal(r.outcome.status, 'error');
  assert.deepEqual(written(p), ['/b/c-small.webp']);
});

test('step: Check image sizes warns, or stops the workflow, and runs in test runs', async () => {
  const files = { '/site/a.jpg': jpeg(4000, 3000, 2_000_000), '/site/b.png': png(800, 600, 90_000), '/site/c.webp': webpX(3000, 400) };
  const p = await plugin({ files });
  const warn = await p.runStep('check-sizes', { folder: p.place('/site'), maxSide: 2560, maxKB: 500 }, { testRun: true });
  assert.equal(warn.outcome.status, 'warn');
  assert.equal(warn.message, '2 images are over 2560 px or 500 KB');
  assert.deepEqual(
    warn.outcome.details.map((d) => d.text),
    ['/site/a.jpg: 4000×3000 px, 1.9 MB', '/site/c.webp: 3000×400 px'],
  );
  const fail = await p.runStep('check-sizes', { folder: p.place('/site'), maxKB: 500, fail: true });
  assert.equal(fail.outcome.status, 'error');
  assert.equal(fail.message, '1 image is over 500 KB');
  const ok = await p.runStep('check-sizes', { folder: p.place('/site'), maxSide: 5000 });
  assert.equal(ok.message, '3 images checked: none over 5000 px');
  await assert.rejects(p.runStep('check-sizes', { folder: p.place('/site') }), /largest size/);
  assert.deepEqual(written(p), []);
});

test('the manifest: icon, version, blocks and commands', async () => {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', dir), 'utf8'));
  assert.equal(manifest.version, '1.1.1');
  assert.equal(manifest.icon, 'icon.png');
  assert.equal(manifest.min_app_version, '0.7.0');
  assert.deepEqual(manifest.permissions, ['files:read', 'files:write']);
  assert.deepEqual(
    manifest.contributes.steps.map((s) => s.id),
    ['resize', 'resize-folder', 'check-sizes'],
  );
  assert.equal(manifest.contributes.steps.find((s) => s.id === 'check-sizes').changes, false);
  for (const c of manifest.contributes.commands) assert.equal(c.folders, true, c.id);
});
