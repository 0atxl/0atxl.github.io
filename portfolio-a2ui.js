import {
  getByPointer,
  resolveActionContext,
  resolveDynamicValue,
  sanitizeActionUrl,
  setByPointer,
  validateA2uiMessage
} from './chat-api/lib/a2ui.js?v=1';

let fieldUid = 0;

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

          case 'TextField': {
            const field = document.createElement('div');
            field.className = 'a2ui-field';
            field.dataset.componentId = comp.id;

            const id = `a2ui-f-${++fieldUid}`;
            const label = document.createElement('label');
            label.className = 'a2ui-field-label';
            label.htmlFor = id;
            label.textContent = String(resolveDynamicValue(comp.label, surface.dataModel) ?? '');

            const isLong = comp.variant === 'longText';
            const control = document.createElement(isLong ? 'textarea' : 'input');
            control.id = id;
            control.className = isLong ? 'a2ui-input a2ui-textarea' : 'a2ui-input';
            if (isLong) {
              control.rows = 3;
              control.maxLength = 1000;
            } else {
              control.type =
                comp.variant === 'obscured'
                  ? 'password'
                  : comp.variant === 'number'
                    ? 'number'
                    : 'text';
              control.maxLength = 160;
            }
            if (comp.placeholder) {
              control.placeholder = String(resolveDynamicValue(comp.placeholder, surface.dataModel) ?? '');
            }
            control.value = String(resolveDynamicValue(comp.value, surface.dataModel) ?? '');

            const errEl = document.createElement('p');
            errEl.className = 'a2ui-field-error';
            const errMsg = surface.errors.get(comp.id) || '';
            errEl.textContent = errMsg;
            errEl.hidden = !errMsg;

            control.addEventListener('input', () => {
              const path = comp.value?.['@path'];
              if (typeof path === 'string') {
                setByPointer(surface.dataModel, path, control.value);
              }
              if (surface.errors.has(comp.id)) {
                surface.errors.delete(comp.id);
                errEl.textContent = '';
                errEl.hidden = true;
                control.removeAttribute('aria-invalid');
              }
            });

            if (errMsg) control.setAttribute('aria-invalid', 'true');
            field.append(label, control, errEl);
            return field;
          }

          case 'CheckBox': {
            const wrap = document.createElement('label');
            wrap.className = 'a2ui-checkbox';
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.checked = Boolean(resolveDynamicValue(comp.value, surface.dataModel));
            input.addEventListener('change', () => {
              const path = comp.value?.['@path'];
              if (typeof path === 'string') {
                setByPointer(surface.dataModel, path, input.checked);
              }
            });
            const text = document.createElement('span');
            text.textContent = String(resolveDynamicValue(comp.label, surface.dataModel) ?? '');
            wrap.append(input, text);
            return wrap;
          }

          case 'ChoicePicker': {
            const wrap = document.createElement('div');
            wrap.className = 'a2ui-choice-group';
            const options = Array.isArray(comp.options) ? comp.options : [];
            const selected = resolveDynamicValue(comp.value, surface.dataModel);
            for (const opt of options) {
              const optVal = opt?.value ?? opt;
              const optLabel = String(resolveDynamicValue(opt?.label ?? optVal, surface.dataModel) ?? '');
              const chip = document.createElement('button');
              chip.type = 'button';
              chip.className = 'a2ui-btn a2ui-btn-default';
              chip.setAttribute('aria-pressed', String(selected === optVal));
              chip.textContent = optLabel;
              chip.addEventListener('click', () => {
                const path = comp.value?.['@path'];
                if (typeof path === 'string') {
                  setByPointer(surface.dataModel, path, optVal);
                  renderSurface(surfaceId);
                }
              });
              wrap.append(chip);
            }
            return wrap;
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
        const { surfaceId, catalogId, sendDataModel = false, dataModel, components } = msg.createSurface;
        if (surfaces.has(surfaceId)) continue;
        const surface = {
          id: surfaceId,
          catalogId: catalogId || '',
          sendDataModel: Boolean(sendDataModel),
          dataModel: dataModel && typeof dataModel === 'object' ? structuredClone(dataModel) : {},
          components: new Map(),
          errors: new Map(),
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
          surface.errors.delete(comp.id);
        }
        renderSurface(surfaceId);
      } else if (msg.updateDataModel) {
        const { surfaceId, path = '/', value } = msg.updateDataModel;
        const surface = surfaces.get(surfaceId);
        if (!surface) continue;
        surface.dataModel = setByPointer(surface.dataModel, path, value);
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

  function validateSurfaceChecks(surfaceId) {
    const surface = surfaces.get(surfaceId);
    if (!surface) return true;
    const host = containers.get(surfaceId);
    let firstInvalidInput = null;
    let valid = true;

    for (const [compId, comp] of surface.components) {
      if (!Array.isArray(comp.checks) || !comp.checks.length) continue;
      let failedMessage = '';
      for (const check of comp.checks) {
        const passed = Boolean(resolveDynamicValue(check?.condition, surface.dataModel));
        if (!passed) {
          failedMessage = String(check?.message || 'Invalid value.');
          break;
        }
      }

      if (failedMessage) {
        valid = false;
        surface.errors.set(compId, failedMessage);
      } else {
        surface.errors.delete(compId);
      }

      const fieldEl = host?.querySelector(`.a2ui-field[data-component-id="${CSS.escape(compId)}"]`);
      if (fieldEl) {
        const errEl = fieldEl.querySelector('.a2ui-field-error');
        const inputEl = fieldEl.querySelector('.a2ui-input');
        if (errEl) {
          errEl.textContent = failedMessage;
          errEl.hidden = !failedMessage;
        }
        if (inputEl) {
          if (failedMessage) {
            inputEl.setAttribute('aria-invalid', 'true');
            if (!firstInvalidInput) firstInvalidInput = inputEl;
          } else {
            inputEl.removeAttribute('aria-invalid');
          }
        }
      }
    }

    if (firstInvalidInput) {
      firstInvalidInput.focus({ preventScroll: true });
    }
    return valid;
  }

  function getSurfaceDataValue(surfaceId, pointer) {
    const surface = surfaces.get(surfaceId);
    if (!surface) return undefined;
    return getByPointer(surface.dataModel, pointer);
  }

  function hasSurface(surfaceId) {
    return surfaces.has(surfaceId);
  }

  function clear() {
    surfaces.clear();
    containers.clear();
  }

  return {
    processMessages,
    mountSurface,
    validateSurfaceChecks,
    getSurfaceDataValue,
    hasSurface,
    clear
  };
}
