import { spawn } from 'node:child_process';
import { open, realpath } from 'node:fs/promises';
import { basename, isAbsolute, relative, sep } from 'node:path';
import { createInterface } from 'node:readline';

const methods = new Set(['initialize', 'account/read', 'account/rateLimits/read', 'account/usage/read', 'thread/list', 'thread/read']);
export const threadIdPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const numericFields = {
  total_tokens: 'totalTokens', input_tokens: 'inputTokens', cached_input_tokens: 'cachedInputTokens',
  cache_write_input_tokens: 'cacheWriteInputTokens', output_tokens: 'outputTokens',
  reasoning_output_tokens: 'reasoningOutputTokens',
};

function number(value) {
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function tokenSample(lines) {
  let latest = null;
  let previousLastTokens = null;
  const seenTotals = new Set();
  for (let index = lines.length - 1; index >= 0; index--) {
    if (!lines[index].includes('"token_count"')) continue;
    let entry;
    try { entry = JSON.parse(lines[index]); } catch { continue; }
    const { info, type } = entry.payload ?? {};
    if (entry.type !== 'event_msg' || type !== 'token_count' || !info?.last_token_usage) continue;
    const map = data => Object.fromEntries(Object.entries(numericFields).map(([source, key]) => [key, number(data?.[source])]));
    const last = map(info.last_token_usage);
    const total = map(info.total_token_usage);
    const totalKey = total.totalTokens ?? `${entry.timestamp}:${last.totalTokens}`;
    seenTotals.add(totalKey);
    if (!latest) {
      latest = { timestamp: entry.timestamp, last, total, modelContextWindow: number(info.model_context_window) };
    } else if (previousLastTokens == null && total.totalTokens !== latest.total.totalTokens && last.totalTokens != null) {
      previousLastTokens = last.totalTokens;
    }
  }
  if (!latest) return null;
  const deltaTokens = previousLastTokens != null && latest.last.totalTokens != null
    ? Math.max(0, latest.last.totalTokens - previousLastTokens) : null;
  return { ...latest, deltaTokens, turnIndex: seenTotals.size || null };
}

export function quotaWindows(result) {
  const legacy = result?.rateLimits;
  const snapshot = result?.rateLimitsByLimitId?.codex ?? (legacy?.limitId === 'codex' ? legacy : null);
  return [snapshot?.primary, snapshot?.secondary].filter(window =>
    [300, 10080].includes(window?.windowDurationMins) && number(window.usedPercent) != null)
    .map(window => ({ minutes: window.windowDurationMins, remaining: 100 - Math.min(100, window.usedPercent),
      resetsAt: number(window.resetsAt) }));
}

function isWithin(root, filename) {
  const tail = relative(root, filename);
  return tail !== '' && !isAbsolute(tail) && tail !== '..' && !tail.startsWith('..' + sep);
}

export async function locateRollout(root, filename, id) {
  if (!threadIdPattern.test(id) || typeof filename !== 'string' || !isAbsolute(filename)) return null;
  const [home, file] = await Promise.all([realpath(root), realpath(filename)]).catch(() => []);
  return home && isWithin(home, file) && basename(file).toLowerCase().endsWith(id.toLowerCase() + '.jsonl') ? file : null;
}

export async function readRollout(filename, previous) {
  const file = await open(filename, 'r');
  try {
    const { size, mtimeMs } = await file.stat();
    if (previous?.size === size && previous?.mtimeMs === mtimeMs) return previous;
    const length = Math.min(size, 2 * 1024 * 1024);
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await file.read(buffer, 0, length, size - length);
    const lines = buffer.subarray(0, bytesRead).toString('utf8').split('\n');
    const sample = tokenSample(lines);
    return { size, mtimeMs, sample: sample ?? (size >= (previous?.size ?? Infinity) ? previous?.sample : null) ?? null };
  } finally {
    await file.close();
  }
}

export async function createCodexClient(executable) {
  const server = spawn(executable, ['app-server', '--listen', 'stdio://'],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const lines = createInterface({ input: server.stdout });
  const requests = new Map();
  let sequence = 0;
  let stopped = false;
  let closed = false;

  function end() {
    stopped = true;
    for (const finish of requests.values()) finish(null);
  }

  server.on('error', end);
  server.on('exit', end);
  server.stdin.on('error', end);
  lines.on('line', row => {
    let message;
    try { message = JSON.parse(row); } catch { return; }
    requests.get(message.id)?.(message);
  });

  function send(method, params) {
    if (stopped) return Promise.reject(new Error('Codex App Server disconnected'));
    if (!methods.has(method)) return Promise.reject(new Error('RPC outside the read-only allowlist'));
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const deadline = setTimeout(() => finish(null), 12000);
      function finish(message) {
        clearTimeout(deadline);
        requests.delete(id);
        if (!message || message.error) reject(new Error(method + ' failed'));
        else resolve(message.result);
      }
      requests.set(id, finish);
      server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  function close() {
    if (closed) return;
    closed = true;
    lines.close();
    server.stdin.end();
    end();
    const deadline = setTimeout(() => { if (server.exitCode == null) server.kill(); }, 1200);
    deadline.unref();
  }

  try {
    await send('initialize', { clientInfo: { name: 'codex-agy-style', version: '0.1.3' } });
    server.stdin.write('{"jsonrpc":"2.0","method":"initialized"}\n');
    return { send, close, get open() { return !stopped; } };
  } catch (error) {
    close();
    throw error;
  }
}
