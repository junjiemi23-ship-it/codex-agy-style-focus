(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.__agCsFocusCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  const SPRINT_OPTIONS = ['off', '25', '45'];
  const METEOR_OPTIONS = ['auto', 'manual', 'off'];
  const PALETTE_OPTIONS = ['obsidian', 'warm', 'crystal', 'alabaster', 'auto', 'claude', 'host'];
  const DEFAULT_FLIGHT_MS = 5600;
  const CELEBRATION_FLIGHT_MS = 6800;
  const AUTO_IDLE_QUIET_MS = 45000;
  const AUTO_COOLDOWN_MIN_MS = 180000;
  const AUTO_COOLDOWN_SPAN_MS = 120000;
  const CRAB_SIGNBOARD_MODES = ['auto', 'care', 'off'];
  const MINUTE_MS = 60_000;
  const HOUR_MS = 60 * MINUTE_MS;

  function normalizeSprintMinutes(val) {
    const s = String(val ?? '25').trim();
    return SPRINT_OPTIONS.includes(s) ? s : '25';
  }

  function normalizePalette(value) {
    return PALETTE_OPTIONS.includes(value) ? value : 'obsidian';
  }

  function resolvePalette(value, prefersLight = false) {
    const palette = normalizePalette(value);
    if (palette === 'auto') return prefersLight ? 'alabaster' : 'obsidian';
    return palette;
  }

  function normalizeMeteorMode(val) {
    const s = String(val ?? 'auto').trim();
    return METEOR_OPTIONS.includes(s) ? s : 'auto';
  }

  function normalizeCrabSignboardMode(value) {
    return CRAB_SIGNBOARD_MODES.includes(value) ? value : 'auto';
  }

  function readCrabSignboardState(value) {
    const nonnegativeInteger = (number) => Number.isSafeInteger(number) && number >= 0 ? number : 0;
    return {
      sessions: nonnegativeInteger(value?.sessions),
      lastSessionCountedAt: nonnegativeInteger(value?.lastSessionCountedAt),
      starFed: value?.starFed === true,
      starDismissed: value?.starDismissed === true,
      starShownCount: nonnegativeInteger(value?.starShownCount),
      lastShownAt: nonnegativeInteger(value?.lastShownAt),
    };
  }

  function countCrabSignboardSession(state, now) {
    if (state.sessions && now - state.lastSessionCountedAt < 30 * MINUTE_MS) return state;
    return { ...state, sessions: state.sessions + 1, lastSessionCountedAt: now };
  }

  function chooseCrabSignboard({
    mode = 'auto',
    mascot = 'crab',
    focusMode = false,
    isFlightActive = false,
    hasError = false,
    hasDecisionCard = false,
    isRunning = false,
    isVisible = true,
    now,
    hour,
    lastTypingAt = 0,
    lastBubbleAt = 0,
    lastCareAt = 0,
    mountedAt,
    trigger,
    state,
    rand = Math.random,
  }) {
    const signboardMode = normalizeCrabSignboardMode(mode);
    if (signboardMode === 'off' || mascot !== 'crab' || focusMode || isFlightActive ||
        hasError || hasDecisionCard || !isVisible) return null;

    const tickled = trigger === 'tickle';
    if (!tickled && (isRunning || now - Math.max(lastTypingAt, mountedAt) < AUTO_IDLE_QUIET_MS)) return null;

    const { sessions, starFed, starDismissed, starShownCount, lastShownAt } = state;
    if (signboardMode === 'auto' && !starFed && !starDismissed) {
      if (starShownCount >= 2) return null;
      if (tickled) {
        if (sessions < 2 || (starShownCount > 0 && now - lastShownAt < 12 * HOUR_MS)) return null;
      } else {
        const lastSignAt = Math.max(lastBubbleAt, lastShownAt);
        if (sessions < 3 || (lastSignAt > 0 && now - lastSignAt < 24 * HOUR_MS)) return null;
      }
      return 'star';
    }

    if (tickled) {
      const pool = starFed ? ['fedPraise', 'almanac', 'praise'] : ['almanac', 'praise'];
      return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
    }
    if (signboardMode === 'auto' && !starFed) return null;
    if (lastCareAt > 0 && now - lastCareAt < HOUR_MS) return null;
    if (hour >= 23 || hour < 5) return 'night';
    return now - mountedAt >= 45 * MINUTE_MS ? 'water' : null;
  }

  function formatClock(ms) {
    const clamped = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
    const mins = Math.floor(clamped / 60);
    const secs = clamped % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function createSprintTimer(initialMinutes = 25) {
    let durationMin = Math.max(1, parseInt(initialMinutes, 10) || 25);
    let status = 'idle'; // 'idle' | 'running' | 'paused' | 'completed'
    let remainingMs = durationMin * 60 * 1000;
    let endAt = 0;
    let completedCount = 0;

    function syncRemaining(now) {
      if (status === 'running') {
        remainingMs = Math.max(0, endAt - now);
        if (remainingMs <= 0) {
          status = 'completed';
          endAt = 0;
          completedCount += 1;
          return true;
        }
      }
      return false;
    }

    return {
      setDurationMinutes(mins, now = Date.now()) {
        const parsed = parseInt(mins, 10);
        if (!Number.isFinite(parsed) || parsed <= 0) return this.getSnapshot(now);
        durationMin = parsed;
        if (status === 'idle' || status === 'completed') {
          status = 'idle';
          remainingMs = durationMin * 60 * 1000;
        }
        return this.getSnapshot(now);
      },
      start(mins = durationMin, now = Date.now()) {
        const parsed = parseInt(mins, 10);
        if (Number.isFinite(parsed) && parsed > 0) durationMin = parsed;
        remainingMs = durationMin * 60 * 1000;
        endAt = now + remainingMs;
        status = 'running';
        return this.getSnapshot(now);
      },
      pause(now = Date.now()) {
        syncRemaining(now);
        if (status === 'running') {
          status = 'paused';
          endAt = 0;
        }
        return this.getSnapshot(now);
      },
      resume(now = Date.now()) {
        if (status === 'paused' && remainingMs > 0) {
          endAt = now + remainingMs;
          status = 'running';
        }
        return this.getSnapshot(now);
      },
      toggle(defaultMins = durationMin, now = Date.now()) {
        syncRemaining(now);
        if (status === 'running') return this.pause(now);
        if (status === 'paused' && remainingMs > 0) return this.resume(now);
        return this.start(defaultMins, now);
      },
      reset(now = Date.now()) {
        status = 'idle';
        endAt = 0;
        remainingMs = durationMin * 60 * 1000;
        return this.getSnapshot(now);
      },
      tick(now = Date.now()) {
        const justCompleted = syncRemaining(now);
        return {
          ...this.getSnapshot(now),
          justCompleted,
        };
      },
      getSnapshot(now = Date.now()) {
        const curRem = status === 'running' ? Math.max(0, endAt - now) : remainingMs;
        const totalMs = durationMin * 60 * 1000;
        const progress = totalMs > 0 ? Math.max(0, Math.min(1, 1 - curRem / totalMs)) : 0;
        return {
          status,
          durationMin,
          remainingMs: curRem,
          formatted: formatClock(curRem),
          progress,
          completedCount,
        };
      },
    };
  }

  function smoothstep(edge0, edge1, x) {
    if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  // Compute smooth 3-phase starlight trajectory relative to Clawd's home anchor (top-right of composer).
  // Coordinates: dx <= 0 moves left across the composer top edge; dy <= 0 lifts upward into the sky.
  function sampleMeteorTrajectory(progress, opts = {}) {
    const p = Math.max(0, Math.min(1, Number(progress) || 0));
    const spanX = Math.max(140, Math.min(560, Number(opts.spanX) || 300));
    const liftY = Math.max(36, Math.min(140, Number(opts.liftY) || 64));

    const entryEnd = 0.18;
    const cruiseEnd = 0.84;

    let meteorDx = 0;
    let meteorDy = 0;
    let crabDx = 0;
    let crabDy = 0;
    let riding = false;
    let meteorOpacity = 1;
    let phase = 'entry';

    const pointAt = (t) => {
      if (t <= entryEnd) {
        const u = smoothstep(0, entryEnd, t);
        return {
          mx: -spanX * 0.68 * (1 - u),
          my: -liftY * 0.95 * (1 - u),
          cx: 0,
          cy: 0,
        };
      }
      if (t <= cruiseEnd) {
        const u = (t - entryEnd) / (cruiseEnd - entryEnd);
        // Closed loop starting at (0,0), sweeping left across composer, cresting, and returning to (0,0).
        const theta = u * Math.PI * 2;
        const mx = -spanX * 0.5 * (1 - Math.cos(theta));
        const arch = Math.sin(u * Math.PI);
        const wave = Math.sin(u * Math.PI * 3) * 0.16;
        const my = -liftY * (arch * 0.88 + wave * arch);
        return {
          mx,
          my,
          cx: mx,
          cy: my - 8,
        };
      }
      const u = smoothstep(cruiseEnd, 1, t);
      return {
        mx: spanX * 0.28 * u,
        my: -liftY * 0.55 * u,
        cx: 0,
        cy: -8 * (1 - u),
      };
    };

    const cur = pointAt(p);
    const ahead = pointAt(Math.min(1, p + 0.015));
    meteorDx = cur.mx;
    meteorDy = cur.my;
    crabDx = cur.cx;
    crabDy = cur.cy;

    if (p <= entryEnd) {
      phase = 'entry';
      meteorOpacity = smoothstep(0, 0.07, p);
    } else if (p <= cruiseEnd) {
      phase = 'cruise';
      riding = true;
      meteorOpacity = 1;
    } else {
      phase = 'landing';
      riding = false;
      meteorOpacity = 1 - smoothstep(cruiseEnd, 1, p);
    }

    const vx = ahead.mx - cur.mx;
    const vy = ahead.my - cur.my;
    const angleDeg = Math.hypot(vx, vy) > 0.01 ? (Math.atan2(vy, vx) * 180) / Math.PI : -12;

    return {
      phase,
      riding,
      progress: p,
      meteorDx: Number(meteorDx.toFixed(2)),
      meteorDy: Number(meteorDy.toFixed(2)),
      crabDx: Number(crabDx.toFixed(2)),
      crabDy: Number(crabDy.toFixed(2)),
      angleDeg: Number(angleDeg.toFixed(1)),
      meteorOpacity: Number(meteorOpacity.toFixed(3)),
    };
  }

  function createMeteorFlight({ now = Date.now(), kind = 'cruise', spanX = 300, liftY = 64 } = {}) {
    const normalizedKind = kind === 'celebration' ? 'celebration' : 'cruise';
    const durationMs = normalizedKind === 'celebration' ? CELEBRATION_FLIGHT_MS : DEFAULT_FLIGHT_MS;
    return {
      kind: normalizedKind,
      startedAt: now,
      durationMs,
      spanX,
      liftY,
      wished: false,
      wishAt: 0,
    };
  }

  function triggerMeteorWish(flight, now = Date.now()) {
    if (!flight || flight.wished) return false;
    flight.wished = true;
    flight.wishAt = now;
    return true;
  }

  function computeNextMeteorCooldownMs(randomFn = Math.random) {
    const r = Math.max(0, Math.min(1, Number(randomFn()) || 0));
    return Math.round(AUTO_COOLDOWN_MIN_MS + r * AUTO_COOLDOWN_SPAN_MS);
  }

  function shouldAutoLaunchMeteor({
    meteorMode = 'auto',
    focusMode = false,
    mascot = 'crab',
    isFlightActive = false,
    hasError = false,
    now = Date.now(),
    lastTypingAt = 0,
    nextAutoAt = 0,
  } = {}) {
    if (normalizeMeteorMode(meteorMode) !== 'auto') return false;
    if (focusMode || mascot !== 'crab' || isFlightActive || hasError) return false;
    if (nextAutoAt <= 0 || now < nextAutoAt) return false;
    if (lastTypingAt > 0 && now - lastTypingAt < AUTO_IDLE_QUIET_MS) return false;
    return true;
  }

  function matchFocusHotkey(ev) {
    if (!ev || !ev.altKey || !ev.shiftKey || ev.ctrlKey || ev.metaKey) return null;
    const code = String(ev.code || '');
    const key = String(ev.key || '').toUpperCase();
    if (code === 'KeyF' || key === 'F') return 'toggle-focus';
    if (code === 'KeyP' || key === 'P') return 'toggle-sprint';
    if (code === 'KeyM' || key === 'M') return 'launch-meteor';
    if (code === 'KeyT' || key === 'T') return 'toggle-hud';
    return null;
  }

  function isEditableTarget(target) {
    if (target?.isContentEditable) return true;
    const editable = target?.closest?.('input, textarea, select, [contenteditable]');
    if (editable?.matches('input, textarea, select')) return true;
    const value = editable?.getAttribute('contenteditable')?.toLowerCase();
    return value === '' || value === 'true' || value === 'plaintext-only';
  }

  function matchHistoryHotkey(ev, focusedElement) {
    if (!ev?.altKey || ev.shiftKey || ev.ctrlKey || ev.metaKey || ev.isComposing || ev.defaultPrevented) return 0;
    const direction = ev.key === 'ArrowUp' ? -1 : ev.key === 'ArrowDown' ? 1 : 0;
    if (!direction) return 0;
    const target = ev.composedPath?.()[0] || ev.target;
    return isEditableTarget(target) || isEditableTarget(focusedElement) ? 0 : direction;
  }

  function findHistoryMessageIndex(offsets, direction, previousIndex, reference = 0) {
    if (previousIndex >= 0) {
      const next = previousIndex + direction;
      return next >= 0 && next < offsets.length ? next : -1;
    }
    return direction < 0
      ? offsets.findLastIndex((offset) => offset < reference - 1)
      : offsets.findIndex((offset) => offset > reference + 1);
  }

  function findCurrentHistoryIndex(count, offsetAt, atBottom) {
    if (!count || atBottom) return count - 1;
    let low = 0;
    let high = count;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (offsetAt(middle) <= 1) low = middle + 1;
      else high = middle;
    }
    return Math.max(0, low - 1);
  }

  function describeHistoryPrompt(text) {
    const prompt = text.replace(/\s+/g, ' ').trim();
    let summary = '';
    let length = 0;
    for (const character of prompt) {
      if (length === 28) return { prompt, summary: `${summary}…` };
      summary += character;
      length++;
    }
    return { prompt, summary };
  }

  function filterHistoryEntries(entries, query) {
    const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!words.length) return entries;
    return entries.filter(({ prompt }) => {
      const text = prompt.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }

  function countCodeLines(text) {
    const lines = text.split(/\r\n?|\n/);
    return lines.length - (lines[lines.length - 1] === '' ? 1 : 0);
  }

  const FILE_NAME = /^(?:Dockerfile|Containerfile|Makefile|Gemfile|Rakefile|Brewfile|Procfile|(?:README|LICENSE|CHANGELOG)(?:\.[\w-]+)?|\.(?:env(?:\.[\w.-]+)?|gitignore|gitattributes|editorconfig|npmrc|prettierrc|dockerignore)|[\p{L}\p{N}_.@+-]+\.(?:[cm]?[jt]sx?|vue|svelte|css|scss|less|html?|xml|jsonc?|ya?ml|toml|ini|cfg|conf|log|lock|csv|txt|mdx?|rst|py|rb|php|swift|kt|java|cs|fs|go|rs|[ch]|hpp|cpp|cc|sh|zsh|bash|ps1|bat|cmd|sql|graphql|proto|lua|r|tex|pdf|png|jpe?g|gif|webp|svg|ico|zip|wasm|ipynb))$/iu;

  function normalizeContextFilePath(value, explicit = false) {
    if (typeof value !== 'string') return '';
    let path = value.trim();
    if (!path || /[\u0000-\u001f\u007f]/.test(path)) return '';
    if (/^file:\/\//i.test(path)) {
      try {
        const url = new URL(path);
        path = decodeURIComponent(url.pathname);
        if (!path || path === '/' || /[\u0000-\u001f\u007f]/.test(path)) return '';
        if (url.hostname) return ['\\', url.hostname, ...path.slice(1).split('/')].join('\\');
        if (/^\/[a-z]:\//i.test(path)) return path.slice(1).replaceAll('/', '\\');
        return path;
      } catch {
        return '';
      }
    }
    const windowsDrive = /^[a-z]:[\\/]/i.test(path);
    if (/^[\w+.-]+:/.test(path) && !windowsDrive) return '';
    if (explicit) return /[<>"|?*]/.test(path) ? '' : path;
    path = path.replace(/:\d+(?::\d+)?$/, '');
    if (!path || /[<>"|?*;&=\x60]/.test(path) || /^[\\/]+$/.test(path) || /^\/\//.test(path)) return '';
    if (windowsDrive || /^\\\\[^\\]+\\[^\\]+/.test(path) || /^(?:\.{1,2}|~)[\\/][^\s]/.test(path)) return path;
    if (/^\/(?:[^/\s]+\/)+[^/\s]+$/.test(path)) return path;
    const parts = path.split(/[\\/]/);
    const base = parts.at(-1);
    if (FILE_NAME.test(base)) return path;
    if (parts.length > 1 && base && /[\p{L}_]/u.test(base) && /\.[\w-]+$/.test(base)) return path;
    return '';
  }

  function findContextFilePath(text, offset) {
    const tokens = /"([^"\r\n]+)"|'([^'\r\n]+)'|\x60([^\x60\r\n]+)\x60|[^\s"'\x60[\]{}()<>,;]+/g;
    for (const match of text.matchAll(tokens)) {
      if (match.index > offset) break;
      if (offset < match.index + match[0].length) {
        const token = match[1] ?? match[2] ?? match[3] ?? match[0].replace(/[.!]+$/, '');
        return normalizeContextFilePath(token);
      }
    }
    return '';
  }

  function quoteContextSelection(text) {
    return text.split(/\r\n?|\n/).map((line) => line ? '> ' + line : '>').join('\n') + '\n\n';
  }

  const FOLLOW_UP_LIST_OR_HEADING = /^(?:[-+*]\s+|\d{1,3}[.)]\s+|\d{1,3}、\s*|#{1,6}\s+)/u;
  const FOLLOW_UP_DECORATION = /^(?:(?:\p{Extended_Pictographic}|\ufe0f|\u200d|\*\*|__)\s*)+/u;
  const FOLLOW_UP_TIMING = /^(?:(?:用時|用时)?\s*\d+\s*(?:秒[钟鐘]?|分[钟鐘]?|小[时時])\s*(?:之?內|之?内)?\s*(?:(?:能|可(?:以)?)(?:做|完成|[执執]行)的)?|(?:in\s+)?\d+\s*(?:seconds?|minutes?|hours?|mins?)\b)\s*[-–—]?\s*/iu;
  const FOLLOW_UP_LABEL = /^(?:(下一步(?:建[议議])?|下一[条條]建[议議]|建[议議]追[问問]|Suggested (?:next message|follow[- ]up)))\s*(?:\*\*|__)?\s*[:：]\s*(.*)$/iu;
  const FOLLOW_UP_DEDICATED_LABEL = /^(?:下一步建[议議]|下一[条條]建[议議]|建[议議]追[问問]|Suggested (?:next message|follow[- ]up))$/iu;
  const FOLLOW_UP_SYSTEM_PROSE = /^(?:系[统統]|程序|客[户戶]端|服[务務]器?|自[动動]|这(?:会|将|里|是)|這(?:會|將|裡|是)|它(?:会|将)|如果(?:你|您|需要)|你(?:可以|只需|需要)|您(?:可以|只需)|the\s+system\b|this\s+(?:will|is)\b|it\s+will\b|if\s+you\b|you\s+(?:can|may|only\s+need)\b)/iu;
  const FOLLOW_UP_REPLY = /(?:直接(?:回[复覆]|[发發]送|[输輸]入)|\b(?:reply(?:\s+with)?|send|type)(?:\s+directly)?\b)\s*[:：]?\s*/iu;
  const FOLLOW_UP_QUOTED = /^(?:`([^`]+)`|「([^」]+)」|『([^』]+)』|“([^”]+)”|"([^"]+)")/u;
  const ZH_DRAFT_START = /^(?:(?:好的?|行|嗯|没毛病|妥)(?=$|[，。！、,.!\s])|可以|没[问問][题題]|沒有[问問][题題]|[确確][认認]|同意|那就|不用|不必|先不|就按|按这|照这|我(?:想|要|希望|需要|同意|打算|[选選]|[愿願]意|[确確][认認]|已[经經])|[请請]|[帮幫]我|[给給]我|[马馬]上|[继繼][续續]|[开開]始|先|按|照|把|用|直接|[执執]行|[补補]充|[说說]明|[检檢]查|核[对對]|[验驗][证證]|[运運]行|[试試][试試]|生成|整理|[对對]比|[现現]在|展[开開]|解[释釋]|列出)/u;
  const EN_DRAFT_START = /^(?:yes|yep|sounds\s+good|looks\s+good|lgtm|ok(?:ay)?|sure|please|let['’]s|i\s+(?:want|would|agree|choose|prefer|confirm|have)|i['’](?:d|ll|ve)|go ahead|proceed|continue|start|run|use|apply|show|give me|tell me|(?:would|could|can) you)\b/iu;
  const RECOMMENDED_MARKER = /(?:（\s*(推荐|推薦|recommended)\s*）|\(\s*(推荐|推薦|recommended)\s*\))\s*(?:\*\*|__)?\s*(?:([:：—–]).*)?$/iu;
  const OPTION_HEADING = /^(?:(?:推[荐薦])?方案|[选選][项項]|option)\s*(?:[A-D\d一二三四甲乙丙丁]+(?=[\s:：—–]|$)|[:：])/iu;
  const RECOMMENDATION_PROSE = /^(?:我(?:建[议議]|推[荐薦]|[认認][为為])|(?:建[议議]|推[荐薦])(?:你|您)|(?:i|we)\s+(?:recommend|suggest|think)\b)/iu;
  const OPEN_QUESTION = /[什甚][么麼]|哪|怎[么麼]|如何|何[时時]|[谁誰]|[还還]是|或|\b(?:which|what|why|how|where|when|who|whom|whose|either|or)\b|\s[/／]\s|\b[a-z\d]\s*[/／]\s*[a-z\d]\b/iu;
  const ZH_ACTION_QUESTION = /^(?:要(?:不要|唔要)(?:我|[现現]在|而家|[顺順]便|一起|直接|接着|[马馬]上).+|要(?:[顺順]便|一起|直接|[现現]在|[马馬]上).+[吗嗎]|是否(?:[继繼][续續]|[开開]始|[执執]行|提交|推送|安装|[发發]布|同步).*|需要(?:我(?:[帮幫]你)?|[顺順]便|一起|直接|[现現]在|[马馬]上).+|[确確][认認][后後]我.+|(?:我)?可以(?:[现現]在)?(?:[开開]始|[继繼][续續]|[执執]行|提交|推送|[发發]布).*[吗嗎]|[现現]在(?:就)?(?:[开開]始|[执執]行|提交|推送|安装|[运運]行|[发發]布|打包|同步).+[吗嗎]|(?:你看|你[觉覺]得)?(?:这[样樣]|按这[个個]|这么)(?:改|做|[处處]理|安排|[执執]行)?(?:行|可以|合适|没[问問][题題]|ok)[吗嗎])$/iu;
  const EN_ACTION_QUESTION = /^(?:shall\s+i\s+\S.*|would\s+you\s+like\s+me\s+to\s+\S.*|(?:do\s+you\s+)?want\s+me\s+to\s+\S.*|would\s+you\s+like\s+to\s+(?:proceed|continue|start|begin|apply|commit|push|deploy|run|install|ship|release)\b.*|ready\s+(?:for\s+me\s+)?to\s+(?:proceed|continue|start|begin|apply|commit|push|deploy|run|ship|release)\b.*|(?:should|can|may)\s+i\s+(?:proceed|continue|start|begin|go\s+ahead|run|apply|execute|make|commit|push|deploy)\b.*)$/iu;

  function stripFollowUpEmphasis(text) {
    return text.replace(/^(?:\*\*|__)|(?:\*\*|__)$/g, '').trim();
  }

  function validFollowUpText(text, quoted) {
    if (text.length > 240 || !/[\p{L}\p{N}]/u.test(text)) return false;
    return !text.startsWith('/') || (quoted && /^\/[\p{L}\p{N}][\p{L}\p{N}_-]*(?:[ \t]+\S.*)?$/u.test(text));
  }

  function extractFollowUpSuggestion(blocks, lang) {
    const lines = blocks
      .filter((block) => typeof block === 'string' && block.trim())
      .slice(-3)
      .flatMap((block) => block.split(/\r\n?|\n/))
      .map((line) => line.trim())
      .filter(Boolean);
    const traditional = /^(?:zh-(?:tw|hk|mo|hant)|yue)(?:-|$)/i.test(lang);

    // Prefer explicit suggested copy, even if a later block contains a weaker signal.
    for (let i = lines.length - 1; i >= 0; i--) {
      const rawLine = lines[i];
      if (/^>/.test(rawLine)) continue;
      const line = rawLine.replace(FOLLOW_UP_LIST_OR_HEADING, '');
      const labelMatch = line.replace(FOLLOW_UP_DECORATION, '').replace(FOLLOW_UP_TIMING, '').match(FOLLOW_UP_LABEL);
      if (!labelMatch) continue;
      const [, labelName, body] = labelMatch;
      if (!body) continue;
      const dedicated = FOLLOW_UP_DEDICATED_LABEL.test(labelName.trim());
      const draft = stripFollowUpEmphasis(body);
      const reply = draft.match(FOLLOW_UP_REPLY);
      const directReply = reply ? stripFollowUpEmphasis(draft.slice(reply.index + reply[0].length)) : '';
      const directQuote = directReply.match(FOLLOW_UP_QUOTED);
      if (!directQuote && (reply?.index === 0 || /^[`「『“"]/.test(directReply))) continue;
      const wholeQuote = draft.match(FOLLOW_UP_QUOTED);
      const quoted = directQuote || (wholeQuote?.[0] === draft ? wholeQuote : null);
      const copy = quoted ? quoted.slice(1).find(Boolean).trim() : draft;
      const allowedProse = dedicated && !FOLLOW_UP_SYSTEM_PROSE.test(copy);
      if (validFollowUpText(copy, Boolean(quoted)) && (quoted || allowedProse || ZH_DRAFT_START.test(copy) || EN_DRAFT_START.test(copy))) return copy;
    }

    for (let i = lines.length - 1; i >= 0; i--) {
      const raw = lines[i];
      const line = raw.replace(FOLLOW_UP_LIST_OR_HEADING, '');
      const marker = line.match(RECOMMENDED_MARKER);
      if (!marker) continue;
      const heading = line.slice(0, marker.index).trim();
      const title = stripFollowUpEmphasis(heading);
      const namedOption = OPTION_HEADING.test(title);
      if (!/[\p{L}\p{N}]/u.test(title) || /[。！!？?]|\.\s/u.test(title) || RECOMMENDATION_PROSE.test(title)) continue;
      if (!marker[3] && !namedOption && !FOLLOW_UP_LIST_OR_HEADING.test(raw) && !/^(?:\*\*|__)/.test(heading)) continue;
      if (/[:：]/.test(title) && !namedOption) continue;
      const english = (marker[1] || marker[2]).toLowerCase() === 'recommended' && !/\p{Script=Han}/u.test(title);
      const prefix = english ? "I'll go with the recommended option: " : traditional ? '按推薦方案執行：' : '按推荐方案执行：';
      const response = Array.from(prefix + title);
      return response.length > 80 ? response.slice(0, 79).join('').trimEnd() + '…' : response.join('');
    }

    const last = stripFollowUpEmphasis(lines.at(-1)?.replace(FOLLOW_UP_LIST_OR_HEADING, '') || '');
    if (!/[?？]$/.test(last)) return '';
    const question = last.slice(0, -1).split(/[。！？!?]|\.\s+/u).at(-1).trim();
    if (OPEN_QUESTION.test(question)) return '';
    const tailClause = question.split(/[，,；;：:]\s*/u).at(-1).trim();
    if (EN_ACTION_QUESTION.test(question) || (tailClause !== question && EN_ACTION_QUESTION.test(tailClause))) {
      return 'Yes, please go ahead';
    }
    if (ZH_ACTION_QUESTION.test(question) || (tailClause !== question && ZH_ACTION_QUESTION.test(tailClause))) {
      return traditional ? '好，請按此繼續執行' : '好，请按此继续执行';
    }
    return '';
  }

  const SENSITIVE_HISTORY_RE = /(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,}|(?:auth_token|ct0|api[_-]?key|password|passwd|secret|bearer)\s*[:=]\s*\S{6,})/i;
  const FULLWIDTH_PUNCT_MAP = {
    '，': ',', '。': '.', '！': '!', '？': '?', '：': ':', '；': ';',
    '（': '(', '）': ')', '【': '[', '】': ']', '　': ' ',
  };

  function foldHistoryChar(ch) {
    const mapped = FULLWIDTH_PUNCT_MAP[ch] ?? ch;
    return mapped.normalize('NFKC').toLowerCase();
  }

  function sanitizeHistoryPromptEntry(raw) {
    if (typeof raw !== 'string') return '';
    if (/[\r\n]/.test(raw)) return '';
    const cleaned = raw.replace(/\u200b/g, '').trim();
    if (cleaned.length < 2 || cleaned.length > 160) return '';
    if (SENSITIVE_HISTORY_RE.test(cleaned)) return '';
    return cleaned;
  }

  function matchPrefixCutIndex(candidate, draft) {
    const dChars = Array.from(draft);
    const cChars = Array.from(candidate);
    if (!dChars.length || cChars.length <= dChars.length) return -1;
    let cIdx = 0;
    for (let dIdx = 0; dIdx < dChars.length; dIdx++) {
      if (cIdx >= cChars.length) return -1;
      const dc = foldHistoryChar(dChars[dIdx]);
      const cc = foldHistoryChar(cChars[cIdx]);
      if (dc !== cc) return -1;
      cIdx++;
    }
    let codeUnitOffset = 0;
    for (let i = 0; i < cIdx; i++) codeUnitOffset += cChars[i].length;
    return codeUnitOffset;
  }

  // zsh-autosuggestions style local history prefix matcher (candidates ordered oldest -> newest).
  function matchHistoryPrefixGhost(draft, candidates) {
    if (typeof draft !== 'string' || /[\r\n]/.test(draft)) return null;
    const raw = draft.replace(/\u200b/g, '');
    const trimmedStart = raw.replace(/^\s+/, '');
    if (!trimmedStart || trimmedStart.length > 120 || !/\S/.test(trimmedStart)) return null;
    if (!Array.isArray(candidates) || !candidates.length) return null;

    const bucket = new Map();
    let order = 0;
    for (const item of candidates) {
      const clean = sanitizeHistoryPromptEntry(typeof item === 'string' ? item : item?.prompt);
      if (!clean) continue;
      order++;
      const key = clean.normalize('NFKC').toLowerCase();
      const prev = bucket.get(key);
      if (prev) {
        prev.text = clean;
        prev.lastOrder = order;
        prev.count += 1;
      } else {
        bucket.set(key, { text: clean, lastOrder: order, count: 1 });
      }
    }
    if (!bucket.size) return null;

    let best = null;
    const maxOrder = Math.max(1, order);
    for (const entry of bucket.values()) {
      const cut = matchPrefixCutIndex(entry.text, trimmedStart);
      if (cut < 0 || cut >= entry.text.length) continue;
      const suffix = entry.text.slice(cut);
      if (!suffix || !/\S/.test(suffix)) continue;
      const recency = entry.lastOrder / maxOrder;
      const freqBonus = Math.min(3, entry.count - 1) * 0.18;
      const exactCaseBonus = entry.text.startsWith(trimmedStart) ? 0.08 : 0;
      const score = recency + freqBonus + exactCaseBonus;
      if (!best || score > best.score || (score === best.score && entry.lastOrder > best.lastOrder)) {
        best = { fullText: entry.text, suffix, score, lastOrder: entry.lastOrder };
      }
    }
    return best ? { fullText: best.fullText, suffix: best.suffix } : null;
  }

  function splitNextGhostWord(suffix) {
    if (typeof suffix !== 'string' || !suffix) return '';
    const m = suffix.match(/^\s*(?:[\p{Script=Han}]{1,3}[，。！？、：；]?|[^\s\p{Script=Han}]+)\s*/u);
    return m ? m[0] : suffix;
  }

  function getCollapsedScrollTop(scrollTop, viewportOffset, expandedHeight, collapsedHeight) {
    const aboveViewport = Math.max(0, viewportOffset);
    const removed = Math.min(aboveViewport, expandedHeight) - Math.min(aboveViewport, collapsedHeight);
    return Math.max(0, scrollTop - Math.max(0, removed));
  }

  return {
    SPRINT_OPTIONS,
    METEOR_OPTIONS,
    PALETTE_OPTIONS,
    normalizePalette,
    resolvePalette,
    DEFAULT_FLIGHT_MS,
    CELEBRATION_FLIGHT_MS,
    AUTO_IDLE_QUIET_MS,
    AUTO_COOLDOWN_MIN_MS,
    AUTO_COOLDOWN_SPAN_MS,
    normalizeSprintMinutes,
    normalizeMeteorMode,
    normalizeCrabSignboardMode,
    readCrabSignboardState,
    countCrabSignboardSession,
    chooseCrabSignboard,
    formatClock,
    createSprintTimer,
    sampleMeteorTrajectory,
    createMeteorFlight,
    triggerMeteorWish,
    computeNextMeteorCooldownMs,
    shouldAutoLaunchMeteor,
    matchFocusHotkey,
    matchHistoryHotkey,
    findHistoryMessageIndex,
    findCurrentHistoryIndex,
    describeHistoryPrompt,
    filterHistoryEntries,
    countCodeLines,
    getCollapsedScrollTop,
    normalizeContextFilePath,
    findContextFilePath,
    quoteContextSelection,
    extractFollowUpSuggestion,
    sanitizeHistoryPromptEntry,
    matchHistoryPrefixGhost,
    splitNextGhostWord,
  };
});
