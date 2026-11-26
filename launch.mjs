import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { connect, desktopInstallation, evaluate, startDesktop, targets } from './lib/cdp.mjs';
import { createCodexClient, locateRollout, quotaWindows, readRollout, threadIdPattern } from './lib/codex-data.mjs';
import { openConfig, validatePatch } from './lib/config.mjs';
import { accountActivity, recentActivity } from './lib/studio-data.mjs';

const read = name => readFile(new URL(name, import.meta.url), 'utf8');
export const version = JSON.parse(await read('./package.json')).version;
const patchBinding = 'codexAgyPatch_' + version.replaceAll('.', '_');
const profile = () => join(process.env.APPDATA, 'Codex', 'web', 'Codex');
export const settingsDirectory = () => join(process.env.LOCALAPPDATA, 'codex-agy-style');
const sessionRoot = () => join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'sessions');

export async function readSources() {
  const scripts = await Promise.all([
    './vendor/focus-core.js', './vendor/usage-core.js', './vendor/mascot-core.js', './vendor/crab-assets.js',
    './vendor/bongo-assets.js', './renderer/codex-adapter.js', './renderer/studio.js', './renderer/ecosystem.js', './renderer/panel.js',
  ].map(read));
  const styles = await Promise.all(['./vendor/palettes.css', './renderer/codex-layout.css', './renderer/panel.css',
    './renderer/studio.css', './renderer/ecosystem.css'].map(read));
  return { cores: scripts.slice(0, -1).join('\n;\n'), panel: scripts.at(-1), layoutCss: styles.slice(0, 2).join('\n'),
    panelCss: styles[2], studioCss: styles[3], ecosystemCss: styles[4] };
}

export function rendererSource(sources, config) {
  const bootstrap = JSON.stringify({ version, patchBinding, config: validatePatch(config), layoutCss: sources.layoutCss, panelCss: sources.panelCss,
    studioCss: sources.studioCss, ecosystemCss: sources.ecosystemCss });
  return '(() => {if (top !== window || location.origin !== "app://-" || window.__codexAgyPhase1) return;'
    + ' const enhance = () => {' + sources.cores + '\n;window.__codexAgyBootstrap=' + bootstrap + ';\n' + sources.panel
    + '\n};if (document.readyState === "loading") addEventListener("DOMContentLoaded", enhance, {once:true});else enhance();})()';
}

export async function attachRenderer(target, sources, config, patch) {
  const client = await connect(target.webSocketDebuggerUrl);
  const active = await evaluate(client, 'window.__codexAgyPhase1 ? window.__codexAgyPhase1.version ?? "legacy" : null')
    .catch(() => 'unavailable');
  if (active && active !== version) {
    client.close();
    throw new Error('The target already contains an active enhancement.');
  }
  let detachListener;
  let startup;
  async function dispose() {
    detachListener?.();
    if (!client.open) return;
    await evaluate(client, 'if (window.__codexAgyPhase1?.version === ' + JSON.stringify(version) + ') {'
      + 'window.__codexAgyPhase1.dispose(); delete window[' + JSON.stringify(patchBinding) + '];}').catch(() => {});
    if (startup) await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: startup.identifier }).catch(() => {});
    await client.send('Runtime.removeBinding', { name: patchBinding }).catch(() => {});
    client.close();
  }
  try {
    detachListener = client.onMessage(event => {
      if (event.method !== 'Runtime.bindingCalled' || event.params?.name !== patchBinding) return;
      const data = event.params.payload;
      if (typeof data !== 'string' || data.length > 512) return;
      try { void patch(validatePatch(JSON.parse(data))); } catch { /* Ignore invalid patches. */ }
    });
    await client.send('Runtime.addBinding', { name: patchBinding });
    const source = rendererSource(sources, config);
    startup = await client.send('Page.addScriptToEvaluateOnNewDocument', { source });
    if (active) await evaluate(client, 'window.__codexAgyPhase1.configure(' + JSON.stringify(validatePatch(config)) + ')');
    else await evaluate(client, source);
    return { client, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}

export async function attachedTargets() {
  const marker = await readFile(join(profile(), 'DevToolsActivePort'), 'utf8');
  const [portText, endpoint] = marker.trim().split(/\r?\n/);
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^\/devtools\/browser\/[\da-f-]+$/i.test(endpoint)) {
    throw new Error('无效的 Codex 调试入口。');
  }
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const verify = [
    "$pkg=Get-AppxPackage -Name 'OpenAI.Codex' | Select-Object -First 1",
    "$exe=Join-Path $pkg.InstallLocation 'app\\ChatGPT.exe'",
    "$listeners=@(Get-NetTCPConnection -LocalPort " + port + " -State Listen -ErrorAction SilentlyContinue)",
    "if($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne '127.0.0.1'){exit 3}",
    "$owner=Get-Process -Id $listeners[0].OwningProcess -ErrorAction Stop",
    "if($owner.Path -ne $exe){exit 4}",
  ].join('\n');
  execFileSync(shell, ['-NoProfile', '-NonInteractive', '-Command', verify], { windowsHide: true, timeout: 12000 });
  const version = await fetch('http://127.0.0.1:' + port + '/json/version', { signal: AbortSignal.timeout(2000) }).then(res => res.json());
  if (version.webSocketDebuggerUrl !== 'ws://127.0.0.1:' + port + endpoint) throw new Error('调试入口与默认 Profile 不匹配。');
  return codexPages(await targets(port));
}

function codexPages(pages) {
  return pages.filter(page => page.type === 'page' && page.url.startsWith('app://-/') && page.webSocketDebuggerUrl);
}

export function createFeed(executable) {
  let server;
  let closed = false;
  let windows = [];
  let due = 0;
  let activity;
  let account;
  let studioDue = 0;
  let accountDue = 0;
  const threads = new Map();

  async function rpc() {
    if (closed) throw new Error('The telemetry feed has closed.');
    if (!server?.open) {
      server = await createCodexClient(executable);
      if (closed) { server.close(); throw new Error('The telemetry feed has closed.'); }
    }
    return server;
  }

  return {
    async refreshQuota() {
      if (Date.now() < due) return windows;
      due = Date.now() + 15000;
      try {
        const client = await rpc();
        const account = await client.send('account/read', { refreshToken: false });
        windows = account?.account?.type === 'chatgpt' ? quotaWindows(await client.send('account/rateLimits/read')) : [];
        due = Date.now() + 180000;
      } catch { /* Preserve a still-valid snapshot while the read-only RPC recovers. */ }
      return windows;
    },
    async context(id) {
      if (typeof id !== 'string' || !threadIdPattern.test(id)) return null;
      try {
        let entry = threads.get(id);
        if (!entry || (!entry.file && Date.now() >= entry.retry)) {
          const client = await rpc();
          const result = await client.send('thread/read', { threadId: id, includeTurns: false });
          const file = result?.thread?.id === id ? await locateRollout(sessionRoot(), result.thread.path, id) : null;
          entry = { file, retry: Date.now() + 10000 };
          if (threads.size >= 32) threads.delete(threads.keys().next().value);
          threads.set(id, entry);
        }
        if (!entry.file) return null;
        entry.read = await readRollout(entry.file, entry.read);
        return entry.read.sample;
      } catch {
        threads.delete(id);
        return null;
      }
    },
    async studio() {
      const now = Date.now();
      if (now >= studioDue) {
        studioDue = now + 60000;
        try {
          const client = await rpc();
          const limit = 50;
          activity = recentActivity(await client.send('thread/list', { limit, archived: false }), limit);
          if (now >= accountDue) {
            accountDue = now + 60000;
            void client.send('account/usage/read', {}).then(value => {
              const snapshot = accountActivity(value);
              if (!Object.keys(snapshot.daily).length && snapshot.lifetime == null) return;
              account = snapshot;
              accountDue = Date.now() + 300000;
            }).catch(() => {});
          }
        } catch { /* Keep the latest successful results for the Studio view. */ }
      }
      return { recent: activity ?? null, account: account ?? null };
    },
    close() { closed = true; server?.close(); },
  };
}

async function run(attachOnly) {
  const { executable, running } = desktopInstallation();
  if (running && !attachOnly) throw new Error('请完全退出当前 Codex 后再从 Codex (AGY Style) 启动。');
  const config = await openConfig(join(settingsDirectory(), 'config.json'));
  const source = await readSources();
  const firstPage = attachOnly ? (await attachedTargets())[0] : null;
  if (attachOnly && !firstPage) throw new Error('找不到可以接管的 Codex 窗口。');
  const { child, port } = firstPage ? { port: Number(new URL(firstPage.webSocketDebuggerUrl).port) }
    : await startDesktop(executable, profile());
  const feed = createFeed(join(dirname(executable), 'resources', 'codex.exe'));
  const windows = new Map();
  let stopped = false;
  let lastSeen = Date.now();
  const stop = () => { stopped = true; feed.close(); };
  child?.once('exit', stop);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  async function patch(next) {
    await config.update(next).catch(() => {});
    const snapshot = JSON.stringify(validatePatch(config.snapshot));
    await Promise.allSettled([...windows.values()].map(({ client }) =>
      evaluate(client, 'window.__codexAgyPhase1?.configure(' + snapshot + ')')));
  }

  try {
    while (!stopped && child?.exitCode == null && child?.signalCode == null) {
      const pages = codexPages(await targets(port).catch(() => []));
      if (pages.length) lastSeen = Date.now();
      else if (attachOnly && Date.now() - lastSeen > 12000) break;
      for (const target of pages) {
        if (stopped) break;
        if (!windows.get(target.id)?.client.open) {
          const bound = await attachRenderer(target, source, config.snapshot, patch).catch(() => null);
          if (bound) windows.set(target.id, bound);
        }
      }
      for (const [id, bound] of windows) if (!bound.client.open) windows.delete(id);
      if (windows.size) {
        const quota = await feed.refreshQuota();
        for (const { client } of windows.values()) {
          if (stopped) break;
          try {
            const observation = await evaluate(client, 'window.__codexAgyPhase1?.observe()');
            if (!observation) continue;
            const sample = await feed.context(observation.thread);
            const studio = observation.home ? await feed.studio() : undefined;
            const state = JSON.stringify({ thread: observation.thread, sample, windows: quota, studio });
            await evaluate(client, 'window.__codexAgyPhase1?.update(' + state + ', ' + JSON.stringify(version) + ')');
          } catch { /* A window may have closed or navigated during the read. */ }
        }
      }
      if (!stopped) await delay(4000);
    }
  } finally {
    feed.close();
    await Promise.allSettled([...windows.values()].map(bound => bound.dispose()));
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(process.argv.includes('--attach')).catch(error => { console.error(error.message); process.exitCode = 1; });
}

