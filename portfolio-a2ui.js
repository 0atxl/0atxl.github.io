import {
  resolveActionContext,
  resolveDynamicValue,
  sanitizeActionUrl,
  validateA2uiMessage
} from './chat-api/lib/a2ui.js?v=3';

export function createA2uiProcessor({ onAction } = {}) {
  const surfaces = new Map();
  const containers = new Map();

  function renderSurface(surfaceId) {
    const surface = surfaces.get(surfaceId);
    const host = containers.get(surfaceId);
    if (!surface || !host) return;

    const rootComp = surface.components.get('root');
    if (!rootComp) {
      host.replaceChildren();
      return;
    }

    const visited = new Set();

    const renderNode = (compId) => {
      if (!compId || visited.has(compId)) return null;
      const comp = surface.components.get(compId);
      if (!comp) return null;
      visited.add(compId);

      try {
        switch (comp.component) {
          case 'Card': {
            const card = document.createElement('div');
            card.className = 'a2ui-card';
            const childEl = renderNode(comp.child);
            if (childEl) card.append(childEl);
            return card;
          }

          case 'Column':
          case 'Row':
          case 'List': {
            const el = document.createElement('div');
            el.className =
              comp.component === 'Row'
                ? 'a2ui-row'
                : comp.component === 'List'
                  ? 'a2ui-list'
                  : 'a2ui-column';
            if (comp.justify) el.dataset.justify = String(comp.justify);
            if (comp.align) el.dataset.align = String(comp.align);
            if (comp.direction) el.dataset.direction = String(comp.direction);
            for (const childId of Array.isArray(comp.children) ? comp.children : []) {
              const childEl = renderNode(childId);
              if (childEl) el.append(childEl);
            }
            return el;
          }

          case 'Divider': {
            const hr = document.createElement('hr');
            hr.className = 'a2ui-divider';
            if (comp.axis === 'vertical') hr.dataset.axis = 'vertical';
            return hr;
          }

          case 'Tabs': {
            const tabs = Array.isArray(comp.tabs) ? comp.tabs : [];
            if (!tabs.length) return null;

            const wrap = document.createElement('div');
            wrap.className = 'a2ui-tabs';

            const currentIdx = Math.min(
              Math.max(0, surface.tabSelection.get(comp.id) ?? 0),
              tabs.length - 1
            );

            const tablist = document.createElement('div');
            tablist.className = 'a2ui-tablist';
            tablist.setAttribute('role', 'tablist');

            const panel = document.createElement('div');
            panel.className = 'a2ui-tabpanel';
            panel.setAttribute('role', 'tabpanel');

            tabs.forEach((tab, idx) => {
              const titleText = String(resolveDynamicValue(tab.title, surface.dataModel) ?? '');
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'a2ui-tab';
              btn.setAttribute('role', 'tab');
              btn.setAttribute('aria-selected', String(idx === currentIdx));
              btn.textContent = titleText;
              btn.addEventListener('click', () => {
                surface.tabSelection.set(comp.id, idx);
                renderSurface(surfaceId);
              });
              tablist.append(btn);
            });

            const activeChild = renderNode(tabs[currentIdx]?.child);
            if (activeChild) panel.append(activeChild);
            wrap.append(tablist, panel);
            return wrap;
          }

          case 'Text': {
            const resolved = String(resolveDynamicValue(comp.text, surface.dataModel) ?? '').trim();
            if (!resolved) return null;
            const p = document.createElement('p');
            const variant = comp.variant || 'body';
            p.className = `a2ui-text a2ui-text-${variant}`;
            p.textContent = resolved;
            return p;
          }

          case 'Button': {
            const variant = comp.variant || 'default';
            const fnCall = comp.action?.functionCall;

            if (fnCall?.['@call'] === 'openUrl') {
              const resolvedUrl = resolveDynamicValue(fnCall.args?.url, surface.dataModel);
              const safeUrl = sanitizeActionUrl(resolvedUrl);
              if (!safeUrl) return null;
              const link = document.createElement('a');
              link.className = `a2ui-btn a2ui-btn-${variant}`;
              link.href = safeUrl;
              link.rel = 'noopener noreferrer';
              if (safeUrl.startsWith('https://')) link.target = '_blank';
              const childEl = renderNode(comp.child);
              if (childEl) {
                link.append(childEl);
              } else {
                link.textContent = safeUrl;
              }
              return link;
            }

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `a2ui-btn a2ui-btn-${variant}`;
            const childEl = renderNode(comp.child);
            if (childEl) btn.append(childEl);

            btn.addEventListener('click', () => {
              const ev = comp.action?.event;
              if (!ev?.name) return;
              const resolvedUserMsg = ev.userMessage
                ? String(resolveDynamicValue(ev.userMessage, surface.dataModel) ?? '').trim()
                : '';
              const context = resolveActionContext(ev.context, surface.dataModel);
              onAction?.({
                version: '1.0',
                action: {
                  name: ev.name,
                  surfaceId,
                  sourceComponentId: comp.id,
                  timestamp: new Date().toISOString(),
                  ...(resolvedUserMsg ? { userMessage: resolvedUserMsg } : {}),
                  context
                }
              });
            });
            return btn;
          }

          default:
            return null;
        }
      } finally {
        visited.delete(compId);
      }
    };

    const rendered = renderNode('root');
    host.replaceChildren();
    if (rendered) host.append(rendered);
  }

  function processMessages(messages) {
    if (!Array.isArray(messages)) return [];
    const createdSurfaceIds = [];

    for (const msg of messages) {
      if (validateA2uiMessage(msg)) continue;

      if (msg.createSurface) {
        const { surfaceId, catalogId, dataModel, components } = msg.createSurface;
        if (surfaces.has(surfaceId)) continue;
        const surface = {
          id: surfaceId,
          catalogId: catalogId || '',
          dataModel: dataModel && typeof dataModel === 'object' ? structuredClone(dataModel) : {},
          components: new Map(),
          tabSelection: new Map()
        };
        if (Array.isArray(components)) {
          for (const comp of components) {
            surface.components.set(comp.id, comp);
          }
        }
        surfaces.set(surfaceId, surface);
        createdSurfaceIds.push(surfaceId);
        renderSurface(surfaceId);
      } else if (msg.updateComponents) {
        const { surfaceId, components } = msg.updateComponents;
        const surface = surfaces.get(surfaceId);
        if (!surface) continue;
        for (const comp of components) {
          surface.components.set(comp.id, comp);
        }
        renderSurface(surfaceId);
      } else if (msg.deleteSurface) {
        const { surfaceId } = msg.deleteSurface;
        surfaces.delete(surfaceId);
        const host = containers.get(surfaceId);
        if (host) {
          host.remove();
          containers.delete(surfaceId);
        }
      }
    }

    return createdSurfaceIds;
  }

  function mountSurface(surfaceId, host) {
    if (!surfaces.has(surfaceId) || !host) return;
    containers.set(surfaceId, host);
    renderSurface(surfaceId);
  }

  function clear() {
    surfaces.clear();
    containers.clear();
  }

  return {
    processMessages,
    mountSurface,
    clear
  };
}
