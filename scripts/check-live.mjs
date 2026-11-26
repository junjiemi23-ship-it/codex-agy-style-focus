import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { attachedTargets, attachRenderer, createFeed, readSources } from '../launch.mjs';
import { connect, desktopInstallation, evaluate } from '../lib/cdp.mjs';
import { openConfig, validatePatch } from '../lib/config.mjs';

const destination = process.argv[2];
if (!destination) throw new Error('Supply a separate probe config path.');
const configFile = resolve(destination);
const pages = await attachedTargets();
assert.ok(pages.length > 0, 'An existing signed-in Codex CDP window is required');
const config = await openConfig(configFile);
const source = await readSources();
const { executable } = desktopInstallation();
const feed = createFeed(join(dirname(executable), 'resources', 'codex.exe'));
let patchErr;
let bound;
try {
  bound = await attachRenderer(pages[0], source, config.snapshot, async patch => {
    try {
      await config.update(patch);
      const snapshot = JSON.stringify(validatePatch(config.snapshot));
      await evaluate(bound.client, 'window.__codexAgyPhase1.configure(' + snapshot + ')');
    } catch (error) { patchErr = error; }
  });
  const js = expression => evaluate(bound.client, expression);
  const run = (fn, input) => js('(' + fn.toString() + ')(' + JSON.stringify(input) + ')');
  const initial = await js('window.__codexAgyPhase1.observe()');
  assert.ok(initial.thread, 'An active chat is open');
  const quota = await feed.refreshQuota();
  const sample = await feed.context(initial.thread);
  assert.deepEqual(quota.map(w => w.minutes).sort((a, b) => a - b), [300, 10080]);
  assert.ok(sample?.last?.totalTokens && sample.modelContextWindow > 0, 'Signed-in rollout resolves from RPC thread path');
  await js('window.__codexAgyPhase1.update(' + JSON.stringify({ thread: initial.thread, sample, windows: quota }) + ')');
  const panel = await run(() => {
    const shadow = document.querySelector('[data-cdx-agy-ui]')?.shadowRoot;
    const trigger = shadow?.querySelector('.trigger');
    trigger?.click();
    return { open: shadow?.querySelector('#panel')?.matches(':popover-open'), label: trigger?.getAttribute('aria-label'),
      tabs: shadow?.querySelectorAll('[role=tab]').length, context: shadow?.querySelector('dl')?.textContent,
      warning: !shadow?.querySelector('.notice')?.hidden,
      native: [...document.querySelectorAll('[data-composer-layout] [role="img"][aria-label]')]
        .map(e => e.getAttribute('aria-label')).find(s => /^(Context|上下文)/i.test(s)) };
  });
  assert.ok(panel.open);
  assert.equal(panel.tabs, 4);
  assert.match(panel.context, new RegExp(String(sample.modelContextWindow).split('').join('[,\\s]?')));
  const used = 100 * sample.last.totalTokens / sample.modelContextWindow;
  const nativeUsed = Number(panel.native?.match(/(\d+)%/)?.[1]);
  assert.match(panel.label, new RegExp(String(Math.round(Math.max(0, 100 - used))) + '%'));
  if (Number.isFinite(nativeUsed) && Math.abs(nativeUsed - used) > 2) assert.equal(panel.warning, true);

  const details = await run(() => {
    const shadow = document.querySelector('[data-cdx-agy-ui]').shadowRoot;
    return [1, 2, 3].map(i => {
      shadow.querySelector('#tab-' + i).click();
      return shadow.querySelector('dl').textContent;
    });
  });
  assert.match(details[0], /%/);
  assert.match(details[1], /%/);
  assert.equal((details[2].match(/%/g) ?? []).length, 2);

  const palettes = { obsidian: ['#0e0e11', '#18181e'], warm: ['#141413', '#1e1d19'],
    crystal: ['#f4f7fb', '#ffffff'], alabaster: ['#f6f4ee', '#fdfbf6'] };
  for (const [name, [canvas, diff]] of Object.entries(palettes)) {
    await run(name => {
      const shadow = document.querySelector('[data-cdx-agy-ui]').shadowRoot;
      const select = shadow.querySelector('#palette');
      select.value = name;
      select.dispatchEvent(new Event('change'));
    }, name);
    let observed;
    for (let check = 0; check < 20; check++) {
      await delay(100);
      observed = await run(() => {
        const css = getComputedStyle(document.documentElement);
        return [document.documentElement.getAttribute('data-ag-cs-palette'), css.getPropertyValue('--ag-cs-canvas').trim(),
          css.getPropertyValue('--color-token-diff-surface').trim()];
      });
      if (observed[0] === name) break;
    }
    if (patchErr) throw patchErr;
    assert.deepEqual(observed, [name, canvas, diff]);
    assert.equal(JSON.parse(await readFile(configFile, 'utf8')).palette, name);
  }

  await run(() => {
    const field = document.querySelector('[data-cdx-agy-ui]').shadowRoot.querySelector('#focusMode');
    field.checked = true;
    field.dispatchEvent(new Event('change'));
  });
  await delay(200);
  assert.equal(JSON.parse(await readFile(configFile, 'utf8')).focusMode, true);
  const focused = await run(() => ({
    enabled: document.documentElement.hasAttribute('data-cdx-agy-focus'),
    sidebarWidth: document.querySelector('[data-sidebar-navigation-root]')?.getBoundingClientRect().width,
    shellSidebarWidth: document.querySelector('[data-app-shell-left-panel-appearance]')?.getBoundingClientRect().width,
    transcriptMounted: Boolean(document.querySelector('[data-thread-find-target][data-rail-chat-transcript]')),
  }));
  assert.equal(focused.enabled, true);
  assert.equal(focused.sidebarWidth, 0);
  assert.equal(focused.shellSidebarWidth, 0);
  console.log(JSON.stringify({ palettes: Object.keys(palettes), native: panel.native, displayed: panel.label,
    used: Math.round(100 * used) / 100, warning: panel.warning, tabs: panel.tabs, quotaWindows: quota.map(w => w.minutes), focused }));
} finally {
  feed.close();
  if (bound) {
    await bound.dispose();
    const observer = await connect(pages[0].webSocketDebuggerUrl);
    try {
      const remains = await evaluate(observer, 'Boolean(window.__codexAgyPhase1 ||'
        + 'document.querySelector("[data-cdx-agy-ui]") || document.documentElement.hasAttribute("data-cdx-agy-tone"))');
      assert.equal(remains, false, 'Probe and styles fully detached');
      console.log('Live Phase 1 probe removed');
    } finally { observer.close(); }
  }
}
