// Image tools: built by scripts/bundle.mjs from plugins/image-tools/src/ and shared/.
// Change those modules, not this file, then run: node scripts/bundle.mjs
'use strict';

// ── shared/errors.js (errorText, isStop) ──────────────────────────────────────

// Errors as people read them.

/** The message of an error (or of whatever was thrown). */
const errorText = (e) => String((e && e.message) || e);

/** Whether a run ended because the person pressed Stop (FilePilot's "Stopped…" error). */
const isStop = (e) => /^Stopped/.test(errorText(e));

// ── plugins/image-tools/src/images.js ─────────────────────────────────────────

// Image files: their types, sizes from their first bytes, the names of copies; measuring a list of them.

const TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
};
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const KIND = { 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP', 'image/gif': 'GIF', 'image/bmp': 'BMP', 'image/avif': 'AVIF' };
/** Copies this plugin makes by default: not copied again when a whole folder is done. */
const OUR_SUFFIXES = ['-web', '-thumb', '-small'];
/** Most images one run looks at. */
const MAX_IMAGES = 5000;

const name = (p) => String(p).split(/[/\\]/).pop();
const typeOf = (path) => TYPES[(name(path).split('.').pop() || '').toLowerCase()] || null;
const key = (p) => String(p).replace(/\\/g, '/').toLowerCase();

/** The name of the copy: photo.jpg + "-small" as WebP → photo-small.webp. */
function copyPath(path, suffix, outType) {
  // Next to the original, always: what is added to the name is not a way into another folder.
  if (/[\\/]|\.\./.test(String(suffix || ''))) throw new Error('What is added to the name may not hold / \\ or ..');
  const base = path.replace(/\.[^./\\]+$/, '');
  const out = `${base}${suffix || ''}.${EXT[outType]}`;
  if (out.toLowerCase() === path.toLowerCase()) throw new Error('The copy would replace the original: add something to the name');
  return out;
}

/** The kind of the copy: "keep" keeps JPEG, PNG and WebP; AVIF becomes WebP, GIF and BMP become PNG. */
function outputType(inType, format) {
  if (format && format !== 'keep') return format === 'jpg' || format === 'jpeg' ? 'image/jpeg' : `image/${format}`;
  if (EXT[inType]) return inType;
  return inType === 'image/avif' ? 'image/webp' : 'image/png';
}

/** Width and height that fit in the box (0 or empty: no limit), never larger than the original. */
function fit(w, h, maxW, maxH) {
  const lw = Number(maxW) > 0 ? Number(maxW) : Infinity;
  const lh = Number(maxH) > 0 ? Number(maxH) : Infinity;
  const scale = Math.min(1, lw / w, lh / h);
  return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
}

/** Width and height from the file's first bytes (JPEG, PNG, GIF, BMP, WebP, AVIF), as shown; or null. */
function dimensions(b) {
  if (!b || b.length < 24) return null;
  const u16 = (i) => (b[i] << 8) | b[i + 1];
  const u16le = (i) => b[i] | (b[i + 1] << 8);
  const u24le = (i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const u32 = (i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const u32le = (i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + ((b[i + 3] << 24) >>> 0);
  // PNG: the IHDR chunk comes first.
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { width: u32(16), height: u32(20) };
  // GIF87a / GIF89a
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { width: u16le(6), height: u16le(8) };
  // BMP (a negative height is a top-down image)
  if (b[0] === 0x42 && b[1] === 0x4d) return { width: Math.abs(u32le(18) | 0), height: Math.abs(u32le(22) | 0) };
  // WebP: RIFF....WEBP and one of three kinds of first chunk.
  if (u32(0) === 0x52494646 && u32(8) === 0x57454250) {
    if (b.length < 30) return null;
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === 'VP8 ') return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const bits = u32le(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') return { width: u24le(24) + 1, height: u24le(27) + 1 };
    return null;
  }
  // AVIF (HEIF boxes): the "ispe" property holds the width and height; a grid's tiles have their own, smaller.
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    let best = null;
    for (let i = 8; i + 16 <= b.length && i < 65536; i++) {
      if (b[i] === 0x69 && b[i + 1] === 0x73 && b[i + 2] === 0x70 && b[i + 3] === 0x65) {
        const d = { width: u32(i + 8), height: u32(i + 12) };
        if (!best || d.width * d.height > best.width * best.height) best = d;
      }
    }
    return best;
  }
  // JPEG: look for the frame header (SOF0–SOF15, but not DHT, JPG or DAC).
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    let turned = false;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      // EXIF orientation 5–8: the camera was turned, the picture is shown the other way round.
      if (marker === 0xe1 && String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]) === 'Exif') turned = exifTurned(b, i + 10);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const h = u16(i + 5);
        const w = u16(i + 7);
        return turned ? { width: h, height: w } : { width: w, height: h };
      }
      i += 2 + u16(i + 2);
    }
  }
  return null;
}

/** Whether an EXIF block (its TIFF header at `start`) says the picture is turned a quarter. */
function exifTurned(b, start) {
  if (start + 8 > b.length) return false;
  const le = b[start] === 0x49;
  const u16 = (i) => (le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1]);
  const u32 = (i) =>
    le ? (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + ((b[i + 3] << 24) >>> 0) : ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const ifd = start + u32(start + 4);
  if (ifd + 2 > b.length) return false;
  const count = u16(ifd);
  for (let n = 0; n < count; n++) {
    const e = ifd + 2 + n * 12;
    if (e + 10 > b.length) return false;
    if (u16(e) === 0x0112) return u16(e + 8) >= 5 && u16(e + 8) <= 8;
  }
  return false;
}

/** Whether `path` is a copy made with one of these endings (photo-web.jpg). */
function isCopy(path, suffixes) {
  const base = name(path).replace(/\.[^.]+$/, '').toLowerCase();
  return suffixes.some((s) => s && base.endsWith(s.toLowerCase()) && base.length > s.length);
}

/** Bytes and pixels of each image, read from its first bytes (nothing is decoded or changed). */
async function measure(ctx, images) {
  const list = [];
  let stopped = false;
  for (const [i, img] of images.entries()) {
    if (!(await ctx.progress(i, images.length, name(img.path)))) {
      stopped = true;
      break;
    }
    try {
      const bytes = await ctx.readFile(img.path);
      const dim = dimensions(bytes);
      list.push({ path: img.path, bytes: bytes.length, width: dim ? dim.width : 0, height: dim ? dim.height : 0, type: typeOf(img.path) });
    } catch (e) {
      if (isStop(e)) {
        stopped = true;
        break;
      }
      list.push({ path: img.path, error: errorText(e) });
    }
  }
  return { list, stopped };
}

const pixels = (r) => (r.width ? `${r.width}×${r.height}` : 'size unknown');

// ── shared/format.js (plural, size) ───────────────────────────────────────────

// Numbers and sizes in words.

/** "1 file", "2,500 files"; `many` for words that do not just take an s. */
const plural = (n, one, many = one + 's') => `${Number(n).toLocaleString('en')} ${n === 1 ? one : many}`;

/** A file's size: "640 bytes", "12 KB", "3.4 MB", "2.1 GB". */
const size = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} bytes`);

// ── plugins/image-tools/src/copies.js ─────────────────────────────────────────

// Making the copies: finding the images, decoding, resizing, saving, and the report.

/**
 * The images to work on: the chosen files, and the images in the chosen
 * folders (with `subfolders`, also deeper; never in hidden folders).
 * `seen`: every file found in those folders, to know which copies exist.
 * `unreadable`: folders inside that could not be read.
 */
async function collect(ctx, files, { subfolders = true, skipCopies = [] } = {}) {
  const images = [];
  const seen = new Set();
  /** Folders inside that could not be read (no permission): left out, not the end of the run. */
  const unreadable = [];
  let more = false;
  for (const f of files) {
    if (!f.isDir) {
      if (typeOf(f.path)) images.push({ path: f.path, size: f.size || 0, inFolder: false });
      continue;
    }
    const folders = [f.path];
    while (folders.length && !more) {
      const folder = folders.shift();
      if (!(await ctx.progress(0, 0, `Looking for images in ${name(folder) || folder}`))) return { images, seen, more, unreadable, stopped: true };
      let entries;
      try {
        entries = await ctx.list(folder);
      } catch (e) {
        if (isStop(e) || folder === f.path) throw e;
        unreadable.push(folder);
        continue;
      }
      for (const e of entries) {
        if (e.isDir) {
          if (subfolders && !e.name.startsWith('.')) folders.push(e.path);
          continue;
        }
        seen.add(key(e.path));
        if (!typeOf(e.path) || isCopy(e.path, skipCopies)) continue;
        if (images.length >= MAX_IMAGES) more = true;
        else images.push({ path: e.path, size: e.size || 0, inFolder: true });
      }
    }
  }
  return { images, seen, more, unreadable, stopped: false };
}

/** The picture, decoded the right way up (EXIF orientation). */
async function decode(bytes, type) {
  const blob = new Blob([bytes], { type });
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch (_) {
    try {
      return await createImageBitmap(blob);
    } catch (e) {
      throw new Error(`It could not be opened as a ${KIND[type]} image (damaged, or a kind this computer cannot open)`);
    }
  }
}

function needCanvas() {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    throw new Error('Images cannot be made on this system (it has no OffscreenCanvas): update your system or FilePilot');
  }
}

/**
 * Makes one copy: { path, out, from, width, height, before, after, asIs }.
 * With `smaller`, a copy of the same width and height is never a bigger
 * file: of the same kind the original is copied as it is (asIs), of
 * another kind it is not saved (`skipped` says why). A resized copy is
 * always saved: its pixels are what was asked for.
 * @returns {Promise<any>}
 */
async function makeCopy(ctx, path, { maxW, maxH, format, quality, suffix, smaller = true, cache = undefined }) {
  needCanvas();
  const inType = typeOf(path);
  if (!inType) throw new Error('Not a JPEG, PNG, WebP, AVIF, GIF or BMP image');
  const outType = outputType(inType, format);
  const out = copyPath(path, suffix, outType);
  const bytes = (cache && cache.get(path)) || (await ctx.readFile(path));
  const bitmap = await decode(bytes, inType);
  const from = { width: bitmap.width, height: bitmap.height };
  const [w, h] = fit(from.width, from.height, maxW, maxH);
  const canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext('2d');
  if (outType === 'image/jpeg') {
    // JPEG has no transparency: white behind it.
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, h);
  }
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const q = Math.min(1, Math.max(0.01, (Number(quality) || 82) / 100));
  const blob = await canvas.convertToBlob({ type: outType, quality: q });
  // Some systems (Safari's engine) quietly save PNG when they cannot save WebP.
  if (blob.type && blob.type !== outType) throw new Error(`This computer cannot save ${KIND[outType]} images: choose another kind`);
  const result = { path, out, from, width: w, height: h, before: bytes.length, after: blob.size, asIs: false };
  if (smaller && blob.size >= bytes.length && w === from.width && h === from.height) {
    if (outType !== inType) return { ...result, skipped: `the ${KIND[outType]} copy would be bigger (${size(blob.size)})` };
    // Same kind and size, already small: the original is the best copy.
    await ctx.writeFile(out, bytes);
    return { ...result, after: bytes.length, asIs: true };
  }
  await ctx.writeFile(out, new Uint8Array(await blob.arrayBuffer()));
  return result;
}

/** "75%", or "bigger by 10%". */
const smallerBy = (before, after) => {
  if (!before) return '—';
  const pct = Math.round((1 - after / before) * 100);
  return pct >= 0 ? `${pct}%` : `bigger by ${-pct}%`;
};

const madeLine = (r) =>
  r.asIs
    ? `${name(r.path)} → ${name(r.out)}: already small, copied as it is (${size(r.before)})`
    : `${name(r.path)} → ${name(r.out)}: ${r.from.width}×${r.from.height} → ${r.width}×${r.height}, ${size(r.before)} → ${size(r.after)}${
        r.after > r.before ? ` (bigger than the original${r.out.endsWith('.png') ? ': WebP would be smaller' : ''})` : ''
      }`;
/** A made copy in the result: marked when it came out bigger. */
const madeDetail = (r) => (r.after > r.before ? { text: madeLine(r), status: 'warn' } : madeLine(r));

/**
 * Makes copies of many images with a progress bar and Stop, and says what
 * happened: how much smaller, what failed, what was left out and why.
 */
async function makeCopies(ctx, images, options, { left = [], more = false, noun = ['copy', 'copies'] } = {}) {
  const made = [];
  const failed = [];
  const notSaved = [];
  let stopped = false;
  for (const [i, img] of images.entries()) {
    if (!(await ctx.progress(i, images.length, name(img.path)))) {
      stopped = true;
      break;
    }
    try {
      const r = await makeCopy(ctx, img.path, options);
      if (r.skipped) {
        notSaved.push(r);
        await ctx.log(`${name(img.path)}: not saved, ${r.skipped}`);
      } else {
        made.push(r);
        await ctx.log(madeLine(r));
      }
    } catch (e) {
      if (isStop(e)) {
        stopped = true;
        break;
      }
      failed.push({ path: img.path, error: errorText(e) });
      await ctx.log(`${name(img.path)}: ${errorText(e)}`);
    }
  }
  if (!stopped && images.length) await ctx.progress(images.length, images.length, 'Done');
  return report({ made, failed, notSaved, left, more, stopped, total: images.length, noun });
}

/** @returns {any} An Outcome. */
function report({ made, failed, notSaved, left, more, stopped, total, noun }) {
  const before = made.reduce((n, r) => n + r.before, 0);
  const after = made.reduce((n, r) => n + r.after, 0);
  const n = made.length;
  const word = (k) => (k === 1 ? noun[0] : noun[1]);
  const title = stopped ? `Stopped: ${n} of ${total} ${word(total)} made` : n ? `${n} ${word(n)} made` : total ? `No ${noun[1]} made` : 'No images to work on';
  const details = [
    ...failed.map((f) => ({ text: `${name(f.path)}: ${f.error}`, status: 'error' })),
    ...notSaved.map((r) => ({ text: `${name(r.path)}: not saved, ${r.skipped}`, status: 'warn' })),
  ];
  if (n <= 12) details.push(...made.map(madeDetail));
  else details.push(...made.slice(0, 10).map(madeDetail), `…and ${n - 10} more (Plugins → Image tools → Log)`);
  if (left.length) details.push(`Left out: ${left.join('; ')}`);
  if (more) details.push({ text: `Only the first ${MAX_IMAGES} images: run it again on a smaller folder for the rest`, status: 'warn' });
  const stats = [
    { label: noun[1][0].toUpperCase() + noun[1].slice(1), value: n },
    { label: 'Originals', value: size(before) },
    { label: 'Copies', value: size(after) },
    { label: 'Smaller by', value: smallerBy(before, after) },
  ];
  if (failed.length) stats.push({ label: 'Failed', value: failed.length });
  const change = before > after ? ` (${smallerBy(before, after)} smaller)` : before < after ? ` (${smallerBy(before, after)})` : '';
  return {
    title,
    message: n ? `${n} ${word(n)} made, ${size(before)} → ${size(after)}${change}` : total ? title : `No images to work on${left.length ? `: ${left.join('; ')}` : ''}`,
    status: failed.length && !n ? 'error' : failed.length || notSaved.length || stopped || more || made.some((r) => r.after > r.before) ? 'warn' : 'ok',
    stats: total ? stats : undefined,
    details: details.length ? details : undefined,
  };
}

/**
 * Chosen files and folders → the images to copy now. In folders, copies
 * this plugin made, images that already have this copy and images already
 * of the wanted kind are left out (the result says so).
 */
async function plan(ctx, files, options, { subfolders = true, skipDone = true } = {}) {
  const skipCopies = [...new Set([...OUR_SUFFIXES, options.suffix].filter(Boolean))];
  const { images, seen, more, unreadable, stopped } = await collect(ctx, files, { subfolders, skipCopies });
  const todo = [];
  let done = 0;
  const sameKind = new Map();
  for (const img of images) {
    let out = null;
    try {
      out = copyPath(img.path, options.suffix, outputType(typeOf(img.path), options.format));
    } catch (e) {
      // A chosen file is tried (and its failure said); in a folder it is simply left out.
      if (img.inFolder) {
        const kind = KIND[typeOf(img.path)];
        sameKind.set(kind, (sameKind.get(kind) || 0) + 1);
        continue;
      }
    }
    if (img.inFolder && skipDone && out && seen.has(key(out))) done++;
    else todo.push(img);
  }
  const notImages = files.filter((f) => !f.isDir && !typeOf(f.path)).length;
  const left = [];
  if (done) left.push(`${plural(done, 'image already has', 'images already have')} this copy`);
  for (const [kind, n] of sameKind) left.push(`${plural(n, 'image is', 'images are')} already ${kind}`);
  if (notImages) left.push(plural(notImages, 'file is not an image', 'files are not images'));
  if (unreadable.length) left.push(`${plural(unreadable.length, 'folder', 'folders')} could not be read (${unreadable.slice(0, 3).map(name).join(', ')}${unreadable.length > 3 ? ', …' : ''})`);
  return { todo, left, more, stopped };
}

/** @type {Outcome} */
const STOPPED = { status: 'warn', title: 'Stopped', message: 'Stopped before any copies were made' };

async function numberSetting(k, fallback) {
  const v = Number(await FilePilotAPI.getSetting(k));
  return Number.isFinite(v) && v > 0 ? v : fallback;
}
async function smallerSetting() {
  const v = await FilePilotAPI.getSetting('smaller');
  return v === null || v === undefined || v === '' ? true : String(v) !== 'false';
}

/** A quick command: no questions, sizes from the settings. */
async function quick(ctx, options, noun) {
  const { todo, left, more, stopped } = await plan(ctx, ctx.files, options);
  if (stopped) return STOPPED;
  return makeCopies(ctx, todo, options, { left, more, noun });
}

// ── plugins/image-tools/src/commands.js ───────────────────────────────────────

// Right-click commands: web copies, WebP copies, thumbnails, resize, image info.

FilePilotAPI.registerCommand('web-copies', async (ctx) => {
  const max = await numberSetting('webSize', 1600);
  const options = { maxW: max, maxH: max, format: 'keep', quality: await numberSetting('quality', 82), suffix: '-web', smaller: await smallerSetting() };
  return quick(ctx, options, ['web-sized copy', 'web-sized copies']);
});

FilePilotAPI.registerCommand('to-webp', async (ctx) => {
  const options = { maxW: 0, maxH: 0, format: 'webp', quality: await numberSetting('quality', 82), suffix: '', smaller: await smallerSetting() };
  return quick(ctx, options, ['WebP copy', 'WebP copies']);
});

FilePilotAPI.registerCommand('thumbnails', async (ctx) => {
  const max = await numberSetting('thumbSize', 400);
  // A thumbnail is always made, even of a small image: pages expect one.
  const options = { maxW: max, maxH: max, format: 'keep', quality: await numberSetting('quality', 82), suffix: '-thumb', smaller: false };
  return quick(ctx, options, ['thumbnail', 'thumbnails']);
});

/** "Resize or convert…": the size chosen → the box to fit in (0: no limit). */
function sizeBox(answer, sizes) {
  switch (answer.size) {
    case 'web':
      return [sizes.web, sizes.web];
    case 'large':
      return [2560, 2560];
    case 'thumb':
      return [sizes.thumb, sizes.thumb];
    case 'same':
      return [0, 0];
    default:
      return [Number(answer.width) || 0, Number(answer.height) || 0];
  }
}

/** Most bytes read before asking, to show an image's pixels (more: only its size). */
const PEEK_LIMIT = 8 * 1048576;

/**
 * What the dialog says about the chosen files: name, pixels, size, kind of
 * one image; the count of several. `bytes`: the one image, kept for making
 * its copy without reading it twice.
 */
async function aboutChoice(ctx) {
  const files = ctx.files;
  if (files.length === 1 && !files[0].isDir) {
    const f = files[0];
    let bytes = null;
    let dim = null;
    if (!f.size || f.size <= PEEK_LIMIT) {
      try {
        bytes = await ctx.readFile(f.path);
        dim = dimensions(bytes);
      } catch (_) {
        bytes = null;
      }
    }
    const fileSize = f.size || (bytes ? bytes.length : 0);
    return { dim, bytes, facts: [name(f.path), dim ? `${dim.width} × ${dim.height} px` : '', fileSize ? size(fileSize) : '', KIND[typeOf(f.path)] || ''].filter(Boolean) };
  }
  const folders = files.filter((f) => f.isDir);
  const images = files.filter((f) => !f.isDir && typeOf(f.path));
  const total = images.reduce((n, f) => n + (f.size || 0), 0);
  const facts = [];
  if (folders.length === 1 && files.length === 1) facts.push(name(folders[0].path), 'Every image in the folder');
  else {
    if (images.length) facts.push(plural(images.length, 'image', 'images'));
    if (folders.length) facts.push(plural(folders.length, 'folder', 'folders'));
    if (total) facts.push(size(total));
  }
  return { dim: null, bytes: null, facts };
}

/** "1067 × 1600 px", or "stays 400 × 300 px" when the image already fits. */
function sizeHint(dim, box, fallback) {
  if (!dim) return fallback;
  const [w, h] = fit(dim.width, dim.height, box, box);
  return w === dim.width && h === dim.height ? `stays ${w} × ${h} px` : `${w} × ${h} px`;
}

FilePilotAPI.registerCommand('resize', async (ctx) => {
  const sizes = { web: await numberSetting('webSize', 1600), thumb: await numberSetting('thumbSize', 400) };
  const folders = ctx.files.filter((f) => f.isDir);
  const about = await aboutChoice(ctx);
  const single = ctx.files.length === 1 && !folders.length;
  const answer = await ctx.ask({
    title: 'Resize or convert',
    facts: about.facts,
    submit: single ? 'Make the copy' : 'Make copies',
    remember: 'resize',
    fields: [
      {
        key: 'size',
        label: 'Size',
        type: 'select',
        style: 'cards',
        default: 'web',
        options: [
          { value: 'web', label: 'Web pages', hint: sizeHint(about.dim, sizes.web, `${sizes.web} px`) },
          { value: 'large', label: 'Large screens', hint: sizeHint(about.dim, 2560, '2560 px') },
          { value: 'thumb', label: 'Thumbnail', hint: sizeHint(about.dim, sizes.thumb, `${sizes.thumb} px`) },
          { value: 'same', label: 'Same size', hint: about.dim ? `${about.dim.width} × ${about.dim.height} px` : 'No change' },
          { value: 'custom', label: 'Custom', hint: 'Your width and height' },
        ],
      },
      { key: 'width', label: 'Width', type: 'number', unit: 'px', half: true, default: 1200, min: 1, max: 20000, placeholder: 'Any', showIf: { key: 'size', is: ['custom'] } },
      { key: 'height', label: 'Height', type: 'number', unit: 'px', half: true, default: 1200, min: 1, max: 20000, placeholder: 'Any', showIf: { key: 'size', is: ['custom'] } },
      {
        key: 'format',
        label: 'Save as',
        type: 'select',
        style: 'buttons',
        default: 'keep',
        options: [
          { value: 'keep', label: 'Same kind', hint: 'JPEG stays JPEG, PNG stays PNG' },
          { value: 'webp', label: 'WebP', hint: 'Smallest, for websites' },
          { value: 'jpeg', label: 'JPEG', hint: 'Photos; opens everywhere' },
          { value: 'png', label: 'PNG', hint: 'Sharp edges and transparency' },
        ],
        help: 'WebP is the smallest for websites; PNG keeps sharp edges and transparency.',
      },
      {
        key: 'quality',
        label: 'Quality',
        type: 'range',
        min: 30,
        max: 100,
        step: 1,
        default: await numberSetting('quality', 82),
        help: 'Around 80 looks the same on web pages; lower is smaller.',
        showIf: { key: 'format', is: ['keep', 'webp', 'jpeg'] },
      },
      { key: 'suffix', label: 'Add to the name', type: 'text', default: '-small', more: true, help: 'Added to each copy’s name: photo.jpg → photo-small.jpg. May be empty when the kind changes (photo.webp).' },
      { key: 'smaller', label: 'Never a bigger file at the same size', type: 'toggle', default: true, more: true, help: 'An image already small is copied as it is; another kind that would be bigger is not saved.' },
      ...(folders.length
        ? /** @type {AskField[]} */ ([
            { key: 'subfolders', label: 'Also the images in folders inside', type: 'toggle', default: true, more: true },
            { key: 'skipDone', label: 'Skip images that already have this copy', type: 'toggle', default: true, more: true },
          ])
        : []),
    ],
  });
  if (!answer) return;
  const [maxW, maxH] = sizeBox(answer, sizes);
  const options = {
    maxW,
    maxH,
    format: String(answer.format || 'keep'),
    quality: Math.min(100, Math.max(1, Number(answer.quality) || 82)),
    suffix: String(answer.suffix ?? '').trim(),
    smaller: answer.smaller !== false,
    cache: about.bytes ? new Map([[ctx.files[0].path, about.bytes]]) : undefined,
  };
  if (!options.suffix && options.format === 'keep') {
    return { status: 'error', title: 'The copies would replace the originals', message: 'Add something to the name (More options), or save them as another kind.' };
  }
  const { todo, left, more, stopped } = await plan(ctx, ctx.files, options, { subfolders: answer.subfolders !== false, skipDone: answer.skipDone !== false });
  if (stopped) return STOPPED;
  return makeCopies(ctx, todo, options, { left, more });
});

FilePilotAPI.registerCommand('info', async (ctx) => {
  const web = await numberSetting('webSize', 1600);
  const found = await collect(ctx, ctx.files, { subfolders: true });
  if (found.stopped) return STOPPED;
  if (!found.images.length) return { title: 'No images here', message: 'JPEG, PNG, WebP, AVIF, GIF and BMP images are measured.' };
  const { list, stopped } = await measure(ctx, found.images);
  const ok = list.filter((r) => !r.error);
  const total = ok.reduce((n, r) => n + r.bytes, 0);
  // Worth making smaller for a web page: much bigger than a web-sized copy, or over 1 MB.
  const heavy = (r) => Math.max(r.width, r.height) > web * 1.5 || r.bytes > 1048576;
  const heavyCount = ok.filter(heavy).length;
  const sorted = [...ok].sort((a, b) => b.bytes - a.bytes);
  /** @type {any[]} */
  const details = [
    ...list.filter((r) => r.error).map((r) => ({ text: `${name(r.path)}: ${r.error}`, status: 'error' })),
    ...sorted.slice(0, 30).map((r) => {
      const text = `${name(r.path)}: ${pixels(r)}, ${size(r.bytes)}, ${KIND[r.type]}`;
      return heavy(r) ? { text, status: 'warn' } : text;
    }),
  ];
  if (sorted.length > 30) details.push(`…and ${sorted.length - 30} smaller ones`);
  if (found.unreadable.length) details.push({ text: `Not looked at: ${plural(found.unreadable.length, 'folder', 'folders')} could not be read (${found.unreadable.slice(0, 3).map(name).join(', ')})`, status: 'warn' });
  if (heavyCount) details.push(`Marked: wider or taller than ${Math.round(web * 1.5)} px, or over 1 MB. Resize or convert… makes them smaller.`);
  return {
    title: stopped ? `Stopped after ${plural(list.length, 'image', 'images')}` : `${plural(ok.length, 'image', 'images')}, ${size(total)}`,
    message: `${plural(ok.length, 'image', 'images')}, ${size(total)}${heavyCount ? `; ${heavyCount} worth making smaller` : ''}`,
    status: heavyCount || found.more || stopped || found.unreadable.length ? 'warn' : 'ok',
    stats: [
      { label: 'Images', value: ok.length },
      { label: 'All together', value: size(total) },
      { label: 'Biggest', value: sorted.length ? size(sorted[0].bytes) : '—' },
      { label: 'Worth making smaller', value: heavyCount },
    ],
    details,
  };
});

// ── plugins/image-tools/src/steps.js ──────────────────────────────────────────

// Workflow blocks: resize, resize a folder, check sizes.

function stepOptions(params) {
  return {
    maxW: Number(params.width) || 0,
    maxH: Number(params.height) || 0,
    format: params.format || 'webp',
    quality: Math.min(100, Math.max(1, Number(params.quality) || 82)),
    suffix: String(params.suffix ?? '-small').trim(),
    smaller: params.smaller !== false,
  };
}

FilePilotAPI.registerStep('resize', async (params, ctx) => {
  if (!params.file || !params.file.path) throw new Error('Choose the image');
  const r = await makeCopy(ctx, params.file.path, stepOptions(params));
  if (r.skipped) return { status: 'warn', message: `${name(r.path)}: not saved, ${r.skipped}` };
  return {
    message: madeLine(r),
    stats: [
      { label: 'Original', value: size(r.before) },
      { label: 'Copy', value: size(r.after) },
      { label: 'Smaller by', value: smallerBy(r.before, r.after) },
    ],
  };
});

FilePilotAPI.registerStep('resize-folder', async (params, ctx) => {
  if (!params.folder || !params.folder.path) throw new Error('Choose the folder');
  const options = stepOptions(params);
  if (!options.suffix && options.format === 'keep') throw new Error('The copies would replace the originals: add something to the name, or save them as another kind');
  const folder = [{ path: params.folder.path, isDir: true, name: name(params.folder.path) }];
  const { todo, left, more, stopped } = await plan(ctx, folder, options, { subfolders: params.subfolders !== false, skipDone: params.skipDone !== false });
  if (stopped) return STOPPED;
  const r = await makeCopies(ctx, todo, options, { left, more });
  // In a workflow, a copy that failed fails the step (the details say which).
  if (r.details && r.details.some((d) => typeof d === 'object' && d.status === 'error')) r.status = 'error';
  return r;
});

FilePilotAPI.registerStep('check-sizes', async (params, ctx) => {
  if (!params.folder || !params.folder.path) throw new Error('Choose the folder');
  const maxSide = Number(params.maxSide) || 0;
  const maxKB = Number(params.maxKB) || 0;
  if (!maxSide && !maxKB) throw new Error('Give the largest size in pixels, in KB, or both');
  const folder = [{ path: params.folder.path, isDir: true, name: name(params.folder.path) }];
  const found = await collect(ctx, folder, { subfolders: params.subfolders !== false });
  if (found.stopped) return { status: 'warn', message: 'Stopped before the images were checked' };
  const { list, stopped } = await measure(ctx, found.images);
  if (stopped) return { status: 'warn', message: 'Stopped before all images were checked' };
  const tooBig = [];
  for (const r of list) {
    if (r.error) continue;
    const why = [];
    if (maxSide && Math.max(r.width, r.height) > maxSide) why.push(`${pixels(r)} px`);
    if (maxKB && r.bytes > maxKB * 1024) why.push(size(r.bytes));
    if (why.length) tooBig.push({ ...r, why });
  }
  const limit = [maxSide ? `${maxSide} px` : '', maxKB ? `${maxKB} KB` : ''].filter(Boolean).join(' or ');
  const firstOnly = `${found.more ? ` (only the first ${MAX_IMAGES})` : ''}${found.unreadable.length ? ` (${plural(found.unreadable.length, 'folder', 'folders')} could not be read)` : ''}`;
  if (!tooBig.length) return { message: `${plural(list.length, 'image', 'images')} checked${firstOnly}: none over ${limit}` };
  const look = params.fail ? 'error' : 'warn';
  /** @type {any[]} */
  const details = tooBig.slice(0, 50).map((r) => ({ text: `${r.path}: ${r.why.join(', ')}`, status: look }));
  if (tooBig.length > 50) details.push(`…and ${tooBig.length - 50} more`);
  return {
    status: look,
    message: `${plural(tooBig.length, 'image is', 'images are')} over ${limit}${firstOnly}`,
    stats: [
      { label: 'Checked', value: list.length },
      { label: 'Too big', value: tooBig.length },
    ],
    details,
  };
});

// ── plugins/image-tools/src/main.js ───────────────────────────────────────────

// Image tools: smaller and converted copies of images, made on your computer
// (the images are not sent anywhere). The originals are never changed.

FilePilotAPI.registerSetting('webSize', {
  label: 'Web-sized copies',
  type: 'number',
  default: 1600,
  help: 'Longest side in pixels, for “Make web-sized copies”.',
  group: 'Quick commands',
});
FilePilotAPI.registerSetting('thumbSize', {
  label: 'Thumbnails',
  type: 'number',
  default: 400,
  help: 'Longest side in pixels, for “Make thumbnails”.',
  group: 'Quick commands',
});
FilePilotAPI.registerSetting('quality', {
  label: 'Quality of JPEG and WebP (1–100)',
  type: 'number',
  default: 82,
  help: 'Lower is smaller; around 80 looks the same as the original on web pages.',
  group: 'Quick commands',
});
FilePilotAPI.registerSetting('smaller', {
  label: 'Never make a bigger file at the same size',
  type: 'boolean',
  default: true,
  help: 'When the width and height stay the same: an image already small is copied as it is, and a copy in another kind that would be bigger is not saved.',
  group: 'Quick commands',
});

// Plugins → Image tools → Check: whether this computer can make each kind.
FilePilotAPI.registerCheck(async () => {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    return { ok: false, message: 'This system cannot make images in plugins (it has no OffscreenCanvas): update it, or FilePilot' };
  }
  const can = [];
  const cannot = [];
  for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
    try {
      // A canvas saves only once it has a drawing context.
      const canvas = new OffscreenCanvas(1, 1);
      canvas.getContext('2d').fillRect(0, 0, 1, 1);
      const blob = await canvas.convertToBlob({ type });
      (blob.type === type ? can : cannot).push(KIND[type]);
    } catch (_) {
      cannot.push(KIND[type]);
    }
  }
  if (cannot.length) return { ok: false, message: `Saves ${can.join(' and ')}; this computer cannot save ${cannot.join(' or ')}` };
  return { ok: true, message: 'Ready: saves JPEG, PNG and WebP' };
});

if (typeof module !== 'undefined') module.exports = { copyPath, outputType, fit, dimensions, isCopy, sizeBox };
