import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import adapter from '../renderer/codex-adapter.js';
import focus from '../vendor/focus-core.js';
import { locateRollout, quotaWindows, readRollout, tokenSample } from '../lib/codex-data.mjs';
import { defaults, openConfig, validatePatch } from '../lib/config.mjs';
import { accountActivity, recentActivity } from '../lib/studio-data.mjs';
import { readSources, rendererSource, version } from '../launch.mjs';
import ecosystem from '../renderer/ecosystem.js';
import mascot from '../vendor/mascot-core.js';
import crab from '../vendor/crab-assets.js';

const id = '01a21225-1b9a-79b3-8b55-8580295a0d50';
const sample = JSON.stringify({ timestamp: '2026-11-25T11:24:37.085Z', type: 'event_msg',
  payload: { type: 'token_count', info: { model_context_window: 475000,
    last_token_usage: { total_tokens: 195592, input_tokens: 193771, cached_input_tokens: 193408,
      output_tokens: 1821, reasoning_output_tokens: 772, cache_write_input_tokens: 0 },
    total_token_usage: { total_tokens: 15538948, cached_input_tokens: 15266944 } } } });

test('rollout preserves the latest complete token event and unavailable fields', () => {
  const value = tokenSample([sample, '{"type":"event_msg","token_count"', '{"type":"event_msg","payload":{"type":"token_count","info":null}}']);
  assert.equal(value.modelContextWindow, 475000);
  assert.equal(value.last.totalTokens, 195592);
  assert.equal(value.last.cacheWriteInputTokens, 0);
  assert.equal(value.total.reasoningOutputTokens, null);
  assert.equal(Math.round(100 * value.last.totalTokens / value.modelContextWindow), 41);
});

test('quota uses only the real Codex five-hour and seven-day windows', () => {
  const a = { windowDurationMins: 300, usedPercent: 37, resetsAt: 1795617873 };
  const b = { windowDurationMins: 10080, usedPercent: 22, resetsAt: 1796186305 };
  const snapshot = { primary: a, secondary: b };
  const quota = quotaWindows({ rateLimitsByLimitId: { codex: snapshot, other: {} } });
  assert.deepEqual(quota.map(window => window.remaining), [63, 78]);
  assert.deepEqual(quotaWindows({ rateLimits: { ...snapshot, limitId: 'other' } }), []);
  assert.deepEqual(quotaWindows({ rateLimits: { limitId: 'codex', primary: { ...a, usedPercent: null } } }), []);
});

test('rollout access stays inside the session directory and matches the selected thread', async () => {
  const root = await mkdtemp(join(tmpdir(), 'codex-agy-test-'));
  const file = join(root, 'rollout-test-' + id + '.jsonl');
  try {
    await writeFile(file, sample + '\n');
    assert.equal(await locateRollout(root, file, id), file);
    assert.equal(await locateRollout(root, file, '../outside'), null);
    assert.equal(await locateRollout(root, file, '11111111-1111-1111-1111-111111111111'), null);
    const cached = await readRollout(file);
    assert.equal((await readRollout(file, cached)), cached);
    assert.equal(cached.sample.last.cachedInputTokens, 193408);
  } finally { await rm(file, { force: true }); await rmdir(root); }
});

test('concurrent config changes persist, and arbitrary writes are rejected', async () => {
  const root = await mkdtemp(join(tmpdir(), 'codex-agy-config-'));
  const file = join(root, 'config.json');
  try {
    const config = await openConfig(file);
    assert.equal(defaults.mascot, 'crab');
    assert.deepEqual(validatePatch({ mascot: 'crab', palette: 'unknown', path: '..', focusMode: 'true' }), { mascot: 'crab' });
    await Promise.all([config.update({ palette: 'crystal' }), config.update({ focusMode: true })]);
    assert.equal(JSON.parse(await readFile(file, 'utf8')).palette, 'crystal');
    assert.equal((await openConfig(file)).snapshot.focusMode, true);
  } finally { await rm(file, { force: true }); await rmdir(root); }
});

test('only protected combos yield to editors and menus, while F/T use the AGY matcher', () => {
  const editor = { closest: s => s.includes('.monaco-editor') };
  const menu = { getClientRects: () => [1], checkVisibility: () => true };
  const none = { querySelectorAll: () => [] };
  const open = { querySelectorAll: () => [menu] };
  assert.equal(adapter.reservedShortcut({ code: 'KeyA', shiftKey: true, altKey: true, target: editor }, none), true);
  assert.equal(adapter.reservedShortcut({ code: 'ArrowUp', altKey: true }, open), true);
  assert.equal(adapter.reservedShortcut({ code: 'KeyT', shiftKey: true, altKey: true, target: editor }, open), false);
  assert.equal(focus.matchFocusHotkey({ code: 'KeyF', shiftKey: true, altKey: true }), 'toggle-focus');
});

test('approval guard protects a whole virtualized turn', () => {
  const turn = { matches: () => false, querySelector: selector => selector === '[data-codex-approval-surface]' };
  const node = { closest: selector => selector.includes('data-virtualized-turn') ? turn : null };
  assert.equal(adapter.containsApproval(node), true);
  assert.equal(adapter.containsApproval(null), false);
});

test('renderer bundle contains all four source palettes and the measured transcript selector', async () => {
  const source = await readSources();
  for (const palette of ['obsidian', 'warm', 'crystal', 'alabaster']) assert.ok(source.layoutCss.includes('data-ag-cs-palette="' + palette + '"'));
  assert.ok(source.layoutCss.includes('[data-thread-find-target][data-rail-chat-transcript]'));
  assert.ok(!source.layoutCss.includes('[data-thread-reading]'));
});

test('Studio preserves real account counters and separates bounded chat activity', () => {
  const raw = { data: [{ updatedAt: 1795617873 }, { updatedAt: '1795617873' }, { updatedAt: null }],
    nextCursor: 'more' };
  const recent = recentActivity(raw, 2);
  assert.equal(recent.count, 2);
  assert.deepEqual(Object.values(recent.daily), [2]);
  assert.equal(recent.truncated, true);
  const account = accountActivity({ summary: { lifetimeTokens: '174700000', currentStreakDays: 0 },
    dailyUsageBuckets: [{ startDate: '2026-11-25', tokens: '567' }, { startDate: 'invalid', tokens: '8' }] });
  assert.equal(account.lifetime, 174700000);
  assert.equal(account.streak, 0);
  assert.equal(account.peakDaily, null);
  assert.deepEqual(account.daily, { '2026-11-25': 567 });
  assert.deepEqual(accountActivity(null).daily, {});
});

test('the mounted new-chat composer wins over an inactive conversation in the DOM', () => {
  const route = {};
  const rightGroup = {};
  const footer = { getClientRects: () => [1],
    closest: selector => selector === '[data-home-feed-composer]' ? route : null,
    querySelector: () => ({ firstElementChild: rightGroup }) };
  const doc = { querySelectorAll: () => [footer], querySelector: () => ({
    getAttribute: () => id,
  }) };
  const layout = adapter.layout(doc);
  assert.equal(layout.thread, null);
  assert.equal(layout.transcript, null);
  assert.equal(layout.home, route);
  assert.equal(layout.dock, rightGroup);
});

test('the native greeting is moved only when its logo and title form a passive pair', () => {
  const svg = {};
  const icon = { querySelector: tag => tag === 'svg' ? svg : null };
  const group = { children: [icon, {}], firstElementChild: icon, querySelector: () => null };
  const title = { parentElement: group };
  const region = { getClientRects: () => [1], querySelector: () => ({ parentElement: title }) };
  const page = { querySelectorAll: () => [region] };
  assert.deepEqual(adapter.homeGreeting(page), { group, title, icon });
  group.querySelector = () => ({ role: 'button' });
  assert.equal(adapter.homeGreeting(page), null);
});

test('v0.2 enables the existing conversation features by default', () => {
  assert.match(version, /^0\.2\.\d+$/);
  for (const key of ['artifactDrawer', 'toolFocusCollapse', 'historyNavigation', 'costGuard']) assert.equal(defaults[key], true);
});

test('every visible setting accepts a valid update through the same whitelist', () => {
  const settings = {
    palette: 'host', homeLayout: 'host', sidebarCompact: false, composerRestyle: false, focusMode: true,
    toolFocusCollapse: false, artifactDrawer: false, historyNavigation: false, costGuard: false, shortcuts: false,
    mascot: 'bongo-cat', crabSignboard: 'off',
  };
  assert.deepEqual(validatePatch(settings), settings);
});

test('settings reject malformed feature flags and unknown choices', () => {
  assert.deepEqual(validatePatch({ artifactDrawer: 0, historyNavigation: 'false', mascot: 'other', crabSignboard: true,
    costGuard: null, shortcuts: [], homeLayout: 'custom', token: 'secret' }), {});
  assert.deepEqual(validatePatch(null), {});
  assert.deepEqual(validatePatch([]), {});
});

async function withConfigFile(callback) {
  const root = await mkdtemp(join(tmpdir(), 'codex-agy-config-'));
  const file = join(root, 'config.json');
  try { await callback(file); }
  finally { await rm(file, { force: true }); await rmdir(root); }
}

test('a new profile uses the AGY look and keeps navigation available', () => withConfigFile(async file => {
  const { snapshot } = await openConfig(file);
  assert.deepEqual(
    [snapshot.palette, snapshot.homeLayout, snapshot.sidebarCompact, snapshot.mascot, snapshot.crabSignboard, snapshot.focusMode],
    ['claude', 'studio', false, 'crab', 'auto', false],
  );
}));

test('Windows install sync preserves a chosen Obsidian profile and its pre-upgrade backup', {
  skip: process.platform !== 'win32',
}, async () => {
  const temp = await realpath(tmpdir());
  const localData = await realpath(await mkdtemp(join(temp, 'codex-agy-install-')));
  assert.equal(dirname(localData), temp);
  const installer = fileURLToPath(new URL('../scripts/install.ps1', import.meta.url));
  const run = promisify(execFile);
  const sync = () => run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', installer, '-SyncOnly'], {
    env: { ...process.env, LOCALAPPDATA: localData },
    timeout: 15000,
  });
  const file = join(localData, 'codex-agy-style', 'config.json');
  const backup = join(dirname(file), 'config.before-v020.bak.json');
  const stored = '{ "palette": "obsidian", "mascot": "bongo-cat", "crabSignboard": "auto", "costGuard": false }\n';
  const original = '{ "palette": "obsidian", "mascot": "crab" }\n';
  try {
    await sync();
    await writeFile(file, stored);
    await writeFile(backup, original);
    await sync();
    assert.equal(await readFile(file, 'utf8'), stored);
    assert.equal(await readFile(backup, 'utf8'), original);
    assert.equal((await openConfig(file)).snapshot.costGuard, false);
  } finally { await rm(localData, { recursive: true }); }
});

test('shortcuts and all new component settings survive reopening the config', () => withConfigFile(async file => {
  const config = await openConfig(file);
  const patch = { artifactDrawer: false, toolFocusCollapse: false, historyNavigation: false,
    costGuard: false, shortcuts: false, crabSignboard: 'auto' };
  await config.update(patch);
  const reopened = await openConfig(file);
  assert.deepEqual(reopened.snapshot, { ...defaults, ...patch });
}));

test('Studio sorts, deduplicates and limits recent summaries to four threads', () => {
  const threadId = n => id.slice(0, -1) + n;
  const data = [0, 4, 2, 3, 1, 5].map(n => ({
    id: threadId(n), preview: 'Preview ' + n + '\nSecond line', cwd: n % 2 ? 'D:\\work\\Project' : '/work/Project/',
    updatedAt: 1795617873 + n,
  }));
  data.push({ ...data[1], name: 'Named thread', updatedAt: 1795617879 });
  const { threads, count } = recentActivity({ data }, 50);
  assert.equal(count, 7);
  assert.deepEqual(threads.map(thread => thread.id), [4, 5, 3, 2].map(threadId));
  assert.equal(threads[0].title, 'Named thread');
  assert.equal(threads[1].title, 'Preview 5');
  assert.ok(threads.every(thread => thread.project === 'Project' && /^\d{4}-\d{2}-\d{2}$/.test(thread.day)));
});

test('Studio matches the native thread ID ahead of a duplicate title and ignores hidden rows', () => {
  const button = {};
  const row = (id, visible = true) => ({
    getClientRects: () => visible ? [1] : [],
    getAttribute: key => key.endsWith('-id') ? id : 'Same title',
    querySelector: () => button,
  });
  const sidebar = { querySelectorAll: () => [row('local:other'), row('local:' + id, false), row('local:' + id)] };
  assert.equal(adapter.findThreadButton(sidebar, { id, title: 'Same title' }), button);
  assert.equal(adapter.findThreadButton(sidebar, { id: 'missing', title: 'Same title' }), null);
  assert.equal(adapter.findThreadButton(null, { id }), null);
});

test('renderer bundle carries the requested palette, executable components and both local pixel assets', async () => {
  const source = await readSources();
  for (const name of ['__agCsCrabAssets', '__agCsBongoAssets', '__codexAgyEcosystem']) assert.ok(source.cores.includes(name));
  for (const color of ['#191919', '#242322', '#2c2a28', '#faf9f5', '#f0ede4', '#d97757']) assert.ok(source.layoutCss.includes(color));
  assert.ok(source.ecosystemCss.includes('[data-cdx-agy-artifact-drawer]'));
  assert.doesNotThrow(() => new Function(rendererSource(source, defaults)));
});

test('Artifact extraction keeps multiline source and recognizes local preview formats', () => {
  const source = { textContent: '<svg>\r\n  <rect/>\r\n</svg>\n', getAttribute: () => null, querySelector: () => null };
  const block = { querySelector: () => source, getAttribute: key => key === 'data-language' ? 'svg' : null };
  assert.deepEqual(ecosystem.codeArtifact(block), {
    node: block, text: '<svg>\n  <rect/>\n</svg>', language: 'svg', kind: 'markup', lines: 3,
  });
  assert.equal(ecosystem.codeArtifact({ querySelector: () => null }), null);
});

test('crab extras play once and return to idle, then sleep and wake before typing', () => {
  const idle = mascot.levelFromActiveInfo({});
  for (const [index, key] of mascot.CRAB_EXTRAS.entries()) {
    const stage = mascot.freshStage(1000);
    const around = { extrasAllowed: true, extras: mascot.CRAB_EXTRAS, random: () => index / 3 };
    assert.equal(mascot.decideStage(stage, 1000, idle, around).key, 'idle');
    const now = stage.nextExtraAt;
    assert.deepEqual(mascot.decideStage(stage, now, idle, around), { key, mode: 'once', priority: 1 });
    mascot.finishStage(stage, key, now + crab.CRAB_SHEETS[key].frames * crab.CRAB_FRAME_MS, around.random);
    assert.equal(stage.extra, null);
    assert.equal(mascot.decideStage(stage, now + 4000, idle, around).key, 'idle');
  }
  const stage = mascot.freshStage(1000);
  const around = { extrasAllowed: false, extras: mascot.CRAB_EXTRAS, random: () => 0 };
  assert.equal(mascot.decideStage(stage, 31000, idle, around).key, 'idle');
  assert.equal(stage.nextExtraAt, 0);
  assert.equal(mascot.decideStage(stage, 61000, idle, around).key, 'sleeping');
  ecosystem.wakeMascot(stage, 62000);
  const typing = mascot.levelFromActiveInfo({ isRunning: true });
  assert.equal(mascot.decideStage(stage, 62000, typing, around).key, 'waking');
  mascot.finishStage(stage, 'waking', 64000, around.random);
  assert.equal(stage.waking, false);
  assert.equal(mascot.decideStage(stage, 64000, typing, around).key, 'typing');
});

test('mascot detects only current semantic state and celebrates completion or new approvals once', () => {
  const node = (label, hidden = false) => ({ disabled: false, closest: () => hidden, getAttribute: () => label });
  const scope = (entries = {}) => ({ querySelectorAll: selector => entries[selector] ?? [] });
  const composer = scope({ 'button[aria-label], button[title]': [node('停止生成')] });
  const latest = scope();
  const old = scope({ '[role="alert"]': [node('old error')] });
  const transcript = scope({ '[data-virtualized-turn], [data-turn-key]': [old, latest] });
  const running = ecosystem.mascotActivity(composer, transcript);
  assert.deepEqual(running, { isRunning: true, isThinking: false, hasError: false, hasApproval: false });
  assert.equal(ecosystem.mascotActivity(scope({ 'button[aria-label], button[title]': [node('Stop', true)] }), null).isRunning, false);
  const thinking = ecosystem.mascotActivity(null, scope({
    '[data-state="thinking"], [data-status="thinking"], [data-turn-status="thinking"]': [node('')],
  }));
  assert.equal(mascot.levelFromActiveInfo(thinking).animation, 'thinking');
  const error = ecosystem.mascotActivity(null, scope({
    '[role="alert"], [data-state="error"], [data-status="error"], [data-turn-status="failed"], [data-tool-status="failed"]': [node('')],
  }));
  assert.equal(mascot.levelFromActiveInfo(error).animation, 'error');
  const errorTurn = { ...scope(), matches: selector => selector.includes('[data-state="error"]'), closest: () => null };
  assert.equal(ecosystem.mascotActivity(null, errorTurn).hasError, true);
  const done = ecosystem.mascotActivity(null, null);
  assert.equal(ecosystem.attentionNeeded(running, done), true);
  assert.equal(ecosystem.attentionNeeded(done, done), false);
  assert.equal(ecosystem.attentionNeeded(running, error), false);
  const approval = ecosystem.mascotActivity(scope({ '[data-codex-approval-surface]': [node('')] }), null);
  assert.equal(ecosystem.attentionNeeded(done, approval), true);
  assert.equal(ecosystem.attentionNeeded(approval, approval), false);
  const stage = mascot.freshStage(0);
  mascot.takeMoment(stage, 'attention', 1000);
  assert.equal(mascot.decideStage(stage, 1000, mascot.levelFromActiveInfo(done), {}).key, 'happy');
  stage.reaction = { key: 'tickle', mode: 'once', fresh: false };
  assert.equal(mascot.decideStage(stage, 1000, mascot.levelFromActiveInfo(done), {}).key, 'tickle');
  mascot.finishStage(stage, 'tickle', 2000, Math.random);
  assert.equal(stage.reaction, null);
});

test('sprite renderer retains quota clearance and performance guards without new observers', async () => {
  const script = await readFile(new URL('../renderer/ecosystem.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../renderer/ecosystem.css', import.meta.url), 'utf8');
  assert.match(script, /extrasAllowed = mascotName === 'crab' && !config.focusMode && !reducedMotion.matches/);
  assert.match(script, /toggleAttribute\('data-cdx-agy-mascot-avoid-quota', Boolean\(composerRoot.closest\('\[data-home-feed-composer\]'/);
  assert.match(css, /\[data-cdx-agy-mascot-avoid-quota\] \{ inset-inline-end: 96px/);
  assert.match(script, /mascotCore.frameOffset/);
  assert.match(script, /REPO_STAR_URL = 'https:\/\/github\.com\/junjiemi23-ship-it\/codex-agy-style-focus'/);
  assert.match(script, /window\.open\(REPO_STAR_URL, '_blank', 'noopener,noreferrer'\)/);
  assert.match(script, /localStorage\.setItem\(SIGNBOARD_STORAGE_KEY/);
  assert.match(script, /pointerenter.*clearTimeout\(signboardTimer\)/);
  assert.match(script, /translate3d/);
  assert.match(script, /visibilitychange.*stopAnimation/);
  assert.doesNotMatch(script, /new MutationObserver|mascotImage.setAttribute\('[xy]'/);
  const frameLoop = script.slice(script.indexOf('function updateSprite()'), script.indexOf('function removeMascot()'));
  assert.doesNotMatch(frameLoop, /getBoundingClientRect|getClientRects|querySelector/);
  assert.doesNotMatch(css, /:has\(/);
});

test('Windows shortcut shows failures and the launcher is Unicode Chinese', async () => {
  const install = await readFile(new URL('../scripts/install.ps1', import.meta.url), 'utf8');
  const args = install.split('\n').find(line => line.includes('$shortcut.Arguments ='));
  assert.match(args, /\/nologo/);
  assert.doesNotMatch(args, /\/B\b/i);
  const bytes = await readFile(new URL('../scripts/start.vbs', import.meta.url));
  assert.deepEqual([...bytes.subarray(0, 2)], [255, 254]);
  const launcher = bytes.toString('utf16le');
  assert.match(launcher, /请先彻底退出当前原版 Codex/);
  assert.match(launcher, /If Err.Number <> 0 Then Fail/);
});

test('tokenSample computes per-turn deltaTokens and turnIndex while skipping duplicate snapshots', () => {
  const row = (ts, lastTotal, sumTotal) => JSON.stringify({
    type: 'event_msg', timestamp: ts, payload: {
      type: 'token_count',
      info: {
        model_context_window: 200000,
        last_token_usage: { total_tokens: lastTotal, input_tokens: lastTotal - 1000, output_tokens: 1000 },
        total_token_usage: { total_tokens: sumTotal },
      },
    },
  });
  const sample = tokenSample([
    row('2026-11-27T00:00:01Z', 10000, 10000),
    row('2026-11-27T00:00:02Z', 10000, 10000),
    row('2026-11-27T00:00:05Z', 32300, 42300),
    row('2026-11-27T00:00:06Z', 32300, 42300),
  ]);
  assert.equal(sample.deltaTokens, 22300);
  assert.equal(sample.turnIndex, 2);
  const spike = ecosystem.detectTokenSpike(sample);
  assert.equal(spike.deltaTokens, 22300);
  assert.equal(spike.turnIndex, 2);
  assert.equal(ecosystem.formatCompactTokens(spike.deltaTokens), '22.3k');
  assert.equal(ecosystem.detectTokenSpike({ deltaTokens: 12000 }), null);
});
