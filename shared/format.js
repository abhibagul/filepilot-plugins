// Numbers and sizes in words.

/** "1 file", "2,500 files"; `many` for words that do not just take an s. */
export const plural = (n, one, many = one + 's') => `${Number(n).toLocaleString('en')} ${n === 1 ? one : many}`;

/** A file's size: "640 bytes", "12 KB", "3.4 MB", "2.1 GB". */
export const size = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} bytes`);
