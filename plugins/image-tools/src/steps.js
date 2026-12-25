// Workflow blocks: resize, resize a folder, check sizes.

import { plural, size } from '../../../shared/format.js';
import { MAX_IMAGES, measure, name, pixels } from './images.js';
import { STOPPED, collect, madeLine, makeCopies, makeCopy, plan, smallerBy } from './copies.js';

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
