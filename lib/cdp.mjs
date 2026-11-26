import {spawn, execFileSync} from 'node:child_process';
import {readFile, stat} from 'node:fs/promises';
import {dirname, join, normalize} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const powershell = String.raw`
  $package = Get-AppxPackage -Name 'OpenAI.Codex' | Select-Object -First 1
  if (-not $package) { exit 2 }
  $exe = Join-Path $package.InstallLocation 'app\ChatGPT.exe'
  $running = @(Get-Process -Name ChatGPT -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }).Count -gt 0
  [pscustomobject]@{executable=$exe; running=$running} | ConvertTo-Json -Compress`;

export function desktopInstallation() {
  const exe = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try {
    const result = execFileSync(exe, ['-NoProfile', '-NonInteractive', '-Command', powershell],
      {encoding: 'utf8', windowsHide: true, timeout: 12000});
    return JSON.parse(result);
  } catch {
    throw new Error('无法定位 Microsoft Store 版 Codex。');
  }
}

async function api(port, path) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {signal: AbortSignal.timeout(2000)});
  if (!response.ok) throw new Error(`DevTools HTTP ${response.status}`);
  return response.json();
}

export async function startDesktop(executable, profile, codexHome) {
  const startedAt = Date.now();
  const environment = {...process.env};
  if (codexHome) environment.CODEX_HOME = codexHome;
  const child = spawn(executable, ['--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${normalize(profile)}`], {cwd: dirname(executable), env: environment, stdio: 'ignore'});
  let failure;
  child.once('error', error => { failure = error; });
  const marker = join(profile, 'DevToolsActivePort');
  for (let attempt = 0; attempt < 80; attempt++) {
    if (failure) throw failure;
    if (child.exitCode != null || child.signalCode != null) throw new Error('Codex 启动进程已退出。');
    try {
      if ((await stat(marker)).mtimeMs >= startedAt - 1000) {
        const [portText, endpoint] = (await readFile(marker, 'utf8')).trim().split(/\r?\n/);
        const port = Number(portText);
        if (Number.isInteger(port) && port > 1023 && port <= 65535 && /^\/devtools\/browser\/[\da-f-]+$/i.test(endpoint)) {
          const version = await api(port, '/json/version');
          const socket = new URL(version.webSocketDebuggerUrl);
          if (socket.hostname === '127.0.0.1' && socket.pathname === endpoint && Number(socket.port) === port) {
            return {child, port, browserSocket: socket.href};
          }
        }
      }
    } catch { /* The port file or listener may still be initializing. */ }
    await delay(250);
  }
  if (codexHome) child.kill();
  throw new Error('Codex 未在启动时开放本机调试连接。请从原版快捷方式启动。');
}

export async function connect(socketUrl) {
  const address = new URL(socketUrl);
  if (address.protocol !== 'ws:' || address.hostname !== '127.0.0.1' || !address.port) {
    throw new Error('Only local Codex debug targets are supported.');
  }
  const socket = new WebSocket(socketUrl);
  const callbacks = new Map();
  const listeners = new Set();
  let sequence = 0;
  const connection = Promise.withResolvers();
  const timer = setTimeout(() => { connection.reject(new Error('DevTools connection timed out.')); socket.close(); }, 3500);
  socket.addEventListener('open', () => { clearTimeout(timer); connection.resolve(); }, {once: true});
  socket.addEventListener('error', () => {
    clearTimeout(timer);
    connection.reject(new Error('DevTools connection failed.'));
  }, {once: true});
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    const resolve = callbacks.get(message.id);
    if (resolve) resolve(message);
    for (const listener of listeners) listener(message);
  });
  await connection.promise;

  return {
    get open() { return socket.readyState === WebSocket.OPEN; },
    close() { socket.close(); },
    onMessage(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async send(method, params = {}) {
      if (socket.readyState !== WebSocket.OPEN) throw new Error('DevTools window closed.');
      const id = ++sequence;
      const response = Promise.withResolvers();
      const deadline = setTimeout(() => response.reject(new Error(`DevTools timed out: ${method}`)), 3500);
      callbacks.set(id, response.resolve);
      try {
        socket.send(JSON.stringify({id, method, params}));
        const message = await response.promise;
        if (message.error) throw new Error(`DevTools rejected ${method}: ${message.error.message}`);
        return message.result;
      } finally {
        callbacks.delete(id);
        clearTimeout(deadline);
      }
    },
  };
}

export function targets(port) {
  return api(port, '/json/list');
}

export async function evaluate(client, expression) {
  const result = await client.send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'Renderer error.');
  return result.result.value;
}

