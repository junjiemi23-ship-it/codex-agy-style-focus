import usage from '../vendor/usage-core.js';
import { threadIdPattern } from './codex-data.mjs';

function count(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^\d+$/.test(value)) return null;
  const result = Number(value);
  return Number.isSafeInteger(result) && result >= 0 ? result : null;
}

export function recentActivity(result, limit) {
  const rows = Array.isArray(result?.data) ? result.data.slice(0, limit) : [];
  const daily = {};
  const recent = new Map();
  for (const row of rows) {
    const updatedAt = count(row?.updatedAt);
    if (updatedAt == null || updatedAt > 8_640_000_000_000) continue;
    const day = usage.homeDayKey(new Date(updatedAt * 1000));
    daily[day] = (daily[day] ?? 0) + 1;
    if (typeof row.id !== 'string' || !threadIdPattern.test(row.id)) continue;
    const title = [row.name, row.title, row.preview].find(value => typeof value === 'string' && value.trim());
    const project = typeof row.cwd === 'string' ? row.cwd.split(/[\\/]+/).filter(Boolean).at(-1) : null;
    const previous = recent.get(row.id);
    if (!previous || updatedAt > previous.updatedAt) {
      recent.set(row.id, { id: row.id, title: title?.trim().split(/\r?\n/, 1)[0].slice(0, 140) ?? '',
        project: project && !/^[A-Z]:$/i.test(project) ? project : '', day, updatedAt });
    }
  }
  const threads = [...recent.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 4)
    .map(({ id, title, project, day }) => ({ id, title, project, day }));
  return { count: rows.length, limit, truncated: Boolean(result?.nextCursor), daily, threads };
}

export function accountActivity(result) {
  const summary = result?.summary;
  const daily = {};
  for (const entry of Array.isArray(result?.dailyUsageBuckets) ? result.dailyUsageBuckets : []) {
    if (typeof entry?.startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.startDate)) continue;
    const tokens = count(entry.tokens);
    if (tokens != null) daily[entry.startDate] = tokens;
  }
  return {
    lifetime: count(summary?.lifetimeTokens), peakDaily: count(summary?.peakDailyTokens),
    streak: count(summary?.currentStreakDays), daily,
  };
}
