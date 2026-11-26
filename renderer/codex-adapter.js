(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.__codexAgyAdapter = factory();
})(globalThis, function () {
  const transcript = '[data-thread-find-target][data-rail-chat-transcript]';
  const approval = '[data-codex-approval-surface]';
  const composer = '[data-codex-composer-root]';
  const identity = '[data-above-composer-conversation-id]';
  const footer = '[data-composer-footer-responsive]';
  const reserved = '.monaco-editor, .cm-editor, .code-editor, [data-code-editor], [data-code-block-source], [contenteditable="true"], input, textarea, select, [role="menu"], [role="listbox"]';
  const rowSelector = '[data-app-action-sidebar-thread-row]';
  const nativeThreadButton = '[data-interactive-row-button]:not([disabled])';
  const nativeMenuLabels = new Map([
    ['Switch between Chat and tabs', '在聊天和标签页之间切换'],
  ]);

  function localizeMenus(doc) {
    const changed = new Map();
    const replace = (node, original, localized) => {
      if (original === localized) return;
      changed.set(node, { original, localized });
      node.data = localized;
    };
    return {
      refresh() {
        for (const node of changed.keys()) if (!node.isConnected) changed.delete(node);
        for (const menuItem of doc.querySelectorAll('[role="menu"] [role="menuitem"]')) {
          const text = doc.createTreeWalker(menuItem, 4);
          for (let node = text.nextNode(); node; node = text.nextNode()) {
            const value = node.data.trim();
            const translated = nativeMenuLabels.get(value);
            if (translated && !node.parentElement.closest('kbd,[contenteditable]')) {
              replace(node, node.data, node.data.replace(value, translated));
            }
          }
        }
      },
      dispose() {
        for (const [node, { original, localized }] of changed) if (node.data === localized) node.data = original;
        changed.clear();
      },
    };
  }

  function homeGreeting(page) {
    const region = [...page.querySelectorAll('[class^="Greeting-"], [class*=" Greeting-"]')]
      .find(node => node.getClientRects().length);
    const title = region?.querySelector('[class~="group/title"]')?.parentElement;
    const group = title?.parentElement;
    const icon = group?.firstElementChild;
    if (group?.children.length !== 2 || icon === title || !icon?.querySelector('svg') ||
        group.querySelector('button, input, select, textarea, a, [role="button"]')) return null;
    return { group, title, icon };
  }

  function layout(doc) {
    const visibleFooter = [...doc.querySelectorAll(footer)].find(node => node.getClientRects().length);
    const rail = visibleFooter?.querySelector('[data-composer-trailing-controls]');
    const page = visibleFooter?.closest('[data-app-shell-active-page]') ?? doc;
    const home = visibleFooter?.closest('[data-home-feed-composer]') ?? null;
    const thread = home ? null : page.querySelector(identity)?.getAttribute('data-above-composer-conversation-id') ?? null;
    const transcriptNode = home ? null : page.querySelector(transcript);
    return {
      footer: visibleFooter,
      dock: rail?.firstElementChild ?? visibleFooter,
      transcript: transcriptNode,
      sidebar: doc.querySelector('[data-sidebar-navigation-root]'),
      sidebarShell: doc.querySelector('[data-app-shell-left-panel-appearance]'),
      thread,
      home,
      greeting: home ? homeGreeting(page) : null,
    };
  }

  function nativeUsage(node) {
    const container = node?.closest(composer) ?? node?.closest('[data-composer-layout]') ?? node;
    for (const indicator of container?.querySelectorAll('[data-composer-layout] [role="img"][aria-label], [role="img"][aria-label]') ?? []) {
      const label = indicator.getAttribute('aria-label');
      if (!indicator.getClientRects().length || !/^(Context|上下文)/i.test(label)) continue;
      const raw = label.match(/(\d+(?:[.,]\d+)?)\s*[%％]/)?.[1];
      if (raw != null) return Math.max(0, Math.min(100, Number(raw.replace(',', '.'))));
    }
    return null;
  }

  function reservedShortcut(event, doc) {
    if (!event.altKey || event.ctrlKey || event.metaKey) return false;
    const guarded = event.shiftKey ? event.code === 'KeyA' : ['ArrowUp', 'ArrowDown'].includes(event.code);
    if (!guarded) return false;
    return Boolean(event.target?.closest?.(reserved) || [...doc.querySelectorAll('[role="menu"], [role="listbox"]')]
      .some(node => node.getClientRects().length && (node.checkVisibility?.() ?? true)));
  }

  function containsApproval(node) {
    const turn = node?.closest?.('[data-virtualized-turn], [data-turn-key]') ?? node;
    return Boolean(node?.closest?.(approval) || turn?.matches?.(approval) || turn?.querySelector?.(approval));
  }

  function findThreadButton(sidebar, thread) {
    const rows = [...(sidebar?.querySelectorAll(rowSelector) ?? [])].filter(row => row.getClientRects().length);
    const matchingId = rows.find(row => {
      const id = row.getAttribute('data-app-action-sidebar-thread-id');
      return id === thread.id || id === 'local:' + thread.id;
    });
    if (matchingId) return matchingId.querySelector(nativeThreadButton);
    if (!thread.title) return null;
    const byTitle = rows.filter(row => row.getAttribute('data-app-action-sidebar-thread-title') === thread.title);
    if (byTitle.length !== 1 || byTitle[0].getAttribute('data-app-action-sidebar-thread-id')) return null;
    return byTitle[0].querySelector(nativeThreadButton);
  }

  return { layout, nativeUsage, reservedShortcut, containsApproval, homeGreeting, findThreadButton, localizeMenus };
});
