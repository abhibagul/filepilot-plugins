// Work on many things, a few at a time.

/**
 * fn on each item, `limit` at a time (a server answers several requests sooner than one after another, and
 * is not crowded by all at once); the results in the items' order.
 */
export async function eachAtOnce(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
