(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.__codexAgyStudio = factory();
})(globalThis, function () {
  function createStudio(usage, css, t, openThread) {
    const host = document.createElement('section');
    host.dataset.cdxAgyStudio = '';
    host.setAttribute('aria-label', t('工作台', 'Studio workspace'));
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = css;
    const view = document.createElement('template');
    view.innerHTML = [
      '<h2></h2>',
      '<div class="card"><header><div><strong></strong><div class="quota" hidden></div></div><div class="ranges" role="group"></div></header>',
      '<dl></dl><div class="heat" role="img"></div><p class="summary"></p>',
      '<div class="recent"><div class="recent-grid" role="group"></div><div class="status" role="status"></div></div></div>',
    ].join('');
    shadow.append(style, view.content);
    const find = selector => shadow.querySelector(selector);
    const heat = find('.heat');
    const stats = find('dl');
    const note = find('.summary');
    const quota = find('.quota');
    const recentSection = find('.recent');
    const recentGrid = find('.recent-grid');
    const status = find('.status');
    find('h2').textContent = t('工作台', 'Workspace');
    find('strong').textContent = t('活动概览', 'Activity');
    find('.ranges').setAttribute('aria-label', t('活动范围', 'Activity range'));
    recentGrid.setAttribute('aria-label', t('最近会话直达', 'Open recent chats'));
    const dateText = new Intl.DateTimeFormat(document.documentElement.lang || navigator.language, { month: 'numeric', day: 'numeric' });
    const unknown = t('暂无数据', 'Unavailable');
    let current;
    let windows = [];
    let sidebar;
    let renderedThreads;
    let range = 0;
    let rendered;
    let greeting;
    const ranges = [t('全部', 'All'), t('30 天', '30 days'), t('7 天', '7 days')];
    const buttons = ranges.map((label, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => { range = index; render(); });
      find('.ranges').append(button);
      return button;
    });

    function localDate(day) { return new Date(day + 'T00:00:00'); }
    function format(value) { return Number.isFinite(value) ? usage.formatCompactTokens(value) : unknown; }
    function totals(daily, start, end) {
      return Object.entries(daily).filter(([day]) => day <= end && (!start || day >= start));
    }

    function render() {
      const now = new Date();
      const today = usage.homeDayKey(now);
      const key = JSON.stringify([current, windows, range, today]);
      if (key === rendered) return;
      rendered = key;
      buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(index === range)));

      const min = new Date(now);
      if (range) min.setDate(min.getDate() - (range === 1 ? 29 : 6));
      const start = range ? usage.homeDayKey(min) : null;
      const recent = current?.recent;
      const quotaParts = [[300, '5h'], [10080, '7d']].flatMap(([minutes, label]) => {
        const value = windows.find(window => window.minutes === minutes)?.remaining;
        return Number.isFinite(value) ? [label + t(' 余量 ', ' remaining ') + usage.fmtPct(value, 0)] : [];
      });
      quota.hidden = !quotaParts.length;
      quota.textContent = quotaParts.join(' · ');
      const threads = recent?.threads ?? [];
      const threadKey = JSON.stringify(threads);
      if (threadKey !== renderedThreads) {
        renderedThreads = threadKey;
        status.textContent = '';
        recentGrid.replaceChildren(...threads.map(thread => {
          const button = document.createElement('button');
          const title = document.createElement('span');
          const details = document.createElement('small');
          button.type = 'button';
          button.dataset.threadId = thread.id;
          title.textContent = thread.title || t('未命名会话', 'Untitled chat');
          details.textContent = [thread.project, dateText.format(localDate(thread.day))].filter(Boolean).join(' · ');
          button.title = title.textContent + ' · ' + details.textContent;
          button.append(title, details);
          button.addEventListener('click', () => {
            const native = openThread(sidebar, thread);
            if (native) native.click();
            else status.textContent = t('侧栏尚未显示此会话，可用侧栏搜索打开。', 'Search the sidebar to open this chat.');
          });
          return button;
        }));
      }
      const local = totals(recent?.daily ?? {}, start, today);
      const account = current?.account;
      const accountDays = totals(account?.daily ?? {}, start, today);
      const accountAvailable = Boolean(account && (account.lifetime != null || Object.keys(account.daily).length));
      const knownLast = Object.keys(recent?.daily ?? {}).filter(day => day <= today).sort().at(-1);
      const active = recent ? local.length : null;
      const localCount = recent ? (range ? local.reduce((sum, [, n]) => sum + n, 0) : recent.count) : null;
      const displayedTokens = range && accountDays.length ? accountDays.reduce((sum, [, n]) => sum + n, 0)
        : range ? null : account?.lifetime ?? null;
      const peak = range && accountDays.length ? Math.max(...accountDays.map(([, n]) => n))
        : range ? null : account?.peakDaily ?? null;
      function recentWithin(days) {
        if (!recent) return null;
        const from = new Date(now);
        from.setDate(from.getDate() - days + 1);
        return totals(recent.daily, usage.homeDayKey(from), today).reduce((sum, [, n]) => sum + n, 0);
      }
      const rows = [
        [t('近期会话', 'Recent chats'), format(localCount)],
        accountAvailable ? [t('账号 Token', 'Account tokens'), format(displayedTokens)]
          : [t('近 7 天会话', 'Chats in 7 days'), format(recentWithin(7))],
        accountAvailable ? [t('单日 Token 峰值', 'Peak daily tokens'), format(peak)]
          : [t('近 30 天会话', 'Chats in 30 days'), format(recentWithin(30))],
        [t('近期活跃天数', 'Recent active days'), format(active)],
        [t('最近活跃', 'Last active'), knownLast ? dateText.format(localDate(knownLast)) : unknown],
        accountAvailable ? [t('账号连续活跃', 'Account streak'), format(account?.streak)]
          : [t('今日活跃会话', 'Chats active today'), format(recent ? recent.daily[today] ?? 0 : null)],
      ];
      stats.replaceChildren(...rows.map(([name, value]) => {
        const item = document.createElement('div');
        const title = document.createElement('dt');
        const number = document.createElement('dd');
        title.textContent = name;
        number.textContent = value;
        item.append(title, number);
        return item;
      }));

      const tokenHeat = accountDays.length > 0;
      const series = tokenHeat ? accountDays : local;
      const title = tokenHeat ? t('每天的账号 Token', 'Daily account tokens')
        : t('近期会话按最近活跃日统计', 'Recent chats by most recent activity date');
      heat.setAttribute('aria-label', title);
      heat.hidden = !recent && !tokenHeat;
      const grid = usage.homeHeatGrid(Object.fromEntries(series), now).cells;
      const cells = range ? grid.filter(cell => cell.date >= start) : grid;
      heat.style.setProperty('--weeks', String(Math.ceil(cells.length / 7)));
      heat.replaceChildren(...cells.map(cell => {
        const item = document.createElement('span');
        item.dataset.level = String(cell.level);
        item.title = cell.date + ' · ' + format(cell.tokens) + (tokenHeat ? ' Token' : t(' 个会话', ' chats'));
        return item;
      }));
      note.textContent = !current ? t('正在读取活动。', 'Loading activity.')
        : recent
          ? title + ' · ' + t('最多 ', 'Up to ') + recent.limit + t(' 个近期会话', ' recent chats')
          : t('当前未能读取近期会话。', 'Recent chats are unavailable.');
    }

    function clearGreeting() {
      if (!greeting) return;
      greeting.group.removeAttribute('data-cdx-agy-welcome');
      greeting.title.removeAttribute('data-cdx-agy-welcome-title');
      greeting.icon.removeAttribute('data-cdx-agy-welcome-icon');
      for (const prop of ['--agy-welcome-left', '--agy-welcome-top', '--agy-welcome-width']) {
        greeting.group.style.removeProperty(prop);
      }
      greeting = null;
    }

    function placeGreeting(next, left, top, width) {
      if (greeting?.group !== next?.group) {
        clearGreeting();
        greeting = next;
        if (!greeting) return;
        greeting.group.setAttribute('data-cdx-agy-welcome', '');
        greeting.title.setAttribute('data-cdx-agy-welcome-title', '');
        greeting.icon.setAttribute('data-cdx-agy-welcome-icon', '');
      }
      if (!greeting) return;
      for (const [prop, value] of [['--agy-welcome-left', left], ['--agy-welcome-top', top], ['--agy-welcome-width', width]]) {
        const pixels = Math.round(value) + 'px';
        if (greeting.group.style.getPropertyValue(prop) !== pixels) greeting.group.style.setProperty(prop, pixels);
      }
    }

    return {
      update(layout, config, data, quotaWindows) {
        const composer = layout.footer?.closest('[data-codex-composer-root]');
        const shell = document.querySelector('[data-app-shell-workspace]');
        if (config.homeLayout === 'host' || !layout.home || !composer || !shell) {
          clearGreeting();
          host.remove();
          return;
        }
        const editor = composer.getBoundingClientRect();
        const workspace = shell.getBoundingClientRect();
        const width = Math.min(editor.width, 480);
        const baseTop = Math.max(8, workspace.top + 18);
        const welcomeTop = Math.max(8, workspace.top + 50);
        const aligned = ['obsidian', 'claude'].includes(document.documentElement.dataset.agCsPalette);
        const welcomeWidth = aligned ? width : Math.min(editor.width, 250);
        const welcomeRight = workspace.right - 24;
        const hasRoom = welcomeRight - welcomeWidth >= editor.left + width + 24;
        const welcome = editor.width >= 200 ? layout.greeting : null;
        const right = hasRoom ? welcomeRight : Math.min(welcomeRight, editor.right);
        const start = aligned ? Math.max(8, workspace.top + 56) : baseTop;
        placeGreeting(welcome, aligned ? editor.left : right - welcomeWidth,
          aligned ? start : hasRoom ? welcomeTop : baseTop, welcomeWidth);
        const top = aligned ? start + (welcome ? 38 : 0) : welcome && !hasRoom ? baseTop + 56 : baseTop;
        const vertical = editor.top - top - 14;
        if (vertical < 196 || editor.width < 230) {
          host.remove();
          return;
        }
        host.style.left = editor.left + 'px';
        host.style.top = top + 'px';
        host.style.width = width + 'px';
        host.style.maxHeight = vertical + 'px';
        if (host.parentElement !== layout.home) layout.home.append(host);
        if (data !== undefined) current = data;
        windows = quotaWindows;
        sidebar = layout.sidebar;
        render();
        const noteBottom = note.getBoundingClientRect().bottom - top;
        const columns = Number(getComputedStyle(recentGrid).getPropertyValue('--studio-recent-columns')) || 2;
        const rows = Math.ceil(recentGrid.childElementCount / columns);
        recentSection.hidden = !rows || noteBottom + 22 + rows * 42 + status.offsetHeight > vertical;
      },
      dispose() { clearGreeting(); host.remove(); current = undefined; rendered = undefined; },
    };
  }
  return { createStudio };
});
