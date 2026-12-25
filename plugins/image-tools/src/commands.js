// Right-click commands: web copies, WebP copies, thumbnails, resize, image info.

import { plural, size } from '../../../shared/format.js';
import { KIND, dimensions, fit, measure, name, pixels, typeOf } from './images.js';
import { STOPPED, collect, makeCopies, numberSetting, plan, quick, smallerSetting } from './copies.js';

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
export function sizeBox(answer, sizes) {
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
