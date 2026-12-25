// Making the copies: finding the images, decoding, resizing, saving, and the report.

import { errorText, isStop } from '../../../shared/errors.js';
import { plural, size } from '../../../shared/format.js';
import { KIND, MAX_IMAGES, OUR_SUFFIXES, copyPath, fit, isCopy, key, name, outputType, typeOf } from './images.js';

/**
 * The images to work on: the chosen files, and the images in the chosen
 * folders (with `subfolders`, also deeper; never in hidden folders).
 * `seen`: every file found in those folders, to know which copies exist.
 * `unreadable`: folders inside that could not be read.
 */
export async function collect(ctx, files, { subfolders = true, skipCopies = [] } = {}) {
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
export async function makeCopy(ctx, path, { maxW, maxH, format, quality, suffix, smaller = true, cache = undefined }) {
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
export const smallerBy = (before, after) => {
  if (!before) return '—';
  const pct = Math.round((1 - after / before) * 100);
  return pct >= 0 ? `${pct}%` : `bigger by ${-pct}%`;
};

export const madeLine = (r) =>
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
export async function makeCopies(ctx, images, options, { left = [], more = false, noun = ['copy', 'copies'] } = {}) {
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
export async function plan(ctx, files, options, { subfolders = true, skipDone = true } = {}) {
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
export const STOPPED = { status: 'warn', title: 'Stopped', message: 'Stopped before any copies were made' };

export async function numberSetting(k, fallback) {
  const v = Number(await FilePilotAPI.getSetting(k));
  return Number.isFinite(v) && v > 0 ? v : fallback;
}
export async function smallerSetting() {
  const v = await FilePilotAPI.getSetting('smaller');
  return v === null || v === undefined || v === '' ? true : String(v) !== 'false';
}

/** A quick command: no questions, sizes from the settings. */
export async function quick(ctx, options, noun) {
  const { todo, left, more, stopped } = await plan(ctx, ctx.files, options);
  if (stopped) return STOPPED;
  return makeCopies(ctx, todo, options, { left, more, noun });
}
