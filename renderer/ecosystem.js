(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.__codexAgyEcosystem = factory();
})(globalThis, function () {
  const turnSelector = '[data-virtualized-turn], [data-turn-key]';
  const approvalSelector = '[data-codex-approval-surface]';
  const toolSelector = '[data-tool-activity], [data-codex-tool-activity], [data-tool-call], [data-tool-execution], [data-command-execution]';
  const toolToggleSelector = 'button[aria-expanded], summary';
  const nativeDisclosure = 'button[data-turn-disclosure-button][aria-expanded]';
  const editorSelector = '.ProseMirror[contenteditable="true"]';
  const assistantSelector = '[data-markdown-text-style="assistant-message"], [data-assistant-message], [data-message-author-role="assistant"], [data-assistant-message-markdown]';
  const REPO_STAR_URL = 'https://github.com/junjiemi23-ship-it/codex-agy-style-focus';
  const SIGNBOARD_STORAGE_KEY = 'cdx-agy-crab-signboard-v1';
  const SIGNBOARD_DURATION_MS = { star: 8500, celebrate: 3500, care: 4800 };
  const SPIKE_THRESHOLD_TOKENS = 15000;

  function detectTokenSpike(sample, threshold = SPIKE_THRESHOLD_TOKENS) {
    if (!sample || !Number.isFinite(sample.deltaTokens) || sample.deltaTokens < threshold) return null;
    const key = `${sample.timestamp ?? ''}:${sample.total?.totalTokens ?? sample.last?.totalTokens ?? sample.deltaTokens}`;
    return {
      key,
      deltaTokens: sample.deltaTokens,
      turnIndex: Number.isFinite(sample.turnIndex) && sample.turnIndex > 0 ? sample.turnIndex : null,
    };
  }

  function formatCompactTokens(tokens) {
    if (!Number.isFinite(tokens)) return '0';
    if (tokens >= 1000000) return `${(tokens / 1000000).toFixed(1)}M`;
    if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}k`;
    return String(Math.round(tokens));
  }
  // Read semantic signals only, scoped to the active composer and newest turn.
  // Called by the existing layout refresh, never by the sprite frame loop.
  function mascotActivity(composer, transcript) {
    const latest = [...transcript?.querySelectorAll(turnSelector) ?? []].at(-1) ?? transcript;
    const present = (scope, selector) => [...(scope?.matches?.(selector) ? [scope] : []), ...scope?.querySelectorAll(selector) ?? []]
      .some(node => !node.closest('[hidden], [aria-hidden="true"]'));
    const stop = [...composer?.querySelectorAll('button[aria-label], button[title]') ?? []]
      .some(node => !node.disabled && !node.closest('[hidden], [aria-hidden="true"]') &&
        /^(?:stop(?: generating| generation| response)?|停止(?:生成|响应|回答)?|停止生成回复)$/i.test(node.getAttribute('aria-label') || node.getAttribute('title') || ''));
    const isThinking = present(latest, '[data-state="thinking"], [data-status="thinking"], [data-turn-status="thinking"]');
    return {
      isThinking,
      isRunning: stop || isThinking || present(latest, '[data-state="streaming"], [data-status="streaming"], [data-turn-status="running"], [data-tool-status="running"]'),
      hasError: present(latest, '[role="alert"], [data-state="error"], [data-status="error"], [data-turn-status="failed"], [data-tool-status="failed"]'),
      hasApproval: present(composer, approvalSelector) || present(latest, approvalSelector),
    };
  }

  function attentionNeeded(previous, next) {
    return !next.hasError && ((previous.isRunning && !next.isRunning) || (!previous.hasApproval && next.hasApproval));
  }

  function wakeMascot(stage, now) {
    if (stage.asleep) {
      stage.asleep = false;
      stage.waking = true;
      stage.reaction = { key: 'waking', mode: 'once', fresh: false };
    }
    stage.quietSince = now;
  }

  function codeArtifact(block) {
    const source = block.querySelector('[data-code-block-source]') ?? block.querySelector('pre code, pre, code');
    if (!source) return null;
    const text = (source.innerText || source.textContent || '').replace(/\r\n/g, '\n').replace(/\n$/, '');
    if (!text.trim()) return null;
    const language = [block.getAttribute('data-language'), block.getAttribute('data-code-language'), source.getAttribute('data-language'),
      source.querySelector('[data-language]')?.getAttribute('data-language'),
      source.className?.match?.(/\blanguage-([\w+.-]+)/i)?.[1],
      source.querySelector('[class*="language-"]')?.className?.match?.(/\blanguage-([\w+.-]+)/i)?.[1]]
      .find(value => value?.trim()) ?? '';
    const kind = /^(?:html|htm|svg)$/i.test(language) || /^\s*<(?:!doctype\s+html|html\b|svg\b)/i.test(text) ? 'markup' : 'source';
    return { node: block, text, language, kind, lines: text.split('\n').length };
  }

  function previewMarkup(text, doc) {
    const template = doc.createElement('template');
    template.innerHTML = text;
    for (const node of template.content.querySelectorAll('applet, audio, base, canvas, embed, fencedframe, foreignObject, frame, frameset, iframe, link, meta, object, picture, portal, script, source, template, video, animate, animateMotion, animateTransform, set')) {
      node.remove();
    }
    for (const node of template.content.querySelectorAll('*')) {
      for (const attr of [...node.attributes]) {
        if (/^(?:on|data-)/i.test(attr.name) || /^(?:action|attributionsrc|background|cite|formaction|href|manifest|ping|poster|src|srcdoc|srcset|target|xlink:href)$/i.test(attr.name)) {
          node.removeAttribute(attr.name);
        }
      }
    }
    return '<!doctype html><meta charset="utf-8">' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; form-action \'none\'; base-uri \'none\'">' +
      '<meta name="referrer" content="no-referrer"><style>body{font:16px system-ui;margin:16px}svg{max-width:100%;height:auto}</style>' + template.innerHTML;
  }

  function createEcosystem(adapter, focus, css, t) {
    const usage = window.__agCsUsageCore;
    const mascotCore = window.__agCsMascotCore;
    const cleanup = new AbortController();
    const listen = (node, event, handler, options = {}) => node.addEventListener(event, handler, { ...options, signal: cleanup.signal });
    const style = document.createElement('style');
    style.dataset.cdxAgyEcosystemStyle = '';
    style.textContent = css;
    document.head.append(style);

    function element(tag, marker, text) {
      const node = document.createElement(tag);
      if (marker) node.setAttribute('data-cdx-agy-' + marker, '');
      if (text != null) node.textContent = text;
      return node;
    }

    function button(text, action, marker, signal = cleanup.signal) {
      const node = element('button', marker, text);
      node.type = 'button';
      node.addEventListener('click', action, { signal });
      return node;
    }

    function containsApproval(node) {
      return adapter.containsApproval(node) || Boolean(node?.closest('[data-virtualized-turn]')?.querySelector(approvalSelector));
    }

    let transcript, thread, config = {}, editor, composer, composerRoot;
    let drawer, drawerOrigin, selected, preview = false;
    let artifacts = [];
    const codeDecorations = new Map();

    function removeCodeDecoration(block, decoration) {
      decoration.toolbar.remove();
      decoration.fold.remove();
      decoration.cleanup.abort();
      block.removeAttribute('data-cdx-agy-code-folded');
      codeDecorations.delete(block);
    }

    function decorateCode(artifact) {
      const block = artifact.node;
      let decoration = codeDecorations.get(block);
      if (!decoration) {
        const toolbar = element('div', 'code-tools');
        const language = element('span');
        const decorationCleanup = new AbortController();
        const codeButton = (text, action, marker) => button(text, action, marker, decorationCleanup.signal);
        const copy = codeButton(t('复制', 'Copy'), () => copyText(copy, codeDecorations.get(block)?.artifact.text));
        const open = codeButton(t('成果预览', 'Open Artifact'), () => openArtifact(block), 'artifact-open');
        toolbar.append(language, copy, open);
        const fold = codeButton('', () => {
          decoration.expanded = !decoration.expanded;
          renderCodeFold(block, decoration);
        }, 'code-fold');
        decoration = { toolbar, language, fold, expanded: false, artifact, cleanup: decorationCleanup };
        codeDecorations.set(block, decoration);
        block.prepend(toolbar);
        block.append(fold);
      }
      decoration.artifact = artifact;
      const label = artifact.language || t('代码', 'Code');
      if (decoration.language.textContent !== label) decoration.language.textContent = label;
      renderCodeFold(block, decoration);
    }

    function renderCodeFold(block, decoration) {
      const { fold, expanded, artifact } = decoration;
      const long = artifact.lines > 42;
      const collapsed = long && !expanded;
      block.toggleAttribute('data-cdx-agy-code-folded', collapsed);
      if (fold.hidden === long) fold.hidden = !long;
      if (!long) return;
      const text = expanded ? t('收起', 'Collapse') : t(`展开全部 ${artifact.lines} 行`, `Expand all ${artifact.lines} lines`);
      if (fold.textContent !== text) fold.textContent = text;
      if (fold.getAttribute('aria-expanded') !== String(expanded)) fold.setAttribute('aria-expanded', String(expanded));
    }

    function collectArtifacts(includeMarkdown = Boolean(drawer)) {
      const blocks = [];
      for (const block of transcript.querySelectorAll('[data-code-block]')) {
        if (containsApproval(block)) continue;
        const artifact = codeArtifact(block);
        if (artifact) blocks.push(artifact);
      }
      const markdown = [];
      if (!includeMarkdown) return blocks;
      for (const node of transcript.querySelectorAll(assistantSelector)) {
        if (containsApproval(node) || node.parentElement.closest(assistantSelector)) continue;
        const clone = node.cloneNode(true);
        for (const controls of clone.querySelectorAll('[data-cdx-agy-code-tools], [data-cdx-agy-code-fold]')) controls.remove();
        const fragments = [...clone.children].map(child => child.textContent.trim()).filter(Boolean);
        const text = fragments.length ? fragments.join('\n\n') : clone.textContent.trim();
        if (!text) continue;
        markdown.push({ node, text, language: 'Markdown', kind: 'source' });
      }
      return [...blocks, ...markdown];
    }

    async function copyText(control, text) {
      if (!text) return;
      const original = control.textContent;
      control.disabled = true;
      try {
        await navigator.clipboard.writeText(text);
        control.textContent = t('已复制', 'Copied');
      } catch { control.textContent = t('复制失败', 'Copy failed'); }
      if (!cleanup.signal.aborted) {
        const timer = setTimeout(() => {
          cleanup.signal.removeEventListener('abort', cancel);
          control.textContent = original;
          control.disabled = false;
        }, 1200);
        const cancel = () => clearTimeout(timer);
        cleanup.signal.addEventListener('abort', cancel, { once: true });
      }
    }

    function renderDrawer(force = false) {
      if (!drawer) return;
      const { selector, copy, switchView, output } = drawer;
      const labels = artifacts.map((artifact, i) => `${i + 1}. ${artifact.language || t('代码', 'Code')}`);
      const listKey = labels.join('\n');
      if (listKey !== drawer.listKey) {
        selector.replaceChildren(...labels.map((label, i) => {
          const option = element('option', null, label);
          option.value = i;
          return option;
        }));
        drawer.listKey = listKey;
      }
      let index = artifacts.findIndex(item => item.node === selected);
      if (index < 0) index = 0;
      const item = artifacts[index];
      selected = item?.node;
      const canPreview = item?.kind === 'markup';
      selector.value = String(index);
      if (selector.hidden === Boolean(item)) selector.hidden = !item;
      if (copy.hidden === Boolean(item)) copy.hidden = !item;
      if (switchView.hidden === canPreview) switchView.hidden = !canPreview;
      const showPreview = Boolean(canPreview && preview);
      const viewLabel = showPreview ? t('源码', 'Source') : t('预览', 'Preview');
      if (switchView.textContent !== viewLabel) switchView.textContent = viewLabel;
      switchView.setAttribute('aria-pressed', String(showPreview));
      if (!force && drawer.current?.node === item?.node && drawer.current?.text === item?.text && drawer.preview === showPreview) return;
      drawer.current = item;
      drawer.preview = showPreview;
      if (showPreview) {
        const frame = element('iframe');
        frame.title = t('成果静态预览', 'Static Artifact preview');
        frame.setAttribute('sandbox', '');
        frame.tabIndex = -1;
        frame.referrerPolicy = 'no-referrer';
        frame.srcdoc = previewMarkup(item.text, document);
        output.replaceChildren(frame);
      } else {
        output.replaceChildren(item ? element('pre', null, item.text) : element('p', null, t('当前会话暂无已挂载的代码或 Markdown。', 'No code or Markdown is currently mounted in this conversation.')));
      }
    }

    function openArtifact(node) {
      if (!config.artifactDrawer || !transcript?.isConnected || !thread) return false;
      artifacts = collectArtifacts(true);
      selected = node ?? selected;
      preview = false;
      if (drawer) { renderDrawer(); return true; }
      drawerOrigin = document.activeElement;
      const drawerCleanup = new AbortController();
      const host = element('aside', 'artifact-drawer');
      host.setAttribute('aria-label', t('成果预览', 'Artifact drawer'));
      const header = element('header');
      const title = element('h2', null, t('成果预览', 'Artifact'));
      const close = button('×', () => closeArtifact(), 'artifact-close', drawerCleanup.signal);
      close.setAttribute('aria-label', t('关闭抽屉', 'Close drawer'));
      header.append(title, close);
      const bar = element('div', 'artifact-controls');
      const selector = element('select');
      selector.setAttribute('aria-label', t('会话片段', 'Conversation snippets'));
      selector.addEventListener('change', () => {
        selected = artifacts[Number(selector.value)]?.node;
        preview = false;
        renderDrawer();
      }, { signal: drawerCleanup.signal });
      const copy = button(t('复制源码', 'Copy source'), () => copyText(copy, artifacts.find(item => item.node === selected)?.text), null, drawerCleanup.signal);
      const switchView = button(t('预览', 'Preview'), () => { preview = !preview; renderDrawer(); }, 'artifact-toggle-preview', drawerCleanup.signal);
      bar.append(selector, switchView, copy);
      const output = element('div', 'artifact-output');
      host.append(header, bar, output);
      document.body.append(host);
      drawer = { host, selector, copy, switchView, output, cleanup: drawerCleanup };
      rail.setAttribute('data-cdx-agy-history-paused', '');
      renderDrawer(true);
      close.focus({ preventScroll: true });
      return true;
    }

    function closeArtifact(restoreFocus = true) {
      if (!drawer) return false;
      drawer.host.remove();
      drawer.cleanup.abort();
      drawer = null;
      rail.removeAttribute('data-cdx-agy-history-paused');
      if (restoreFocus && drawerOrigin?.isConnected) drawerOrigin.focus({ preventScroll: true });
      drawerOrigin = null;
      return true;
    }

    function refreshArtifacts() {
      if (!config.artifactDrawer || !transcript) {
        closeArtifact(false);
        artifacts = [];
      } else {
        artifacts = collectArtifacts();
        for (const artifact of artifacts) if (artifact.lines) decorateCode(artifact);
        renderDrawer();
      }
      const enabled = new Set(artifacts.map(item => item.node));
      for (const [block, decoration] of codeDecorations) if (!enabled.has(block)) removeCodeDecoration(block, decoration);
    }

    const manuallyExpanded = new WeakSet();
    const autofolded = new Set();
    let invokingTool;

    function toggleExpanded(toggle) {
      return toggle.matches('summary') ? toggle.parentElement?.open : toggle.getAttribute('aria-expanded') === 'true';
    }

    function toggleTool(toggle) {
      invokingTool = toggle;
      try { toggle.click(); } finally { invokingTool = null; }
    }

    listen(document, 'click', event => {
      const toggle = event.target.closest?.(toolToggleSelector);
      if (!toggle || toggle === invokingTool || !transcript?.contains(toggle) || (!toggle.matches(nativeDisclosure) && !toggle.closest(toolSelector))) return;
      if (!toggleExpanded(toggle)) manuallyExpanded.add(toggle);
      autofolded.delete(toggle);
    }, { capture: true });

    function toolHasStatus(node, pattern) {
      return [...node.attributes].some(attr => /state|status/i.test(attr.name) && pattern.test(attr.value));
    }

    function nativeToolComplete(toggle) {
      return /^(?:用时|耗时|worked for|ran for|processed for)\s+\d/i.test(toggle.textContent.trim());
    }

    function refreshTools() {
      const enabled = config.toolFocusCollapse && transcript;
      for (const toggle of autofolded) {
        if (!toggle.isConnected) autofolded.delete(toggle);
        else if (!enabled || !transcript.contains(toggle) || containsApproval(toggle)) {
          autofolded.delete(toggle);
          if (!toggleExpanded(toggle) && !toggle.closest(approvalSelector)) toggleTool(toggle);
        }
      }
      if (!enabled) return;
      const turns = [...transcript.querySelectorAll('[data-turn-key]')];
      const latest = turns.at(-1) ?? [...transcript.querySelectorAll('[data-virtualized-turn]')].at(-1);
      const bad = /\b(?:error|failed|failure|cancelled|canceled)\b/i;
      const pending = /\b(?:in[-_ ]?progress|running|pending|streaming|working|active)\b/i;
      const finished = /\b(?:complete[d]?|done|success|succeeded|finished|exited)\b/i;
      const candidates = [...transcript.querySelectorAll(toolToggleSelector)].filter(toggle => toggle.matches(nativeDisclosure) || toggle.closest(toolSelector));
      const toCollapse = [];
      for (const toggle of candidates) {
        const native = toggle.matches(nativeDisclosure);
        const tool = native ? toggle.parentElement.parentElement : toggle.closest(toolSelector);
        const turn = toggle.closest('[data-turn-key]') ?? toggle.closest(turnSelector);
        if (!turn || toggle.disabled || toggle.getAttribute('aria-disabled') === 'true' ||
            !toggleExpanded(toggle) || manuallyExpanded.has(toggle) || autofolded.has(toggle)) continue;
        if (containsApproval(toggle) || toolHasStatus(tool, bad) || toolHasStatus(turn, bad) ||
            turn.querySelector('[data-tool-error], [data-turn-error], [data-error="true"], [data-has-error="true"], [data-status="failed"], [data-status="error"], [role="alert"]')) continue;
        const completedTurn = toolHasStatus(turn, finished) || native && nativeToolComplete(toggle);
        if (toolHasStatus(tool, pending) || toolHasStatus(turn, pending) ||
            (turn === latest && !completedTurn) ||
            (!toolHasStatus(tool, finished) && !completedTurn)) continue;
        const details = native ? toggle.parentElement.nextElementSibling ?? tool : tool;
        if (details.children.length < 4 && details.getBoundingClientRect().height < 110 &&
            (details.innerText || details.textContent).length < 320) continue;
        toCollapse.push(toggle);
      }
      // Native clicks can update React synchronously. Finish layout reads before clicking,
      // then recheck that earlier clicks did not replace a control or reveal an approval.
      for (const toggle of toCollapse) {
        if (!toggle.isConnected || !transcript.contains(toggle) || !toggleExpanded(toggle) ||
            toggle.disabled || toggle.getAttribute('aria-disabled') === 'true' || containsApproval(toggle)) continue;
        toggleTool(toggle);
        autofolded.add(toggle);
      }
    }

    const rail = element('nav', 'history');
    rail.setAttribute('aria-label', t('提问跳段', 'Jump to a prompt'));
    let prompts = [], lastJump = null;
    let promptPreviews = [];

    function jump(node) {
      if (!node?.isConnected) return false;
      lastJump = node;
      node.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      return true;
    }

    function renderRail() {
      const next = config.historyNavigation && transcript ? [...transcript.querySelectorAll('[data-user-message-bubble]')]
        .filter(node => node.getClientRects().length) : [];
      const labels = next.map(node => (node.innerText || node.textContent || '').trim().split('\n', 1)[0].slice(0, 150) || t('提问', 'Prompt'));
      if (next.length === prompts.length && next.every((node, i) => node === prompts[i] && labels[i] === promptPreviews[i])) return;
      prompts = next;
      promptPreviews = labels;
      if (!prompts.length) { rail.replaceChildren(); rail.remove(); return; }
      rail.replaceChildren(...prompts.map((node, i) => {
        const tick = element('button');
        tick.type = 'button';
        tick.setAttribute('aria-label', labels[i]);
        tick.dataset.preview = labels[i];
        return tick;
      }));
      if (!rail.isConnected) document.body.append(rail);
    }

    listen(rail, 'click', event => {
      const control = event.target.closest?.('button');
      if (control?.parentElement === rail) jump(prompts[[...rail.children].indexOf(control)]);
    });

    function jumpRelative(direction) {
      if (!prompts.length) return false;
      const line = window.innerHeight / 2;
      const last = prompts.indexOf(lastJump);
      let index = last >= 0 ? last + direction : direction < 0
        ? prompts.findLastIndex(node => node.getBoundingClientRect().top < line)
        : prompts.findIndex(node => node.getBoundingClientRect().top > line);
      if (index < 0) index = last < 0 && direction > 0 ? prompts.length - 1 : 0;
      return jump(prompts[Math.min(index, prompts.length - 1)]);
    }

    const cost = element('div', 'cost-guard');
    const costText = element('span');
    costText.setAttribute('role', 'status');
    let costFolded = false;
    const costToggle = button('', () => { costFolded = !costFolded; renderCost(); });
    cost.append(costText, costToggle);
    let lastDraft, tokenCount;

    function renderCost() {
      if (!config.costGuard || !editor || !composer || containsApproval(composer)) {
        cost.remove();
        return;
      }
      const draft = editor.innerText || editor.textContent || '';
      if (draft !== lastDraft) {
        lastDraft = draft;
        tokenCount = usage.estimateTextTokens(draft).tokens;
      }
      if (tokenCount < 4000) { cost.remove(); costFolded = false; return; }
      const count = new Intl.NumberFormat().format(tokenCount);
      const label = t(`草稿约 ${count} tok`, `Draft ~${count} tok`);
      const message = costFolded ? label : t(`${label}。发送前可先精简或拆分。`, `${label}. Consider trimming or splitting it before sending.`);
      const action = costFolded ? t('展开提醒', 'Expand notice') : t('收起提醒', 'Collapse notice');
      if (costText.textContent !== message) costText.textContent = message;
      if (costToggle.textContent !== action) costToggle.textContent = action;
      costToggle.setAttribute('aria-expanded', String(!costFolded));
      if (cost.parentElement !== composer) composer.prepend(cost);
    }

    const spikeBar = element('div', 'spike-guard');
    const spikeText = element('span', 'spike-text');
    spikeText.setAttribute('role', 'status');
    const spikeActions = element('div', 'spike-actions');
    const dismissedSpikes = new Set();
    let latestSample = null;
    function fillCompactCommand(btn) {
      if (!editor?.isConnected) return false;
      editor.focus();
      const current = (editor.innerText || editor.textContent || '').trim();
      if (current !== '/compact') {
        try {
          const sel = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(editor);
          sel?.removeAllRanges();
          sel?.addRange(range);
          if (!document.execCommand?.('insertText', false, '/compact')) {
            editor.textContent = '/compact';
          }
        } catch {
          editor.textContent = '/compact';
        }
        editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '/compact' }));
      }
      if (btn) {
        const prev = btn.textContent;
        btn.textContent = t('已填入', 'Filled');
        btn.disabled = true;
        setTimeout(() => {
          if (!cleanup.signal.aborted) {
            btn.textContent = prev;
            btn.disabled = false;
          }
        }, 1200);
      }
      return true;
    }
    const spikeCompactBtn = button('/compact', () => fillCompactCommand(spikeCompactBtn), 'spike-compact');
    spikeCompactBtn.title = t('填入 /compact 到输入框（不自动发送）', 'Insert /compact into the composer without sending');
    const spikeCloseBtn = button('×', () => {
      const active = detectTokenSpike(latestSample);
      if (active) dismissedSpikes.add(active.key);
      spikeBar.remove();
    }, 'spike-close');
    spikeCloseBtn.setAttribute('aria-label', t('关闭激增提醒', 'Dismiss spike notice'));
    spikeActions.append(spikeCompactBtn, spikeCloseBtn);
    spikeBar.append(spikeText, spikeActions);

    function renderSpikeGuard() {
      const spike = config.costGuard && thread && editor && composer && !containsApproval(composer)
        ? detectTokenSpike(latestSample) : null;
      if (!spike || dismissedSpikes.has(spike.key)) {
        spikeBar.remove();
        return;
      }
      const prefix = spike.turnIndex ? `#T${spike.turnIndex} ` : '';
      const label = t(`⚡ ${prefix}单轮激增 +${formatCompactTokens(spike.deltaTokens)} tok`, `⚡ ${prefix}Turn spike +${formatCompactTokens(spike.deltaTokens)} tok`);
      if (spikeText.textContent !== label) spikeText.textContent = label;
      if (spikeBar.parentElement !== composer) composer.prepend(spikeBar);
    }

    function updateTelemetry(sample) {
      latestSample = sample ?? null;
      renderSpikeGuard();
    }

    let mascot, mascotAnchor, mascotViewport, mascotImage, signboard, stage, pack;
    let mascotCleanup, signboardCleanup, signboardTimer;
    let mountedAt = 0, lastTyping = 0, lastCareAt = 0, lastBubbleAt = 0;
    let animationTimer, animationFrame, lastPaint = 0, lastSignCheck = 0, pulse;
    let activity = {};
    let activeSprite, lastFrame;
    let mascotName;
    function readSignState() {
      try { return focus.readCrabSignboardState(localStorage.getItem(SIGNBOARD_STORAGE_KEY)); }
      catch { return focus.readCrabSignboardState(null); }
    }
    function saveSignState(next) {
      signState = next;
      try { localStorage.setItem(SIGNBOARD_STORAGE_KEY, JSON.stringify(next)); } catch {}
      return next;
    }
    let signState = readSignState();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

    function closeSignboard() {
      clearTimeout(signboardTimer);
      signboardTimer = null;
      signboard?.remove();
      signboardCleanup?.abort();
      signboard = null;
      signboardCleanup = null;
    }

    function scheduleSignboardAutoClose(ms) {
      clearTimeout(signboardTimer);
      if (!signboard || !ms) return;
      signboardTimer = setTimeout(() => closeSignboard(), ms);
    }

    function showSignboard(trigger, now) {
      if (!mascot || signboard) return;
      const kind = focus.chooseCrabSignboard({
        mode: config.crabSignboard,
        mascot: mascotName, focusMode: config.focusMode, hasError: activity.hasError, isRunning: activity.isRunning,
        hasDecisionCard: Boolean(document.querySelector(approvalSelector)),
        isVisible: mascot.isConnected && !document.hidden, now, hour: new Date(now).getHours(),
        lastTypingAt: lastTyping, lastBubbleAt, lastCareAt, mountedAt, trigger, state: signState,
      });
      if (!kind) return;
      const messages = {
        praise: t('🦀 钳子掐指一算，你下面这轮提示词必出神仙代码 ✨', '🦀 My claws sense it: your next prompt is shipping clean code ✨'),
        almanac: t('🦀 今日蟹黄历：宜一把过单测，忌半夜空腹硬改正则~', '🦀 Crab Almanac: Good day for green tests; avoid midnight regex surgery~'),
        water: t('🦀 敲这么久钳子都酸啦，快喝口水活动下肩膀，代码跑不了~', '🦀 Claws getting stiff! Grab some water and stretch your shoulders~'),
        night: t('🦀 夜深啦大工程师，跑完这轮早点睡，发际线要紧呀~', '🦀 Getting late, chief! Wrap up this turn and get some rest~'),
        star: t('🦀 陪你搬砖超开心！顺手赏颗 ⭐ Star 当蟹粮好不好呀~', '🦀 Loving our coding sessions! Spare a ⭐ Star as crab snacks?'),
        celebrate: t('🦀 咔嚓咔嚓~ 蟹粮真香！本蟹满血陪你写代码啦 ✨', '🦀 Nom nom~ Best crab snack ever! Fully charged to code with you ✨'),
        fedPraise: t('🦀 吃饱了你的 Star 蟹粮，本蟹今日替你挡住所有玄学 Bug！', '🦀 Fueled by your Star snack—blocking all haunted bugs for you today!'),
      };
      lastBubbleAt = now;
      signboard = element('div', 'signboard');
      signboardCleanup = new AbortController();
      const words = element('span', null, messages[kind]);
      words.setAttribute('role', 'status');
      signboard.append(words);
      let activeDuration = kind === 'star' ? SIGNBOARD_DURATION_MS.star : SIGNBOARD_DURATION_MS.care;
      const celebrateFeed = openRepo => {
        if (openRepo) {
          try { window.open(REPO_STAR_URL, '_blank', 'noopener,noreferrer'); } catch {}
        }
        saveSignState({ ...signState, starFed: true, lastShownAt: Date.now() });
        if (stage) {
          stage.reaction = { key: 'tickle', mode: 'once', fresh: true };
          activeSprite = null;
          updateSprite();
        }
        if (!signboard) return;
        words.textContent = messages.celebrate;
        for (const extra of signboard.querySelectorAll('[data-cdx-agy-signboard-action]')) extra.remove();
        activeDuration = SIGNBOARD_DURATION_MS.celebrate;
        scheduleSignboardAutoClose(activeDuration);
      };
      if (kind === 'star') {
        saveSignState({ ...signState, starShownCount: signState.starShownCount + 1, lastShownAt: now });
        const actions = element('div', 'signboard-actions');
        actions.setAttribute('data-cdx-agy-signboard-action', '');
        const starBtn = button(t('⭐ 投喂一颗 ↗', '⭐ Give a Star ↗'), event => {
          event.stopPropagation();
          celebrateFeed(true);
        }, 'signboard-primary', signboardCleanup.signal);
        const fedBtn = button(t('已投喂', 'Already starred'), event => {
          event.stopPropagation();
          celebrateFeed(false);
        }, 'signboard-secondary', signboardCleanup.signal);
        actions.append(starBtn, fedBtn);
        signboard.append(actions);
      } else lastCareAt = now;
      const close = button('×', event => {
        event.stopPropagation();
        if (kind === 'star' && !signState.starFed) saveSignState({ ...signState, starDismissed: true });
        closeSignboard();
      }, 'signboard-close', signboardCleanup.signal);
      close.setAttribute('aria-label', t('关闭关怀牌', 'Close care note'));
      signboard.append(close);
      signboard.addEventListener('pointerenter', () => clearTimeout(signboardTimer), { signal: signboardCleanup.signal });
      signboard.addEventListener('pointerleave', () => scheduleSignboardAutoClose(activeDuration), { signal: signboardCleanup.signal });
      signboard.addEventListener('click', event => {
        if (event.target.closest('button')) return;
        if (kind === 'star' && !signState.starFed) saveSignState({ ...signState, starDismissed: true });
        closeSignboard();
      }, { signal: signboardCleanup.signal });
      mascot.append(signboard);
      scheduleSignboardAutoClose(activeDuration);
    }

    function stopAnimation() {
      clearTimeout(animationTimer);
      cancelAnimationFrame(animationFrame);
    }

    function updateSprite() {
      stopAnimation();
      if (!mascot?.isConnected || !pack || (document.hidden && activeSprite)) return;
      const now = Date.now();
      if (activeSprite?.mode === 'once' && now - activeSprite.since >= pack.CRAB_SHEETS[activeSprite.key].frames * pack.CRAB_FRAME_MS) {
        if (stage.reaction) stage.reaction.fresh = false;
        mascotCore.finishStage(stage, activeSprite.key, now, Math.random);
        activeSprite = null;
      }
      const extrasAllowed = mascotName === 'crab' && !config.focusMode && !reducedMotion.matches;
      if (!extrasAllowed) stage.extra = null;
      const level = mascotCore.levelFromActiveInfo({ ...activity, isRunning: activity.isRunning || now - lastTyping < 520 });
      const next = config.focusMode ? { key: 'idle', mode: 'loop' } : mascotCore.decideStage(stage, now, level,
        { extrasAllowed, extras: mascotCore.CRAB_EXTRAS, random: Math.random });
      const key = next.key in pack.CRAB_SHEETS ? next.key : 'idle';
      const sheet = pack.CRAB_SHEETS[key];
      if (activeSprite?.key !== key) {
        activeSprite = { key, mode: next.mode, since: now };
        lastFrame = null;
        mascot.dataset.animation = key;
        mascotViewport.style.width = sheet.box[2] * 2 + 'px';
        mascotViewport.style.height = sheet.box[3] * 2 + 'px';
        const [width, height] = mascotCore.cellSize(sheet, pack.CRAB_GUTTER);
        const columns = sheet.columns || 8;
        mascotImage.width = columns * width * 2;
        mascotImage.height = Math.ceil(sheet.frames / columns) * height * 2;
        mascotImage.src = pack.CRAB_SHEET_URLS[key].body;
      }
      const elapsed = Math.floor((now - activeSprite.since) / pack.CRAB_FRAME_MS);
      const frame = reducedMotion.matches || config.focusMode ? (key === 'tickle' ? Math.min(4, sheet.frames - 1) : 0)
        : next.mode === 'once' ? Math.min(sheet.frames - 1, elapsed) : elapsed % sheet.frames;
      if (lastFrame !== frame) {
        mascotImage.style.transform = mascotCore.frameOffset(sheet, frame, pack.CRAB_GUTTER)
          .replace('translate(', 'translate3d(').replace(')', ', 0)');
        lastFrame = frame;
      }
      if (now - lastSignCheck >= 1000) { lastSignCheck = now; showSignboard('idle', now); }
      if (config.focusMode || document.hidden) return;
      if (reducedMotion.matches) animationTimer = setTimeout(updateSprite, 500);
      else {
        lastPaint = performance.now();
        animationFrame = requestAnimationFrame(tick);
      }
    }

    function tick(time) {
      if (document.hidden || config.focusMode) return;
      if (time - lastPaint >= pack.CRAB_FRAME_MS) updateSprite();
      else animationFrame = requestAnimationFrame(tick);
    }

    function removeMascot() {
      stopAnimation();
      pulse?.cancel();
      closeSignboard();
      mascot?.remove();
      mascotCleanup?.abort();
      mascotAnchor?.removeAttribute('data-cdx-agy-mascot-anchor');
      mascot = null;
      mascotAnchor = null;
      mascotCleanup = null;
      activeSprite = null;
    }

    function refreshMascot() {
      const name = config.mascot;
      const nextPack = name === 'crab' ? window.__agCsCrabAssets : name === 'bongo-cat' ? window.__agCsBongoAssets : null;
      // The card clips overflow. Its immediate wrapper follows the card edge,
      // below native file-change bars, without clipping the sprite or signboard.
      const anchor = composerRoot?.querySelector('[data-cdx-agy-composer-card]')?.parentElement;
      if (!nextPack || !editor || !anchor) { removeMascot(); return; }
      if (mascotAnchor !== anchor || mascotName !== name || !mascot?.isConnected) {
        removeMascot();
        pack = nextPack;
        mascotName = name;
        mountedAt = Date.now();
        lastTyping = 0;
        stage = mascotCore.freshStage(mountedAt);
        saveSignState(focus.countCrabSignboardSession(signState, mountedAt));
        mascotAnchor = anchor;
        if (getComputedStyle(mascotAnchor).position === 'static') mascotAnchor.setAttribute('data-cdx-agy-mascot-anchor', '');
        mascot = element('div', 'mascot-wrap');
        mascotCleanup = new AbortController();
        const mascotButton = button(null, () => {
          const now = Date.now();
          wakeMascot(stage, now);
          pulse?.cancel();
          if (!reducedMotion.matches && !config.focusMode) pulse = mascotButton.animate([
            { transform: 'translate3d(0, 0, 0)' },
            { transform: 'translate3d(0, -5px, 0)', offset: .4 },
            { transform: 'translate3d(0, 0, 0)' },
          ], { duration: 260, easing: 'ease-out' });
          stage.clicks = stage.clicks.filter(time => now - time <= 1350);
          if (stage.clicks.length && now - stage.clicks.at(-1) > 450) stage.clicks.length = 0;
          stage.clicks.push(now);
          if (stage.clicks.length < 4) { updateSprite(); return; }
          stage.clicks.length = 0;
          stage.reaction = { key: 'tickle', mode: 'once', fresh: true };
          activeSprite = null;
          updateSprite();
          showSignboard('tickle', now);
        }, 'mascot', mascotCleanup.signal);
        mascotButton.dataset.cdxAgyMascot = name;
        mascotButton.setAttribute('aria-label', name === 'crab' ? t('小螃蟹 Clawd', 'Clawd') : t('敲键猫', 'Bongo Cat'));
        mascotViewport = element('span', 'mascot-viewport');
        mascotViewport.setAttribute('aria-hidden', 'true');
        mascotImage = element('img');
        mascotImage.alt = '';
        mascotImage.draggable = false;
        mascotViewport.append(mascotImage);
        mascotButton.append(mascotViewport);
        mascot.append(mascotButton);
        mascotAnchor.append(mascot);
      }
      mascot.toggleAttribute('data-cdx-agy-mascot-avoid-quota', Boolean(composerRoot.closest('[data-home-feed-composer]')));
      if (config.focusMode || config.crabSignboard === 'off' || document.querySelector(approvalSelector)) closeSignboard();
      updateSprite();
    }

    listen(document, 'input', event => {
      if (event.target !== editor && !editor?.contains(event.target)) return;
      lastTyping = Date.now();
      if (stage) wakeMascot(stage, lastTyping);
      renderCost();
      updateSprite();
    }, { capture: true });
    listen(document, 'visibilitychange', () => document.hidden ? stopAnimation() : updateSprite());
    listen(reducedMotion, 'change', updateSprite);

    function refresh(layout, nextConfig, { transcriptDirty = true } = {}) {
      const threadChanged = thread !== layout.thread;
      const refreshTranscript = transcriptDirty || threadChanged || transcript !== layout.transcript ||
        config.artifactDrawer !== nextConfig.artifactDrawer || config.toolFocusCollapse !== nextConfig.toolFocusCollapse ||
        config.historyNavigation !== nextConfig.historyNavigation;
      if (config.crabSignboard !== nextConfig.crabSignboard) closeSignboard();
      config = nextConfig;
      if (threadChanged) {
        closeArtifact(false);
        selected = null;
        lastJump = null;
        if (mascotName === 'crab') saveSignState(focus.countCrabSignboardSession(signState, Date.now()));
      }
      transcript = layout.transcript;
      thread = layout.thread;
      composerRoot = layout.footer?.closest('[data-codex-composer-root]');
      const nextEditor = [...composerRoot?.querySelectorAll(editorSelector) ?? []].find(node => node.getClientRects().length &&
        (node.checkVisibility?.({ visibilityProperty: true }) ?? true));
      if (editor !== nextEditor) { costFolded = false; lastDraft = undefined; }
      editor = nextEditor;
      composer = editor?.closest('[data-composer-body]') ?? composerRoot;
      const nextActivity = mascotActivity(composerRoot, transcript);
      if (threadChanged && stage) { stage = mascotCore.freshStage(Date.now()); activeSprite = null; }
      if (!threadChanged && stage && attentionNeeded(activity, nextActivity)) mascotCore.takeMoment(stage, 'attention', Date.now());
      activity = nextActivity;
      if (refreshTranscript) {
        refreshArtifacts();
        refreshTools();
        renderRail();
      }
      renderCost();
      renderSpikeGuard();
      refreshMascot();
    }

    function onKey(event, nextConfig = config) {
      if (event.defaultPrevented || event.isComposing || event.repeat) return false;
      if (event.key === 'Escape' && drawer) return closeArtifact();
      if (!nextConfig.shortcuts || !event.altKey || event.ctrlKey || event.metaKey || adapter.reservedShortcut(event, document)) return false;
      const target = event.composedPath?.()[0] ?? event.target;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"], [role="menu"], [role="listbox"]')) return false;
      if (event.shiftKey && event.code === 'KeyA' && nextConfig.artifactShortcut !== false && nextConfig.artifactDrawer) {
        return drawer ? closeArtifact() : openArtifact();
      }
      if (!event.shiftKey && nextConfig.historyShortcut !== false && nextConfig.historyNavigation) {
        if (event.code === 'ArrowUp') return jumpRelative(-1);
        if (event.code === 'ArrowDown') return jumpRelative(1);
      }
      return false;
    }

    function dispose() {
      cleanup.abort();
      closeArtifact(false);
      config = {};
      for (const [block, decoration] of codeDecorations) removeCodeDecoration(block, decoration);
      for (const toggle of autofolded) {
        if (toggle.isConnected && !toggleExpanded(toggle) && !toggle.closest(approvalSelector)) toggleTool(toggle);
      }
      autofolded.clear();
      rail.remove();
      cost.remove();
      spikeBar.remove();
      removeMascot();
      style.remove();
    }

    return { refresh, updateTelemetry, onKey, dispose, openArtifact, closeArtifact };
  }

  return { createEcosystem, codeArtifact, previewMarkup, mascotActivity, attentionNeeded, wakeMascot, detectTokenSpike, formatCompactTokens };
});
