// Helpers for the WebContainer-style file tree stored on a project:
//   { "app.js": { file: { contents: "..." } }, "src": { directory: { ... } } }
//
// MongoDB field names may not safely contain '.' or start with '$', but real filenames
// ("app.js", "package.json") always contain dots. Keys are therefore encoded with a
// full-width full stop (U+FF0E) when written and decoded again when read, which works on
// every MongoDB version (and compatible servers) and is invisible to API consumers.

export const DOT_ESCAPE = '\uFF0E';
export const MAX_FILE_TREE_BYTES = 2 * 1024 * 1024;
const MAX_DEPTH = 12;
const MAX_KEYS_PER_LEVEL = 1000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const invalid = () => new Error('Invalid fileTree');

const isPlainObject = (v) => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/** Throws `Invalid fileTree` unless `value` is a safe, bounded, JSON-like tree. */
export const validateFileTree = (value) => {
  if (value === undefined) throw new Error('fileTree is required');
  if (!isPlainObject(value)) throw invalid();

  const walk = (node, depth) => {
    if (depth > MAX_DEPTH) throw invalid();
    if (node === null) return;
    const t = typeof node;
    if (t === 'string' || t === 'boolean') return;
    if (t === 'number') { if (!Number.isFinite(node)) throw invalid(); return; }
    if (Array.isArray(node)) {
      if (node.length > MAX_KEYS_PER_LEVEL) throw invalid();
      node.forEach((item) => walk(item, depth + 1));
      return;
    }
    if (isPlainObject(node)) {
      const keys = Object.keys(node);
      if (keys.length > MAX_KEYS_PER_LEVEL) throw invalid();
      for (const key of keys) {
        if (key.startsWith('$') || key.includes('\0') || key.length === 0 || key.length > 255 || FORBIDDEN_KEYS.has(key)) throw invalid();
        walk(node[key], depth + 1);
      }
      return;
    }
    throw invalid();
  };

  walk(value, 0);
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') > MAX_FILE_TREE_BYTES) throw invalid();
};

const mapKeys = (node, fn) => {
  if (Array.isArray(node)) return node.map((n) => mapKeys(n, fn));
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) out[fn(k)] = mapKeys(v, fn);
    return out;
  }
  return node;
};

export const encodeFileTree = (tree) => mapKeys(tree, (k) => k.split('.').join(DOT_ESCAPE));
export const decodeFileTree = (tree) => mapKeys(tree, (k) => k.split(DOT_ESCAPE).join('.'));

/**
 * Normalises an AI-produced tree to the flat WebContainer format the editor understands:
 * only entries shaped { file: { contents: string } } are kept (a bare string becomes file contents).
 */
export const normalizeAiFileTree = (tree) => {
  const out = {};
  if (!isPlainObject(tree)) return out;
  for (const [name, value] of Object.entries(tree)) {
    if (!name || name.startsWith('$') || FORBIDDEN_KEYS.has(name) || name.includes('/') || name.length > 255) continue;
    if (typeof value === 'string') out[name] = { file: { contents: value } };
    else if (isPlainObject(value) && isPlainObject(value.file) && typeof value.file.contents === 'string') {
      out[name] = { file: { contents: value.file.contents } };
    }
  }
  return out;
};
