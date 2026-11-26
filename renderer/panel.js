(function mount() {
  if (window.__codexAgyPhase1) return;
  const focus = window.__agCsFocusCore;
  const usage = window.__agCsUsageCore;
  const adapter = window.__codexAgyAdapter;
  const bootstrap = window.__codexAgyBootstrap;
  if (!focus || !usage || !adapter || !bootstrap) return;
  delete window.__codexAgyBootstrap;

  const html = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: light)');
  const isChinese = () => /^zh\b/i.test(html.lang || navigator.language);
  const zh = isChinese();
  const t = (cn, en) => zh ? cn : en;
  const studio = window.__codexAgyStudio.createStudio(usage, bootstrap.studioCss, t, adapter.findThreadButton);
  const ecosystem = window.__codexAgyEcosystem.createEcosystem(adapter, focus, bootstrap.ecosystemCss, t);
  const menus = zh ? adapter.localizeMenus(document) : null;
  const unknown = t('暂无数据', 'Unavailable');
  const tabNames = [t('上下文', 'Context'), t('最近用量', 'Latest'), t('会话累计', 'Total'), t('账号配额', 'Quota')];
  const paletteNames = [t('黑曜石', 'Obsidian'), t('暖色', 'Warm'), t('水晶', 'Crystal'), t('暖白', 'Alabaster'), t('跟随系统', 'System'), 'Claude', t('原生', 'Native')];
  const settings = [
    [t('外观', 'Appearance'), [
      ['palette', t('配色', 'Palette'), focus.PALETTE_OPTIONS.map((name, i) => [name, paletteNames[i]])],
      ['homeLayout', t('首页布局', 'Home layout'), [['studio', t('工作台', 'Studio')], ['host', t('原生', 'Native')]]],
      ['sidebarCompact', t('紧凑侧栏', 'Compact sidebar')],
      ['composerRestyle', t('输入框样式', 'Composer style')],
    ]],
    [t('会话', 'Conversation'), [
      ['focusMode', t('专注模式', 'Focus mode')],
      ['toolFocusCollapse', t('折叠长工具活动', 'Collapse long tool activity')],
      ['artifactDrawer', t('成果预览', 'Artifact preview')],
      ['historyNavigation', t('提问跳转', 'Jump to prompts')],
      ['costGuard', t('大草稿 Token 提醒', 'Large draft token reminder')],
    ]],
    [t('桌面伙伴', 'Mascot'), [
      ['mascot', t('桌面伙伴', 'Mascot'), [['crab', t('小螃蟹 Clawd', 'Clawd')], ['bongo-cat', t('敲键猫', 'Bongo Cat')], ['off', t('关闭', 'Off')]]],
      ['crabSignboard', t('小螃蟹举牌', 'Crab messages'), [['care', t('关怀夸夸', 'Care')], ['auto', t('自动', 'Auto')], ['off', t('关闭', 'Off')]]],
    ]],
    [t('键盘', 'Keyboard'), [
      ['shortcuts', t('增强快捷键', 'Enhancement shortcuts')],
      ['artifactShortcut', t('成果预览', 'Artifact') + ' · Alt+Shift+A'],
      ['historyShortcut', t('提问跳转', 'Jump to prompts') + ' · Alt+↑/↓'],
    ]],
  ];
  const sceneStyle = document.createElement('style');
  sceneStyle.dataset.cdxAgyLayoutStyle = '';
  sceneStyle.textContent = bootstrap.layoutCss;
  document.head.append(sceneStyle);
  const host = document.createElement('div');
  host.dataset.cdxAgyUi = '';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = bootstrap.panelCss;
  shadow.append(style);
  const view = document.createElement('template');
  view.innerHTML = [
    '<button class="trigger" type="button" aria-expanded="false" aria-haspopup="dialog" aria-controls="panel" aria-keyshortcuts="Alt+Shift+T">',
    '  <svg viewBox="0 0 32 32" aria-hidden="true"><circle class="track" cx="16" cy="16" r="13"/>',
    '    <circle class="track" cx="16" cy="16" r="8.5"/><g transform="rotate(-90 16 16)">',
    '    <circle class="context" cx="16" cy="16" r="13" pathLength="100"/><circle class="quota" cx="16" cy="16" r="8.5" pathLength="100"/>',
    '  </g></svg><span class="reading" aria-hidden="true"></span></button>',
    '<section id="panel" class="panel" role="dialog" aria-labelledby="title" popover="manual" hidden>',
    '  <header><strong id="title"></strong><button class="close" type="button">×</button></header>',
    '  <div role="tablist"></div><div id="telemetry" role="tabpanel"><dl></dl><p class="notice" hidden></p></div>',
    '  <div class="settings"></div></section>',
  ].join('\n');
  shadow.append(view.content);
  const find = selector => shadow.querySelector(selector);
  const trigger = find('.trigger');
  const panel = find('#panel');
  const tabs = find('[role=tablist]');
  const telemetry = find('#telemetry');
  const notice = find('.notice');
  const list = find('dl');
  let config = bootstrap.config;
  let payload = bootstrap.payload ?? {};
  let selected = 0;
  let frame = 0;
  let frameTranscriptDirty = false;
  let mutationRefresh = 0;
  let mutationTranscriptDirty = false;
  let sidebarShell;
  let sidebarWrappers = [];
  let composerCard;
  let mountedLayout;
  let lastLayoutRefresh = 0;
  const sidebarResize = new ResizeObserver(updateShellWidth);

  function updateShellWidth() {
    html.toggleAttribute('data-cdx-agy-shell-aligned', Boolean(sidebarShell && html.hasAttribute('data-cdx-agy-tone')));
    if (!sidebarShell || !html.hasAttribute('data-cdx-agy-tone')) {
      html.style.removeProperty('--cdx-agy-sidebar-used');
      return;
    }
    const width = sidebarShell.getBoundingClientRect().width + 'px';
    if (html.style.getPropertyValue('--cdx-agy-sidebar-used') !== width) {
      html.style.setProperty('--cdx-agy-sidebar-used', width);
    }
  }

  function markNativeSurfaces(layout) {
    const card = layout.footer?.closest(composerSurface)?.querySelector('[data-composer-input-layout]')
      ?.closest('[data-composer-surface-variant]');
    if (composerCard !== card) {
      composerCard?.removeAttribute('data-cdx-agy-composer-card');
      composerCard = card;
      composerCard?.setAttribute('data-cdx-agy-composer-card', '');
    }
    if (layout.sidebar === mountedLayout?.sidebar && layout.sidebarShell === mountedLayout?.sidebarShell) return;
    for (const wrapper of sidebarWrappers) wrapper.removeAttribute('data-cdx-agy-sidebar-wrapper');
    sidebarWrappers = [];
    const { sidebar, sidebarShell: shell } = layout;
    if (!sidebar || !shell?.contains(sidebar)) return;
    let outer = sidebar;
    let inner;
    while (outer.parentElement !== shell) {
      inner = outer;
      outer = outer.parentElement;
    }
    sidebarWrappers = [outer, inner].filter(node => node?.tagName === 'DIV' && node !== sidebar);
    for (const wrapper of sidebarWrappers) wrapper.setAttribute('data-cdx-agy-sidebar-wrapper', '');
  }

  function label(selector, cn, en) { find(selector).textContent = t(cn, en); }
  label('#title', '用量与外观', 'Usage and appearance');
  find('.close').setAttribute('aria-label', t('关闭', 'Close'));
  tabs.setAttribute('aria-label', t('用量详情', 'Usage details'));

  const tabButtons = tabNames.map((name, index) => {
    const button = document.createElement('button');
    button.id = 'tab-' + index;
    button.type = 'button';
    button.textContent = name;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', 'telemetry');
    button.addEventListener('click', () => selectTab(index));
    tabs.append(button);
    return button;
  });
  const fields = new Map();
  for (const [heading, entries] of settings) {
    const group = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = heading;
    group.append(legend);
    for (const [key, text, options] of entries) {
      const row = document.createElement('label');
      const name = document.createElement('span');
      const field = document.createElement(options ? 'select' : 'input');
      field.id = key;
      if (options) {
        for (const [value, option] of options) field.add(new Option(option, value));
      } else field.type = 'checkbox';
      name.textContent = text;
      row.append(name, field);
      group.append(row);
      fields.set(key, field);
      field.addEventListener('change', () => patch(key, options ? field.value : field.checked));
    }
    find('.settings').append(group);
  }

  function selectTab(index, restoreFocus = false) {
    selected = index;
    tabButtons.forEach((button, i) => {
      button.setAttribute('aria-selected', String(i === index));
      button.tabIndex = i === index ? 0 : -1;
    });
    telemetry.setAttribute('aria-labelledby', tabButtons[index].id);
    if (restoreFocus) tabButtons[index].focus();
    refreshReadings();
  }

  tabs.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const n = tabButtons.length;
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? n - 1 : (selected + (event.key === 'ArrowLeft' ? -1 : 1) + n) % n;
    event.preventDefault();
    selectTab(index, true);
  });

  function configure(next) {
    config = { ...config, ...next };
    const name = focus.resolvePalette(config.palette, system.matches);
    const isLight = ['crystal', 'alabaster'].includes(name) || (name === 'claude' && system.matches);
    if (name === 'host') {
      html.removeAttribute('data-ag-cs-palette');
      html.removeAttribute('data-cdx-agy-tone');
    } else {
      if (html.dataset.agCsPalette !== name) html.dataset.agCsPalette = name;
      const tone = isLight ? 'light' : 'dark';
      if (html.dataset.cdxAgyTone !== tone) html.dataset.cdxAgyTone = tone;
    }
    html.toggleAttribute('data-cdx-agy-sidebar', config.sidebarCompact);
    html.toggleAttribute('data-cdx-agy-composer', config.composerRestyle);
    syncFocus();
    for (const [key, field] of fields) {
      if (field.type === 'checkbox') field.checked = config[key];
      else field.value = config[key];
    }
    refresh();
    updateShellWidth();
  }

  function patch(key, value) {
    const send = window[bootstrap.patchBinding];
    if (typeof send !== 'function') return;
    send(JSON.stringify({ [key]: value }));
  }

  function displayNumber(n) { return Number.isFinite(n) ? usage.fmtInt(n) : unknown; }
  function displayPercent(n, decimals = 0) { return Number.isFinite(n) ? usage.fmtPct(n, decimals) : unknown; }
  function tokenRows(token) {
    return [
      [t('输入', 'Input'), displayNumber(token?.inputTokens)],
      [t('输出', 'Output'), displayNumber(token?.outputTokens)],
      [t('其中推理输出', 'Reasoning output'), displayNumber(token?.reasoningOutputTokens)],
      [t('缓存输入', 'Cached input'), displayNumber(token?.cachedInputTokens)],
      [t('缓存命中率', 'Cache hit rate'), displayPercent(token?.inputTokens > 0 && Number.isFinite(token.cachedInputTokens)
        ? 100 * token.cachedInputTokens / token.inputTokens : null, 2)],
      [t('总量', 'Total'), displayNumber(token?.totalTokens)],
    ];
  }

  function ring(selector, remaining) {
    const node = find(selector);
    node.classList.toggle('empty', !(remaining > 0));
    node.classList.toggle('warn', remaining > 10 && remaining <= 30);
    node.classList.toggle('danger', remaining != null && remaining <= 10);
    const dash = String(remaining ?? 0) + ' 100';
    if (node.getAttribute('stroke-dasharray') !== dash) node.setAttribute('stroke-dasharray', dash);
  }

  function position() {
    if (panel.hidden || !host.isConnected) return;
    const rect = trigger.getBoundingClientRect();
    panel.style.left = Math.max(8, Math.min(innerWidth - panel.offsetWidth - 8, rect.right - panel.offsetWidth)) + 'px';
    panel.style.top = Math.max(8, rect.top - panel.offsetHeight - 6) + 'px';
  }

  function togglePanel(open, returnFocus = true) {
    if (open === !panel.hidden || (open && !host.isConnected)) return;
    if (open) {
      panel.hidden = false;
      panel.showPopover?.();
      trigger.setAttribute('aria-expanded', 'true');
      refreshReadings();
      tabButtons[selected].focus();
    } else {
      panel.hidePopover?.();
      panel.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      if (returnFocus && host.isConnected) trigger.focus();
    }
  }

  let rendered = '';
  function refresh(layout = adapter.layout(document), transcriptDirty = true) {
    menus?.refresh();
    markNativeSurfaces(layout);
    mountedLayout = layout;
    lastLayoutRefresh = Date.now();
    if (sidebarShell !== layout.sidebarShell) {
      sidebarResize.disconnect();
      sidebarShell = layout.sidebarShell;
      if (sidebarShell) sidebarResize.observe(sidebarShell);
      updateShellWidth();
    }
    ecosystem.refresh(layout, config, { transcriptDirty });
    if (!layout.footer) {
      togglePanel(false, false);
      host.remove();
    } else if (host.parentElement !== layout.dock) {
      layout.dock.append(host);
    }
    refreshReadings(true);
  }

  function refreshReadings(syncStudio = false) {
    const layout = mountedLayout;
    if (!layout) return;
    const now = Date.now() / 1000;
    const windows = (payload.windows ?? []).filter(window => window.resetsAt == null || window.resetsAt > now);
    if (syncStudio) studio.update(layout, config, payload.studio, windows);
    if (!layout.footer?.isConnected || !host.isConnected) return;
    const sample = layout.thread === payload.thread ? payload.sample : null;
    ecosystem.updateTelemetry?.(sample);
    const nativeUsed = adapter.nativeUsage(layout.footer);
    const quotaRemaining = windows.length ? Math.min(...windows.map(window => window.remaining)) : null;
    const hasSample = sample?.modelContextWindow > 0 && Number.isFinite(sample.last?.totalTokens);
    const reading = hasSample ? usage.computeRingTelemetry({
      activeInfo: { maxContextTokens: sample.modelContextWindow, contextUsed: sample.last.totalTokens },
      quotaInfo: { effectiveRemainingPct: quotaRemaining }, ringMode: config.ringMode,
    }) : null;
    const contextRemaining = reading ? 100 - Math.max(0, Math.min(100, 100 * reading.usedTokens / reading.maxTokens))
      : nativeUsed == null ? null : 100 - nativeUsed;
    const mismatch = reading && nativeUsed != null && Math.abs(100 - contextRemaining - nativeUsed) > 2;

    ring('.context', config.ringMode === 'quota' ? null : contextRemaining);
    ring('.quota', config.ringMode === 'context' ? null : quotaRemaining);
    const title = t('上下文余量', 'Context remaining') + ' ' + displayPercent(contextRemaining) +
      ' · ' + t('账号配额', 'Account quota') + ' ' + displayPercent(quotaRemaining);
    if (trigger.title !== title) {
      trigger.title = title;
      trigger.setAttribute('aria-label', title);
    }
    const readingLabel = [contextRemaining, quotaRemaining]
      .filter(value => value != null).map(value => displayPercent(value)).join(' · ');
    const readingNode = find('.reading');
    if (readingNode.textContent !== readingLabel) readingNode.textContent = readingLabel;

    if (panel.hidden) return;
    const rows = [
      [[t('剩余比例', 'Remaining'), displayPercent(contextRemaining, 1)],
        [t('已用 Token', 'Used tokens'), displayNumber(reading?.usedTokens)],
        [t('模型窗口', 'Model window'), displayNumber(reading?.maxTokens)],
        [t('原生已用', 'Native used'), displayPercent(nativeUsed)]],
      tokenRows(sample?.last),
      tokenRows(sample?.total),
      [300, 10080].flatMap(minutes => {
        const window = windows.find(window => window.minutes === minutes);
        const name = minutes === 300 ? t('5 小时', '5 hours') : t('7 天', '7 days');
        return [[name, displayPercent(window?.remaining, 1)],
          [name + ' ' + t('重置', 'reset'), window?.resetsAt == null ? unknown : new Date(window.resetsAt * 1000).toLocaleString()]];
      }),
    ][selected];
    const snapshot = JSON.stringify(rows);
    if (snapshot !== rendered) {
      const fragment = document.createDocumentFragment();
      for (const [name, value] of rows) {
        const row = document.createElement('div');
        const term = document.createElement('dt');
        const detail = document.createElement('dd');
        term.textContent = name;
        detail.textContent = value;
        row.append(term, detail);
        fragment.append(row);
      }
      list.replaceChildren(fragment);
      rendered = snapshot;
    }
    notice.hidden = selected !== 0 || (!mismatch && hasSample);
    if (!notice.hidden) notice.textContent = mismatch ? t('会话记录与原生读数暂未同步。', 'The rollout and native indicator differ.')
      : nativeUsed == null ? t('暂无上下文上报。', 'No context report yet.') : t('当前使用原生读数。', 'Using the native indicator.');
    position();
  }

  function reconcileMountedLayout() {
    const layout = adapter.layout(document);
    const anchors = ['footer', 'dock', 'transcript', 'sidebar', 'sidebarShell', 'thread', 'home'];
    if (!mountedLayout || Date.now() - lastLayoutRefresh >= 20000 || anchors.some(key => layout[key] !== mountedLayout[key]) ||
        layout.greeting?.group !== mountedLayout.greeting?.group) {
      refresh(layout);
    } else {
      refreshReadings(Boolean(layout.home));
    }
  }

  function onKey(event) {
    if (adapter.reservedShortcut(event, document)) return;
    if (event.key === 'Escape' && !panel.hidden) {
      event.preventDefault();
      event.stopPropagation();
      togglePanel(false);
      return;
    }
    if (ecosystem.onKey(event, config)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!config.shortcuts || event.repeat || event.isComposing || !host.isConnected) return;
    switch (focus.matchFocusHotkey(event)) {
      case 'toggle-focus': patch('focusMode', !config.focusMode); break;
      case 'toggle-hud': togglePanel(panel.hidden); break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  function onPointer(event) {
    if (!panel.hidden && !event.composedPath().includes(host)) togglePanel(false, false);
  }
  function flushLayout() {
    frame = 0;
    const transcriptDirty = frameTranscriptDirty;
    frameTranscriptDirty = false;
    refresh(undefined, transcriptDirty);
  }

  function scheduleLayout(transcriptDirty) {
    frameTranscriptDirty ||= transcriptDirty;
    if (document.hidden) {
      cancelAnimationFrame(frame);
      flushLayout();
      return;
    }
    if (!frame) frame = requestAnimationFrame(flushLayout);
  }
  function onLayout() { scheduleLayout(true); }

  const composerSurface = '[data-codex-composer-root]';
  const transcriptSurface = '[data-thread-find-target][data-rail-chat-transcript]';
  const approvalSurface = '[data-codex-approval-surface]';
  const nativeSurfaces = `${composerSurface},${transcriptSurface},[role="menu"]`;
  const transcriptBoundaries = `${transcriptSurface},[data-codex-approval-surface],[data-above-composer-conversation-id]`;
  const layoutBoundaries = `${nativeSurfaces},[data-app-shell-active-page],[data-app-shell-left-panel-appearance],` +
    '[data-composer-footer-responsive],[data-codex-approval-surface],[data-above-composer-conversation-id]';
  const enhancementControls = '[data-cdx-agy-ui],[data-cdx-agy-studio],[data-cdx-agy-mascot-wrap],'
    + '[data-cdx-agy-cost-guard],[data-cdx-agy-code-tools],[data-cdx-agy-code-fold],'
    + '[data-cdx-agy-artifact-drawer],[data-cdx-agy-history]';

  function touches(node, selector) {
    return node instanceof Element && !node.matches(enhancementControls) &&
      (node.matches(selector) || node.querySelector(selector));
  }

  function syncFocus() {
    html.toggleAttribute('data-cdx-agy-focus', config.focusMode && !document.querySelector(approvalSurface));
  }

  function onMutations(records) {
    if (config.focusMode && records.some(record => record.attributeName === 'data-codex-approval-surface' ||
        [...record.addedNodes, ...record.removedNodes].some(node => touches(node, approvalSurface)))) syncFocus();
    if (document.hidden || (mutationRefresh && mutationTranscriptDirty)) return;
    let relevant = false;
    for (const record of records) {
      const { target, attributeName } = record;
      if (attributeName === 'data-codex-approval-surface' || attributeName === 'data-above-composer-conversation-id') {
        relevant = mutationTranscriptDirty = true;
        break;
      }
      if (target.closest(enhancementControls) || target.closest(`${composerSurface} [contenteditable="true"]`)) continue;
      const inNativeSurface = target.closest(nativeSurfaces);
      if (record.type === 'attributes') {
        if (target.closest(transcriptSurface) || (attributeName === 'hidden' && touches(target, transcriptBoundaries))) {
          relevant = mutationTranscriptDirty = true;
          break;
        }
        relevant ||= Boolean(inNativeSurface || (attributeName === 'hidden' && touches(target, layoutBoundaries)));
        continue;
      }
      const nodes = [...record.addedNodes, ...record.removedNodes];
      if (!nodes.some(node => !(node instanceof Element && node.matches(enhancementControls)))) continue;
      if (target.closest(transcriptSurface) || nodes.some(node => touches(node, transcriptBoundaries))) {
        relevant = mutationTranscriptDirty = true;
        break;
      }
      relevant ||= Boolean(inNativeSurface || nodes.some(node => touches(node, layoutBoundaries)));
    }
    if (!relevant || mutationRefresh) return;
    mutationRefresh = setTimeout(() => {
      mutationRefresh = 0;
      const transcriptDirty = mutationTranscriptDirty;
      mutationTranscriptDirty = false;
      if (!document.hidden) scheduleLayout(transcriptDirty);
    }, 96);
  }

  function onScheme() { configure(config); }
  function onLanguageChange() {
    if (zh === isChinese()) return;
    const next = { ...bootstrap, config, payload, selected, panelOpen: !panel.hidden };
    dispose(false);
    window.__codexAgyBootstrap = next;
    mount();
  }

  trigger.addEventListener('click', () => togglePanel(panel.hidden));
  find('.close').addEventListener('click', () => togglePanel(false));
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onPointer, true);
  document.addEventListener('visibilitychange', onLayout);
  window.addEventListener('resize', onLayout);
  window.addEventListener('languagechange', onLanguageChange);
  system.addEventListener('change', onScheme);
  const observer = new MutationObserver(onMutations);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['aria-label', 'aria-expanded', 'data-codex-approval-surface', 'hidden', 'data-above-composer-conversation-id',
      'data-state', 'data-status', 'data-turn-status', 'data-tool-status', 'open'] });
  const localeObserver = new MutationObserver(onLanguageChange);
  localeObserver.observe(html, { attributes: true, attributeFilter: ['lang'] });
  const interval = setInterval(reconcileMountedLayout, 5000);

  function dispose(removeCores = true) {
    observer.disconnect();
    localeObserver.disconnect();
    sidebarResize.disconnect();
    composerCard?.removeAttribute('data-cdx-agy-composer-card');
    for (const wrapper of sidebarWrappers) wrapper.removeAttribute('data-cdx-agy-sidebar-wrapper');
    html.style.removeProperty('--cdx-agy-sidebar-used');
    html.removeAttribute('data-cdx-agy-shell-aligned');
    studio.dispose();
    ecosystem.dispose();
    menus?.dispose();
    cancelAnimationFrame(frame);
    clearTimeout(mutationRefresh);
    clearInterval(interval);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onPointer, true);
    document.removeEventListener('visibilitychange', onLayout);
    window.removeEventListener('resize', onLayout);
    window.removeEventListener('languagechange', onLanguageChange);
    system.removeEventListener('change', onScheme);
    togglePanel(false, false);
    host.remove();
    sceneStyle.remove();
    for (const attr of ['data-ag-cs-palette', 'data-cdx-agy-tone', 'data-cdx-agy-sidebar', 'data-cdx-agy-composer', 'data-cdx-agy-focus']) html.removeAttribute(attr);
    delete window.__codexAgyPhase1;
    if (removeCores) for (const name of ['__agCsFocusCore', '__agCsUsageCore', '__agCsMascotCore', '__agCsCrabAssets',
      '__agCsBongoAssets', '__codexAgyAdapter', '__codexAgyStudio', '__codexAgyEcosystem']) delete window[name];
  }

  window.__codexAgyPhase1 = {
    version: bootstrap.version,
    observe() {
      return { thread: mountedLayout?.thread ?? null, home: Boolean(mountedLayout?.home && config.homeLayout !== 'host') };
    },
    update(next, deliveryVersion) {
      if (deliveryVersion !== bootstrap.version) return;
      payload = { ...next, studio: next.studio === undefined ? payload.studio : next.studio };
      refreshReadings(Boolean(mountedLayout?.home));
    },
    configure,
    openArtifact: ecosystem.openArtifact,
    closeArtifact: ecosystem.closeArtifact,
    dispose() { dispose(); },
  };
  selectTab(bootstrap.selected ?? 0);
  configure(config);
  if (bootstrap.panelOpen) togglePanel(true, false);
})();
