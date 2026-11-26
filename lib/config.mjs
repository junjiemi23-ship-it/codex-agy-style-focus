import { readFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import focus from '../vendor/focus-core.js';

export const defaults = Object.freeze({
  palette: 'claude', homeLayout: 'studio', sidebarCompact: false, composerRestyle: true,
  focusMode: false, ringMode: 'dual', mascot: 'crab', crabSignboard: 'auto',
  artifactDrawer: true, toolFocusCollapse: true, historyNavigation: true, costGuard: true,
  shortcuts: true, artifactShortcut: true, historyShortcut: true,
});
const toggles = new Set(Object.keys(defaults).filter(key => typeof defaults[key] === 'boolean'));
const options = {
  palette: focus.PALETTE_OPTIONS,
  homeLayout: ['studio', 'host'],
  ringMode: ['dual', 'context', 'quota'],
  mascot: ['bongo-cat', 'crab', 'off'],
  crabSignboard: ['auto', 'care', 'off'],
};

export function validatePatch(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([key, item]) =>
    toggles.has(key) ? typeof item === 'boolean' : Object.hasOwn(options, key) && options[key].includes(item)));
}

export async function openConfig(file) {
  let stored;
  try { stored = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  let data = { ...defaults, ...validatePatch(stored) };
  let pending = Promise.resolve();

  async function save(next) {
    await mkdir(dirname(file), { recursive: true });
    const temp = file + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temp, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' });
      await rename(temp, file);
    } finally { await rm(temp, { force: true }).catch(() => {}); }
  }

  if (!stored) await save(data);
  return {
    get snapshot() { return { ...data }; },
    update(patch) {
      const accepted = validatePatch(patch);
      const result = pending.then(async () => {
        if (!Object.keys(accepted).length) return;
        const next = { ...data, ...accepted };
        await save(next);
        data = next;
      });
      pending = result.catch(() => {});
      return result;
    },
  };
}
