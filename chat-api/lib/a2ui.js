// Pure browser + Node ESM A2UI v1.0 protocol helpers, validation, and portfolio surface builders.

export const A2UI_VERSION = '1.0';
export const BASIC_CATALOG_ID = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';

export const ALLOWED_COMPONENT_TYPES = new Set([
  'Column',
  'Row',
  'Card',
  'List',
  'Tabs',
  'Divider',
  'Text',
  'Button',
  'TextField',
  'CheckBox',
  'ChoicePicker'
]);

const MESSAGE_KEYS = ['createSurface', 'updateComponents', 'updateDataModel', 'deleteSurface'];
const ALLOWED_LLM_COMPONENTS = new Set([
  'Card',
  'Column',
  'Row',
  'List',
  'Tabs',
  'Divider',
  'Text',
  'Button',
  'ChoicePicker'
]);
const ALLOWED_LLM_EVENTS = new Set(['ask_question', 'open_message_composer']);
const VALID_COMPONENT_ID_RE = /^[\p{XID_Start}_][\p{XID_Continue}]*$/u;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_URL_PROTOCOLS = new Set(['https:', 'mailto:']);

let surfaceSeq = 0;

export function isValidComponentId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 120 && VALID_COMPONENT_ID_RE.test(id);
}

export function toComponentId(raw, prefix = 'c') {
  const cleaned = String(raw ?? '')
    .replace(/[^\p{XID_Continue}]+/gu, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return `${prefix}_item`;
  return isValidComponentId(cleaned) ? cleaned : `${prefix}_${cleaned}`;
}

export function makeSurfaceId(prefix = 's', slug = 'card') {
  surfaceSeq = (surfaceSeq + 1) % 1_000_000;
  const cleanPrefix = toComponentId(prefix, 's');
  const cleanSlug = toComponentId(slug, 'card');
  return `${cleanPrefix}_${cleanSlug}_${surfaceSeq}`;
}

export function sanitizeActionUrl(rawUrl) {
  const stripped = String(rawUrl ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!stripped || stripped.startsWith('//')) return null;
  try {
    const parsed = new URL(stripped);
    if (!ALLOWED_URL_PROTOCOLS.has(parsed.protocol)) return null;
    if (parsed.protocol === 'https:' && !parsed.hostname) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function parseJsonPointer(pointer) {
  if (pointer === '' || pointer === '/') return [];
  if (typeof pointer !== 'string' || !pointer.startsWith('/')) return null;
  return pointer
    .slice(1)
    .split('/')
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
}

export function getByPointer(root, pointer) {
  const parts = parseJsonPointer(pointer);
  if (!parts) return undefined;
  let cur = root;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object' || FORBIDDEN_KEYS.has(part)) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(part);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return undefined;
      cur = cur[idx];
    } else {
      cur = Object.hasOwn(cur, part) ? cur[part] : undefined;
    }
  }
  return cur;
}

export function setByPointer(root, pointer, value) {
  const parts = parseJsonPointer(pointer);
  if (!parts) return root;
  if (parts.length === 0) {
    return value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {};
  }

  const base = root && typeof root === 'object' && !Array.isArray(root) ? root : {};
  let cur = base;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (FORBIDDEN_KEYS.has(key)) return base;
    if (!cur[key] || typeof cur[key] !== 'object') {
      cur[key] = {};
    }
    cur = cur[key];
  }

  const leaf = parts[parts.length - 1];
  if (FORBIDDEN_KEYS.has(leaf)) return base;
  if (value === null) {
    delete cur[leaf];
  } else {
    cur[leaf] = value;
  }
  return base;
}

export function resolveDynamicValue(val, dataModel) {
  if (val == null || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map((item) => resolveDynamicValue(item, dataModel));

  if (typeof val['@path'] === 'string') {
    const resolved = getByPointer(dataModel, val['@path']);
    return resolved === undefined ? '' : resolved;
  }

  if (val['@call'] === 'required') {
    const target = resolveDynamicValue(val.args?.value, dataModel);
    if (typeof target === 'string') return target.trim().length > 0;
    if (Array.isArray(target)) return target.length > 0;
    return target !== null && target !== undefined && target !== false;
  }

  if (val['@call'] === 'length') {
    const target = resolveDynamicValue(val.args?.value, dataModel);
    const len = typeof target === 'string' || Array.isArray(target) ? target.length : 0;
    const min = typeof val.args?.min === 'number' ? val.args.min : 0;
    const max = typeof val.args?.max === 'number' ? val.args.max : Infinity;
    return len >= min && len <= max;
  }

  return val;
}

export function resolveActionContext(context, dataModel) {
  if (!context || typeof context !== 'object' || Array.isArray(context)) return {};
  const resolved = {};
  for (const [key, value] of Object.entries(context)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    resolved[key] = resolveDynamicValue(value, dataModel);
  }
  return resolved;
}

function validateComponent(comp) {
  if (!comp || typeof comp !== 'object' || Array.isArray(comp)) {
    return 'Component must be an object.';
  }
  if (!isValidComponentId(comp.id)) {
    return `Invalid component id: ${String(comp.id)}`;
  }
  if (typeof comp.component !== 'string' || !ALLOWED_COMPONENT_TYPES.has(comp.component)) {
    return `Unsupported component type: ${String(comp.component)}`;
  }
  if (comp.action?.functionCall?.['@call'] === 'openUrl') {
    const rawUrl = comp.action.functionCall.args?.url;
    if (typeof rawUrl === 'string' && !sanitizeActionUrl(rawUrl)) {
      return `Disallowed openUrl target: ${rawUrl}`;
    }
  }
  return null;
}

export function validateA2uiMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return 'A2UI message must be a JSON object.';
  }
  if (msg.version !== A2UI_VERSION) {
    return `Unsupported A2UI version: ${String(msg.version)}`;
  }

  const presentKeys = MESSAGE_KEYS.filter((k) => Object.hasOwn(msg, k));
  if (presentKeys.length !== 1) {
    return 'A2UI envelope must contain exactly one message key.';
  }

  const kind = presentKeys[0];
  const body = msg[kind];
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return `${kind} payload must be an object.`;
  }
  if (typeof body.surfaceId !== 'string' || !body.surfaceId.trim()) {
    return `${kind}.surfaceId is required.`;
  }

  if (kind === 'createSurface') {
    if (body.components !== undefined) {
      if (!Array.isArray(body.components)) return 'createSurface.components must be an array.';
      const seen = new Set();
      let hasRoot = false;
      for (const comp of body.components) {
        const err = validateComponent(comp);
        if (err) return err;
        if (seen.has(comp.id)) return `Duplicate component id: ${comp.id}`;
        seen.add(comp.id);
        if (comp.id === 'root') hasRoot = true;
      }
      if (body.components.length > 0 && !hasRoot) {
        return 'createSurface.components must include id="root".';
      }
    }
  } else if (kind === 'updateComponents') {
    if (!Array.isArray(body.components) || body.components.length === 0) {
      return 'updateComponents.components must be a non-empty array.';
    }
    for (const comp of body.components) {
      const err = validateComponent(comp);
      if (err) return err;
    }
  } else if (kind === 'updateDataModel') {
    if (!Object.hasOwn(body, 'value') || body.value === undefined) {
      return 'updateDataModel.value is required in v1.0.';
    }
    if (body.path !== undefined && parseJsonPointer(body.path) === null) {
      return `Invalid JSON Pointer path: ${String(body.path)}`;
    }
  }

  return null;
}

export function validateA2uiMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { valid: false, error: 'A2UI payload must be a non-empty message array.' };
  }
  if (messages.length > 16) {
    return { valid: false, error: 'Too many A2UI messages in a single turn.' };
  }
  for (const msg of messages) {
    const err = validateA2uiMessage(msg);
    if (err) return { valid: false, error: err };
  }
  return { valid: true, messages };
}

function normalizeLlmComponentIds(components) {
  if (!Array.isArray(components)) return components;
  const idMap = new Map();
  for (const comp of components) {
    if (comp && typeof comp === 'object' && typeof comp.id === 'string' && comp.id.trim()) {
      const rawId = comp.id.trim();
      const safeId = rawId === 'root' ? 'root' : toComponentId(rawId, 'c');
      idMap.set(rawId, safeId);
    }
  }
  const remap = (ref) => (typeof ref === 'string' && idMap.has(ref.trim()) ? idMap.get(ref.trim()) : ref);

  return components.map((comp) => {
    if (!comp || typeof comp !== 'object') return comp;
    const next = { ...comp, id: remap(comp.id) };
    if (typeof next.child === 'string') next.child = remap(next.child);
    if (Array.isArray(next.children)) next.children = next.children.map(remap);
    if (Array.isArray(next.tabs)) {
      next.tabs = next.tabs.map((tab) =>
        tab && typeof tab === 'object' ? { ...tab, child: remap(tab.child) } : tab
      );
    }
    return next;
  });
}

function normalizeLlmMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return msg;
  const out = { ...msg, version: A2UI_VERSION };
  if (out.createSurface && typeof out.createSurface === 'object') {
    out.createSurface = {
      catalogId: BASIC_CATALOG_ID,
      ...out.createSurface,
      ...(Array.isArray(out.createSurface.components)
        ? { components: normalizeLlmComponentIds(out.createSurface.components) }
        : {})
    };
  }
  if (out.updateComponents && typeof out.updateComponents === 'object' && Array.isArray(out.updateComponents.components)) {
    out.updateComponents = {
      ...out.updateComponents,
      components: normalizeLlmComponentIds(out.updateComponents.components)
    };
  }
  return out;
}

function validateLlmConstraints(messages, isAllowedUrl) {
  for (const msg of messages) {
    const body = msg.createSurface ?? msg.updateComponents;
    if (!body) return 'LLM A2UI messages must create or update components.';
    const dataModel = msg.createSurface?.dataModel ?? {};
    const components = Array.isArray(body.components) ? body.components : [];
    const byId = new Set(components.map((c) => c.id));

    for (const comp of components) {
      if (!ALLOWED_LLM_COMPONENTS.has(comp.component)) {
        return `Component not allowed in LLM output: ${comp.component}`;
      }
      if (comp.component === 'Tabs') {
        if (!Array.isArray(comp.tabs) || comp.tabs.length === 0) {
          return 'Tabs requires at least one tab.';
        }
        for (const tab of comp.tabs) {
          if (!tab || typeof tab.child !== 'string' || !byId.has(tab.child)) {
            return 'Tabs entry references missing child.';
          }
        }
      }
      if (comp.action?.functionCall) {
        if (comp.action.functionCall['@call'] !== 'openUrl') {
          return 'Unsupported functionCall in LLM output.';
        }
        const resolvedUrl = resolveDynamicValue(comp.action.functionCall.args?.url, dataModel);
        const safeUrl = sanitizeActionUrl(resolvedUrl);
        if (!safeUrl || (isAllowedUrl && !isAllowedUrl(safeUrl))) {
          return `URL not allowlisted in LLM output: ${String(resolvedUrl)}`;
        }
      }
      if (comp.action?.event) {
        if (!ALLOWED_LLM_EVENTS.has(comp.action.event.name)) {
          return `Disallowed event name in LLM output: ${String(comp.action.event.name)}`;
        }
      }
    }
  }
  return null;
}

export function parseOptionalA2uiMarker(rawMarker, { isAllowedUrl } = {}) {
  let raw = String(rawMarker ?? '').trim();
  if (!raw) return null;
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    const parsed = JSON.parse(raw);
    const list = (Array.isArray(parsed) ? parsed : [parsed]).map(normalizeLlmMessage);
    const checked = validateA2uiMessages(list);
    if (!checked.valid) return null;
    if (validateLlmConstraints(checked.messages, isAllowedUrl)) return null;
    return checked.messages;
  } catch {
    return null;
  }
}

export function extractA2uiFromMarkerBuffer(markerBuffer, options = {}) {
  const text = String(markerBuffer ?? '');
  const match = text.match(/\[\[\s*A2UI\s*:\s*(?:```(?:json)?\s*)?/i);
  if (!match || match.index === undefined) return null;

  let i = match.index + match[0].length;
  while (i < text.length && /\s/.test(text[i])) i++;
  const first = text[i];
  if (first !== '[' && first !== '{') return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;

  for (let pos = i; pos < text.length; pos++) {
    const ch = text[pos];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '[' || ch === '{') {
      depth++;
    } else if (ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) {
        end = pos + 1;
        break;
      }
    }
  }

  if (end === -1) return null;
  const trailing = text.slice(end);
  if (!/^\s*(?:```\s*)?\]\]/.test(trailing)) return null;

  return parseOptionalA2uiMarker(text.slice(i, end), options);
}

export function retargetA2uiSurfaceIds(messages, suffix) {
  if (!Array.isArray(messages) || !messages.length) return [];
  const cleanSuffix = toComponentId(suffix || `${Date.now()}`, 'turn');
  const idMap = new Map();

  const mapSurfaceId = (id) => {
    if (!idMap.has(id)) {
      idMap.set(id, `${id}_${cleanSuffix}`);
    }
    return idMap.get(id);
  };

  return messages.map((msg) => {
    for (const key of MESSAGE_KEYS) {
      if (Object.hasOwn(msg, key)) {
        return {
          ...msg,
          [key]: {
            ...msg[key],
            surfaceId: mapSurfaceId(msg[key].surfaceId)
          }
        };
      }
    }
    return msg;
  });
}

export function collectOpenUrls(messages) {
  const urls = new Set();
  if (!Array.isArray(messages)) return urls;

  for (const msg of messages) {
    const body = msg?.createSurface ?? msg?.updateComponents;
    const components = Array.isArray(body?.components) ? body.components : [];
    const dataModel = msg?.createSurface?.dataModel ?? {};
    for (const comp of components) {
      if (comp?.action?.functionCall?.['@call'] === 'openUrl') {
        const resolved = resolveDynamicValue(comp.action.functionCall.args?.url, dataModel);
        const safe = sanitizeActionUrl(resolved);
        if (safe) urls.add(safe);
      }
    }
  }
  return urls;
}

function makeOpenUrlButton(id, label, url, variant = 'default') {
  const labelId = `${id}_label`;
  return [
    {
      id,
      component: 'Button',
      child: labelId,
      variant,
      action: {
        functionCall: {
          '@call': 'openUrl',
          args: { url }
        }
      }
    },
    {
      id: labelId,
      component: 'Text',
      text: `${label} ↗`
    }
  ];
}

function makeEventButton(id, label, eventName, { variant = 'default', userMessage, context = {} } = {}) {
  const labelId = `${id}_label`;
  return [
    {
      id,
      component: 'Button',
      child: labelId,
      variant,
      action: {
        event: {
          name: eventName,
          ...(userMessage ? { userMessage } : {}),
          context
        }
      }
    },
    {
      id: labelId,
      component: 'Text',
      text: label
    }
  ];
}

export function buildContactSurface({
  surfaceId = makeSurfaceId('contact', 'card'),
  mode = 'offer',
  draft = '',
  sender = '',
  contactDoc = null
} = {}) {
  if (mode === 'compose') {
    const components = [
      { id: 'root', component: 'Card', child: 'compose_col' },
      {
        id: 'compose_col',
        component: 'Column',
        children: ['compose_heading', 'field_message', 'field_sender', 'compose_actions']
      },
      {
        id: 'compose_heading',
        component: 'Text',
        variant: 'caption',
        text: 'Direct message to Atul'
      },
      {
        id: 'field_message',
        component: 'TextField',
        label: 'Message',
        placeholder: 'Write your message for Atul...',
        variant: 'longText',
        value: { '@path': '/message' },
        checks: [
          {
            condition: { '@call': 'length', args: { value: { '@path': '/message' }, min: 2, max: 1000 } },
            message: 'Please write at least 2 characters.'
          }
        ]
      },
      {
        id: 'field_sender',
        component: 'TextField',
        label: 'Your name & reply contact',
        placeholder: 'Name (and optional email or @handle)',
        variant: 'shortText',
        value: { '@path': '/sender' },
        checks: [
          {
            condition: { '@call': 'required', args: { value: { '@path': '/sender' } } },
            message: 'Please share your name or handle so Atul knows who reached out.'
          }
        ]
      },
      {
        id: 'compose_actions',
        component: 'Row',
        justify: 'start',
        children: ['btn_send', 'btn_cancel']
      },
      ...makeEventButton('btn_send', 'Send message', 'send_direct_message', {
        variant: 'primary',
        userMessage: 'Send message to Atul',
        context: {
          message: { '@path': '/message' },
          sender: { '@path': '/sender' }
        }
      }),
      ...makeEventButton('btn_cancel', 'Cancel', 'cancel_message_composer', {
        variant: 'borderless',
        userMessage: 'Cancel'
      })
    ];

    return [
      {
        version: A2UI_VERSION,
        createSurface: {
          surfaceId,
          catalogId: BASIC_CATALOG_ID,
          sendDataModel: false,
          components,
          dataModel: {
            message: String(draft ?? ''),
            sender: String(sender ?? '')
          }
        }
      }
    ];
  }

  const links = Array.isArray(contactDoc?.links)
    ? contactDoc.links
    : [
        { title: 'Email', url: 'mailto:hello@atulk.me' },
        { title: 'GitHub', url: 'https://github.com/0atxl' },
        { title: 'LinkedIn', url: 'https://linkedin.com/in/0atxl' },
        { title: 'X', url: 'https://x.com/0atxl' }
      ];

  const components = [
    { id: 'root', component: 'Card', child: 'contact_col' },
    {
      id: 'contact_col',
      component: 'Column',
      children: ['contact_links', 'contact_divider', 'btn_compose']
    }
  ];

  const linkIds = [];
  links.forEach((link, idx) => {
    const safeUrl = sanitizeActionUrl(link?.url);
    if (!safeUrl || !link?.title) return;
    const btnId = toComponentId(`contact_link_${idx}`);
    linkIds.push(btnId);
    components.push(...makeOpenUrlButton(btnId, link.title, safeUrl, 'default'));
  });

  components.splice(2, 0, {
    id: 'contact_links',
    component: 'Row',
    justify: 'start',
    children: linkIds
  });
  components.push({ id: 'contact_divider', component: 'Divider', axis: 'horizontal' });
  components.push(
    ...makeEventButton('btn_compose', 'Message Atul directly', 'open_message_composer', {
      variant: 'primary',
      userMessage: 'Message Atul directly'
    })
  );

  return [
    {
      version: A2UI_VERSION,
      createSurface: {
        surfaceId,
        catalogId: BASIC_CATALOG_ID,
        sendDataModel: false,
        components
      }
    }
  ];
}

export function buildMessageStatusUpdate({
  surfaceId,
  status = 'sent',
  message = '',
  sender = '',
  errorText = ''
}) {
  if (status === 'sending') {
    return [
      {
        version: A2UI_VERSION,
        updateComponents: {
          surfaceId,
          components: [
            { id: 'root', component: 'Card', child: 'sending_text' },
            { id: 'sending_text', component: 'Text', variant: 'caption', text: 'Sending message to Atul...' }
          ]
        }
      }
    ];
  }

  if (status === 'cancelled') {
    return [
      {
        version: A2UI_VERSION,
        updateComponents: {
          surfaceId,
          components: [
            { id: 'root', component: 'Card', child: 'cancelled_text' },
            { id: 'cancelled_text', component: 'Text', variant: 'caption', text: 'Message cancelled.' }
          ]
        }
      }
    ];
  }

  if (status === 'error') {
    return [
      {
        version: A2UI_VERSION,
        updateComponents: {
          surfaceId,
          components: [
            { id: 'root', component: 'Card', child: 'err_col' },
            {
              id: 'err_col',
              component: 'Column',
              children: ['err_title', 'err_actions']
            },
            {
              id: 'err_title',
              component: 'Text',
              variant: 'body',
              text: errorText || 'Couldn’t deliver your message right now. You can email hello@atulk.me instead.'
            },
            {
              id: 'err_actions',
              component: 'Row',
              children: ['btn_retry_compose', 'btn_fallback_email']
            },
            ...makeEventButton('btn_retry_compose', 'Edit & retry', 'open_message_composer', {
              variant: 'default',
              userMessage: 'Edit draft',
              context: { message, sender }
            }),
            ...makeOpenUrlButton('btn_fallback_email', 'Email', 'mailto:hello@atulk.me', 'borderless')
          ]
        }
      }
    ];
  }

  return [
    {
      version: A2UI_VERSION,
      updateComponents: {
        surfaceId,
        components: [
          { id: 'root', component: 'Card', child: 'sent_col' },
          {
            id: 'sent_col',
            component: 'Column',
            children: ['sent_status', 'sent_sender', 'sent_body']
          },
          {
            id: 'sent_status',
            component: 'Text',
            variant: 'h5',
            text: 'Sent — Atul will see your message shortly.'
          },
          {
            id: 'sent_sender',
            component: 'Text',
            variant: 'caption',
            text: { '@path': '/senderLabel' }
          },
          {
            id: 'sent_body',
            component: 'Text',
            variant: 'body',
            text: { '@path': '/messagePreview' }
          }
        ]
      }
    },
    {
      version: A2UI_VERSION,
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          senderLabel: sender ? `From: ${sender}` : '',
          messagePreview: message.length > 220 ? `${message.slice(0, 220).trim()}…` : message
        }
      }
    }
  ];
}

export function buildProjectsOverviewSurface({
  surfaceId = makeSurfaceId('projects', 'picker'),
  projects = []
} = {}) {
  if (!projects.length) return [];

  const btnIds = [];
  const components = [
    { id: 'root', component: 'Card', child: 'projects_col' },
    {
      id: 'projects_col',
      component: 'Column',
      children: ['projects_caption', 'projects_row']
    },
    {
      id: 'projects_caption',
      component: 'Text',
      variant: 'caption',
      text: 'Explore a project'
    },
    {
      id: 'projects_row',
      component: 'Row',
      justify: 'start',
      children: btnIds
    }
  ];

  for (const project of projects) {
    const btnId = toComponentId(`proj_btn_${project.id}`);
    btnIds.push(btnId);
    components.push(
      ...makeEventButton(btnId, project.title, 'ask_question', {
        variant: 'default',
        userMessage: `Tell me about ${project.title}`,
        context: {
          projectId: project.id,
          question: `How does ${project.title} work?`
        }
      })
    );
  }

  return [
    {
      version: A2UI_VERSION,
      createSurface: {
        surfaceId,
        catalogId: BASIC_CATALOG_ID,
        sendDataModel: false,
        components
      }
    }
  ];
}

function formatRepoMetaLine(repoMeta) {
  if (!repoMeta || typeof repoMeta !== 'object') return '';
  const parts = [];
  if (repoMeta.language) parts.push(repoMeta.language);
  if (repoMeta.license && repoMeta.license !== 'Not specified') parts.push(repoMeta.license);
  if (typeof repoMeta.stars === 'number' && repoMeta.stars > 0) parts.push(`${repoMeta.stars}★`);
  if (repoMeta.lastPush) parts.push(`pushed ${repoMeta.lastPush}`);
  return parts.join(' · ');
}

function buildSingleProjectComponents(prefix, note, repoMeta) {
  const safePrefix = toComponentId(prefix, 'p');
  const titleId = `${safePrefix}_title`;
  const summaryId = `${safePrefix}_summary`;
  const metaId = `${safePrefix}_meta`;
  const actionsId = `${safePrefix}_actions`;

  const metaLine = formatRepoMetaLine(repoMeta);
  const children = [titleId];
  const components = [
    { id: titleId, component: 'Text', variant: 'h5', text: note.title }
  ];

  if (metaLine) {
    children.push(metaId);
    components.push({ id: metaId, component: 'Text', variant: 'caption', text: metaLine });
  } else if (note.summary) {
    children.push(summaryId);
    components.push({ id: summaryId, component: 'Text', variant: 'caption', text: note.summary });
  }

  const actionIds = [];
  const demoUrl = sanitizeActionUrl(note.url);
  if (demoUrl) {
    const demoBtnId = `${safePrefix}_demo`;
    actionIds.push(demoBtnId);
    components.push(...makeOpenUrlButton(demoBtnId, 'Demo', demoUrl, 'default'));
  }

  const repoUrl = sanitizeActionUrl(note.repo);
  if (repoUrl) {
    const repoBtnId = `${safePrefix}_repo`;
    actionIds.push(repoBtnId);
    components.push(...makeOpenUrlButton(repoBtnId, 'GitHub', repoUrl, 'default'));
  }

  if (actionIds.length) {
    children.push(actionsId);
    components.push({
      id: actionsId,
      component: 'Row',
      justify: 'start',
      children: actionIds
    });
  }

  return { children, components };
}

export function buildProjectCardSurface({
  surfaceId,
  note,
  repoMeta = null
} = {}) {
  if (!note) return [];
  const resolvedSurfaceId = surfaceId || makeSurfaceId('project', note.id);
  const { children, components } = buildSingleProjectComponents(`p_${note.id}`, note, repoMeta);

  return [
    {
      version: A2UI_VERSION,
      createSurface: {
        surfaceId: resolvedSurfaceId,
        catalogId: BASIC_CATALOG_ID,
        sendDataModel: false,
        components: [
          { id: 'root', component: 'Card', child: 'project_col' },
          { id: 'project_col', component: 'Column', children },
          ...components
        ]
      }
    }
  ];
}

export function buildComparisonSurface({
  surfaceId = makeSurfaceId('compare', 'projects'),
  notes = [],
  repoMetaByProjectId = null
} = {}) {
  const list = notes.slice(0, 3);
  if (list.length < 2) return [];

  const tabs = [];
  const components = [
    { id: 'root', component: 'Card', child: 'compare_tabs' },
    { id: 'compare_tabs', component: 'Tabs', tabs }
  ];

  for (const note of list) {
    const colId = toComponentId(`tab_${note.id}_col`);
    const { children, components: inner } = buildSingleProjectComponents(
      `tab_${note.id}`,
      note,
      repoMetaByProjectId?.[note.id]
    );
    tabs.push({ title: note.title, child: colId });
    components.push({ id: colId, component: 'Column', children });
    components.push(...inner);
  }

  return [
    {
      version: A2UI_VERSION,
      createSurface: {
        surfaceId,
        catalogId: BASIC_CATALOG_ID,
        sendDataModel: false,
        components
      }
    }
  ];
}

export function buildProfilesSurface({
  surfaceId = makeSurfaceId('profiles', 'links'),
  doc = null
} = {}) {
  const links = Array.isArray(doc?.links) ? doc.links : [];
  if (!links.length) return [];

  const btnIds = [];
  const components = [
    { id: 'root', component: 'Card', child: 'profiles_col' },
    {
      id: 'profiles_col',
      component: 'Column',
      children: ['profiles_caption', 'profiles_row']
    },
    {
      id: 'profiles_caption',
      component: 'Text',
      variant: 'caption',
      text: 'Competitive programming'
    },
    {
      id: 'profiles_row',
      component: 'Row',
      justify: 'start',
      children: btnIds
    }
  ];

  links.forEach((link, idx) => {
    const safeUrl = sanitizeActionUrl(link?.url);
    if (!safeUrl || !link?.title) return;
    const btnId = toComponentId(`profile_${idx}`);
    btnIds.push(btnId);
    components.push(...makeOpenUrlButton(btnId, link.title, safeUrl, 'default'));
  });

  if (!btnIds.length) return [];

  return [
    {
      version: A2UI_VERSION,
      createSurface: {
        surfaceId,
        catalogId: BASIC_CATALOG_ID,
        sendDataModel: false,
        components
      }
    }
  ];
}

export function buildAnswerA2ui({
  sourceIds = [],
  notesById,
  allProjectNotes = [],
  projectIdSet,
  draft = '',
  sender = '',
  action = '',
  repoMetaByProjectId = null,
  surfacePrefix = 's'
} = {}) {
  const ids = Array.isArray(sourceIds) ? sourceIds : [];
  const resolveDoc = (id) => (notesById instanceof Map ? notesById.get(id) : notesById?.[id]);

  if (draft || action === 'start_message') {
    return buildContactSurface({
      surfaceId: makeSurfaceId(surfacePrefix, 'compose'),
      mode: 'compose',
      draft,
      sender,
      contactDoc: resolveDoc('contact')
    });
  }

  const projectDocs = [];
  const seenProjects = new Set();
  for (const id of ids) {
    if (projectIdSet?.has(id) && !seenProjects.has(id)) {
      const doc = resolveDoc(id);
      if (doc) {
        seenProjects.add(id);
        projectDocs.push(doc);
      }
    }
  }

  if (repoMetaByProjectId && typeof repoMetaByProjectId === 'object') {
    for (const id of Object.keys(repoMetaByProjectId)) {
      if (!seenProjects.has(id)) {
        const doc = resolveDoc(id);
        if (doc) {
          seenProjects.add(id);
          projectDocs.push(doc);
        }
      }
    }
  }

  if (action === 'offer_message' || (ids.includes('contact') && projectDocs.length === 0)) {
    return buildContactSurface({
      surfaceId: makeSurfaceId(surfacePrefix, 'contact'),
      mode: 'offer',
      contactDoc: resolveDoc('contact')
    });
  }

  if (ids.includes('projects') && projectDocs.length === 0) {
    return buildProjectsOverviewSurface({
      surfaceId: makeSurfaceId(surfacePrefix, 'projects'),
      projects: allProjectNotes
    });
  }

  if (ids.includes('profiles') && projectDocs.length === 0) {
    return buildProfilesSurface({
      surfaceId: makeSurfaceId(surfacePrefix, 'profiles'),
      doc: resolveDoc('profiles')
    });
  }

  if (projectDocs.length >= 2) {
    return buildComparisonSurface({
      surfaceId: makeSurfaceId(surfacePrefix, 'compare'),
      notes: projectDocs,
      repoMetaByProjectId
    });
  }

  if (projectDocs.length === 1) {
    return buildProjectCardSurface({
      surfaceId: makeSurfaceId(surfacePrefix, projectDocs[0].id),
      note: projectDocs[0],
      repoMeta: repoMetaByProjectId?.[projectDocs[0].id] ?? null
    });
  }

  return undefined;
}
