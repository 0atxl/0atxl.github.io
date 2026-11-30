import {
  buildFallbackAnswer,
  matchFastPath,
  normalizeCacheKey,
  starterPrompts
} from './chat-api/lib/knowledge.js?v=11';
import {
  buildContactSurface,
  buildMessageStatusUpdate,
  collectOpenUrls,
  makeSurfaceId,
  retargetA2uiSurfaceIds
} from './chat-api/lib/a2ui.js?v=2';
import { createA2uiProcessor } from './portfolio-a2ui.js?v=2';

const launcher = document.querySelector('#portfolio-chat-launcher');
const panel = document.querySelector('#portfolio-chat');
const close = document.querySelector('#portfolio-chat-close');
const clearBtn = document.querySelector('#portfolio-chat-clear');
const log = document.querySelector('#portfolio-chat-log');
const form = document.querySelector('#portfolio-chat-form');
const questionInput = document.querySelector('#portfolio-chat-question');
const submit = document.querySelector('#portfolio-chat-send');
const status = document.querySelector('#portfolio-chat-status');
const phoneLayout = matchMedia('(max-width: 820px), (max-height: 520px) and (pointer: coarse)');
const visualViewport = window.visualViewport;

const CACHE_PREFIX = 'atulk-chat:v10:';
const CACHE_TTL_MS = 30 * 60 * 1000;
const INTRO_TEXT = 'Ask about a project, my background, or how to reach me.';
const DEFAULT_PLACEHOLDER = 'Ask a question...';
const DEFAULT_MAX_LENGTH = 400;
const YES_REPLY = /^(?:(?:y|yes|yeah|yep|yup)(?:,?\s+(?:please|sure|ok|okay|go ahead))?|sure(?:\s+thing)?|ok|okay|please|go ahead|let'?s do it|do it|send a message|message him|message atul|i(?:'d| would) like to)[.!,\s]*$/i;
const SEND_CONFIRM_REPLY = /^(?:send|send it|send message|confirm)[.!,\s]*$/i;
const NO_REPLY = /^(?:n|no|nah|nope|no thanks|not now|never\s*mind|cancel)[.!,\s]*$/i;
const CANCEL_REPLY = /^(?:cancel|stop|never\s*mind|exit|quit)[.!,\s]*$/i;
const history = [];
let chatOpen = false;
let restingHeight = 0;
let restingWidth = 0;
let suggestionsEl = null;
let activeInlineActionsEl = null;
let clientSurfaceTurn = 0;
const messageFlow = { step: null, message: '', sender: '', fromDraft: false, activeSurfaceId: '' };
const a2ui = createA2uiProcessor({ onAction: handleA2uiAction });

function isScrolledNearEnd() {
  return log.scrollHeight - log.scrollTop - log.clientHeight < 24;
}

function fitPhoneChat() {
  if (panel.hidden || !phoneLayout.matches) return;

  // Mobile keyboards can resize the visual viewport without moving fixed elements.
  const height = visualViewport?.height ?? window.innerHeight;
  const top = Math.max(0, visualViewport?.offsetTop ?? 0);
  const bottom = Math.max(0, window.innerHeight - top - height);
  const typing = document.activeElement === questionInput;
  if (!restingHeight || restingWidth !== window.innerWidth || (!typing && bottom < 72)) {
    restingHeight = height;
    restingWidth = window.innerWidth;
  }
  const keyboardOpen = bottom >= 72 || (typing && restingHeight - height >= 72);
  const atEnd = isScrolledNearEnd();

  document.body.style.setProperty('--portfolio-visible-top', `${top}px`);
  panel.style.setProperty('--portfolio-visible-height', `${height}px`);
  panel.style.setProperty('--portfolio-keyboard-inset', `${bottom}px`);
  panel.classList.toggle('portfolio-chat-keyboard-open', keyboardOpen);
  if (atEnd) log.scrollTop = log.scrollHeight;
}

function setOpen(open) {
  if (open === chatOpen) return;
  chatOpen = open;
  const runTransition = typeof window.runPortfolioTransition === 'function'
    ? window.runPortfolioTransition
    : (_name, fn) => fn();

  runTransition(open ? 'portfolio-chat-opening' : 'portfolio-chat-closing', () => {
    document.body.classList.toggle('portfolio-chat-open', open);
    panel.hidden = !open;
    launcher.hidden = open;
    launcher.setAttribute('aria-expanded', String(open));
    if (open) {
      restingHeight = 0;
      fitPhoneChat();
      (phoneLayout.matches ? close : questionInput).focus({ preventScroll: true });
    } else {
      launcher.focus({ preventScroll: true });
    }
  });
}

function showStatus(message = '') {
  status.textContent = message;
  status.hidden = !message;
}

function updateClearVisibility() {
  if (clearBtn) {
    clearBtn.hidden = history.length === 0 && !log.querySelector('.portfolio-chat-question');
  }
}

function readClientCache(key) {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || Date.now() - parsed.at > CACHE_TTL_MS) {
      sessionStorage.removeItem(`${CACHE_PREFIX}${key}`);
      return null;
    }
    return parsed.value;
  } catch {
    return null;
  }
}

function writeClientCache(key, value) {
  if (!key) return;
  try {
    sessionStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify({ at: Date.now(), value }));
  } catch {
    // Ignore storage quota / privacy mode failures.
  }
}

function showQuestion(question) {
  const line = document.createElement('p');
  line.className = 'portfolio-chat-question';
  const mark = document.createElement('span');
  mark.className = 'portfolio-chat-mark';
  mark.setAttribute('aria-hidden', 'true');
  mark.textContent = '> ';
  line.append(mark, question);
  log.append(line);
  updateClearVisibility();
}

function createAnswerContainer({ streaming = false } = {}) {
  const box = document.createElement('div');
  box.className = 'portfolio-chat-answer';
  if (streaming) {
    const p = document.createElement('p');
    p.className = 'portfolio-chat-streaming';
    box.append(p);
  }
  log.append(box);
  return box;
}

function renderToolStatus(box, text) {
  const pinBottom = isScrolledNearEnd();
  box.replaceChildren();
  const line = document.createElement('p');
  line.className = 'portfolio-chat-tool-status';
  line.textContent = text;
  box.append(line);
  if (pinBottom) log.scrollTop = log.scrollHeight;
}

function renderStreamingText(box, rawText) {
  const pinBottom = isScrolledNearEnd();
  const parts = rawText
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}|\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const display = parts.length ? parts.slice(0, 3) : [''];
  box.replaceChildren();
  display.forEach((text, idx) => {
    const p = document.createElement('p');
    p.textContent = text;
    if (idx === display.length - 1) p.className = 'portfolio-chat-streaming';
    box.append(p);
  });
  if (pinBottom) log.scrollTop = log.scrollHeight;
}

function mountA2uiMessages(box, rawMessages) {
  if (!Array.isArray(rawMessages) || !rawMessages.length) return [];
  const messages = retargetA2uiSurfaceIds(rawMessages, `t${++clientSurfaceTurn}`);
  const createdIds = a2ui.processMessages(messages);
  if (!createdIds.length) return [];

  let wrap = box.querySelector('.portfolio-chat-a2ui');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'portfolio-chat-a2ui';
    box.append(wrap);
  }
  for (const surfaceId of createdIds) {
    const surfaceHost = document.createElement('div');
    surfaceHost.className = 'portfolio-chat-a2ui-surface';
    surfaceHost.dataset.surfaceId = surfaceId;
    wrap.append(surfaceHost);
    a2ui.mountSurface(surfaceId, surfaceHost);
  }
  return createdIds;
}

function renderFinalAnswer(box, { paragraphs, sources, a2ui: a2uiMessages }) {
  if (!Array.isArray(paragraphs) || !paragraphs.length || paragraphs.some((text) => typeof text !== 'string')) {
    throw new Error('Chat returned an unreadable reply.');
  }

  const pinBottom = isScrolledNearEnd();
  box.replaceChildren();
  for (const text of paragraphs.slice(0, 3)) {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    box.append(paragraph);
  }

  const surfaceUrls = collectOpenUrls(a2uiMessages);
  const links = document.createElement('p');
  links.className = 'portfolio-chat-sources';
  for (const source of Array.isArray(sources) ? sources.slice(0, 6) : []) {
    try {
      const url = new URL(source.url);
      if (!['https:', 'mailto:'].includes(url.protocol) || typeof source.title !== 'string') continue;
      if (surfaceUrls.has(url.href)) continue;
      const link = document.createElement('a');
      link.href = url.href;
      link.rel = 'noopener noreferrer';
      if (url.protocol === 'https:') link.target = '_blank';
      link.textContent = `${source.title} ↗`;
      links.append(link);
    } catch {
      // Skip a source if its URL is invalid.
    }
  }
  if (links.childElementCount) box.append(links);

  const createdIds = mountA2uiMessages(box, a2uiMessages);
  if (pinBottom) log.scrollTop = log.scrollHeight;
  return createdIds;
}

async function consumeSseResponse(response, { onDelta, onStatus, onA2ui }) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Chat stream was empty.');

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let finalPayload = null;
  let streamedA2ui = null;

  const processBlock = (rawBlock) => {
    let eventName = 'message';
    const dataLines = [];
    for (const line of rawBlock.split(/\r?\n/)) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (!dataLines.length) return;
    const payload = JSON.parse(dataLines.join('\n'));
    if (eventName === 'status' && typeof payload?.text === 'string') {
      onStatus?.(payload.text);
    } else if (eventName === 'delta' && typeof payload?.text === 'string') {
      onDelta(payload.text);
    } else if (eventName === 'a2ui' && Array.isArray(payload?.messages)) {
      streamedA2ui = payload.messages;
      onA2ui?.(payload.messages);
    } else if (eventName === 'done') {
      finalPayload = payload;
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let boundary;
      while ((boundary = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, '');
        if (block.trim()) processBlock(block);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) processBlock(buffer);
  } finally {
    reader.releaseLock();
  }

  if (!finalPayload) throw new Error('Chat stream ended unexpectedly.');
  if (!finalPayload.a2ui && streamedA2ui) {
    finalPayload.a2ui = streamedA2ui;
  }
  return finalPayload;
}

async function requestAnswer({ question, actionEnvelope }, callbacks) {
  const endpoint = panel.dataset.endpoint;
  if (!endpoint) return buildFallbackAnswer(question, history);

  const requestBody = actionEnvelope
    ? { action: actionEnvelope, history: history.slice(-3), stream: true }
    : { question, history: history.slice(-3), stream: true };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream'
    },
    body: JSON.stringify(requestBody),
    credentials: 'omit',
    signal: AbortSignal.timeout(24_000)
  });

  if (response.status === 429) {
    const err = await response.json().catch(() => null);
    throw Object.assign(
      new Error(err?.error || 'Too many questions in a short time. Try again in a moment.'),
      { statusCode: 429 }
    );
  }
  if (!response.ok) {
    throw Object.assign(new Error('Upstream chat error.'), { statusCode: response.status });
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('text/event-stream')) {
    return consumeSseResponse(response, callbacks);
  }
  return response.json();
}

function recordTurn(question, answer) {
  const summary = Array.isArray(answer.paragraphs) ? answer.paragraphs.join(' ').slice(0, 500) : '';
  const sourceIds = Array.isArray(answer.sourceIds) ? answer.sourceIds.slice(0, 4) : [];
  history.push({ q: question, a: summary, sourceIds });
  if (history.length > 3) history.shift();
  updateClearVisibility();
}

function renderStarterChips() {
  if (suggestionsEl) return;
  const group = document.createElement('div');
  group.className = 'portfolio-chat-suggestions';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Suggested questions');

  for (const item of starterPrompts) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'portfolio-chat-chip';
    chip.textContent = item.label;
    chip.addEventListener('click', () => {
      if (submit.disabled) return;
      askQuestion(item.question);
    });
    group.append(chip);
  }

  suggestionsEl = group;
  log.append(group);
}

function clearInlineActions() {
  if (activeInlineActionsEl) {
    activeInlineActionsEl.remove();
    activeInlineActionsEl = null;
  }
}

function resetMessageFlow() {
  messageFlow.step = null;
  messageFlow.message = '';
  messageFlow.sender = '';
  messageFlow.fromDraft = false;
  messageFlow.activeSurfaceId = '';
  questionInput.placeholder = DEFAULT_PLACEHOLDER;
  questionInput.maxLength = DEFAULT_MAX_LENGTH;
  clearInlineActions();
}

function appendInlineActions(actions) {
  clearInlineActions();
  const group = document.createElement('div');
  group.className = 'portfolio-chat-inline-actions';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Quick replies');

  for (const action of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'portfolio-chat-chip';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      if (submit.disabled) return;
      action.onClick();
    });
    group.append(btn);
  }

  activeInlineActionsEl = group;
  log.append(group);
  log.scrollTop = log.scrollHeight;
}

function replyLocal(paragraphs, sources = []) {
  const box = createAnswerContainer();
  renderFinalAnswer(box, { paragraphs, sources });
  return box;
}

function cancelMessageFlow({ echo = false } = {}) {
  if (echo) showQuestion('Cancel');
  resetMessageFlow();
  replyLocal(['Message cancelled. Ask me anything else about Atul.']);
}

function enterMessageStep({ promptBot = true, initialMessage = '', preserveSender = false } = {}) {
  messageFlow.step = 'message';
  messageFlow.message = '';
  if (!preserveSender) messageFlow.sender = '';
  messageFlow.fromDraft = false;
  questionInput.placeholder = 'Type your message for Atul...';
  questionInput.maxLength = 1000;
  if (initialMessage) {
    questionInput.value = initialMessage;
  }
  if (promptBot) {
    replyLocal([
      initialMessage
        ? 'Edit the draft below and press Send when ready.'
        : 'Sure — what would you like to send Atul? (Type cancel anytime to stop.)'
    ]);
  }
  appendInlineActions([{ label: 'Cancel', onClick: () => cancelMessageFlow({ echo: true }) }]);
  questionInput.focus({ preventScroll: true });
}

function enterNameStep({ promptBot = false, fromDraft = false } = {}) {
  messageFlow.step = 'name';
  messageFlow.fromDraft = fromDraft;
  questionInput.placeholder = 'Your name (and optional email / @handle)...';
  questionInput.maxLength = 160;
  if (promptBot) {
    replyLocal(['Got it. Who’s sending this? Share your name (and your email or handle if you’d like Atul to reply).']);
  }
  const actions = [];
  if (fromDraft) {
    actions.push({
      label: 'Edit draft',
      onClick: () => enterMessageStep({ promptBot: true, initialMessage: messageFlow.message })
    });
  }
  actions.push({ label: 'Cancel', onClick: () => cancelMessageFlow({ echo: true }) });
  appendInlineActions(actions);
  questionInput.focus({ preventScroll: true });
}

function enterConfirmStep({ promptBot = false } = {}) {
  messageFlow.step = 'confirm';
  messageFlow.fromDraft = true;
  questionInput.placeholder = 'Send, edit, or ask something else...';
  questionInput.maxLength = DEFAULT_MAX_LENGTH;
  if (promptBot) {
    replyLocal([`Ready to send to Atul as ${messageFlow.sender}.`]);
  }
  appendInlineActions([
    {
      label: 'Send message',
      onClick: () => {
        const sender = messageFlow.sender;
        showQuestion('Send message');
        clearInlineActions();
        sendDirectMessage(sender);
      }
    },
    {
      label: 'Edit draft',
      onClick: () => enterMessageStep({ promptBot: true, initialMessage: messageFlow.message, preserveSender: true })
    },
    { label: 'Cancel', onClick: () => cancelMessageFlow({ echo: true }) }
  ]);
}

function getMessageEndpoint() {
  if (panel.dataset.messageEndpoint) return panel.dataset.messageEndpoint;
  const chatEndpoint = panel.dataset.endpoint;
  if (!chatEndpoint) return '';
  return chatEndpoint.replace(/\/api\/chat\/?$/, '/api/message');
}

async function sendDirectMessage(sender) {
  const endpoint = getMessageEndpoint();
  const fallbackSources = [{ title: 'Email', url: 'mailto:hello@atulk.me' }];
  if (!endpoint) {
    resetMessageFlow();
    replyLocal(['Direct messaging isn’t configured right now. You can email hello@atulk.me instead.'], fallbackSources);
    return;
  }

  submit.disabled = true;
  log.setAttribute('aria-busy', 'true');
  const box = createAnswerContainer();
  renderToolStatus(box, 'Sending to Atul...');

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: messageFlow.message,
        sender
      }),
      credentials: 'omit',
      signal: AbortSignal.timeout(12_000)
    });

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.error || 'Couldn’t deliver your message right now. You can email hello@atulk.me instead.');
    }

    resetMessageFlow();
    renderFinalAnswer(box, {
      paragraphs: ['Sent! Atul will see your message shortly.'],
      sources: []
    });
  } catch (error) {
    resetMessageFlow();
    renderFinalAnswer(box, {
      paragraphs: [error?.message || 'Couldn’t deliver your message right now. You can email hello@atulk.me instead.'],
      sources: fallbackSources
    });
  } finally {
    log.removeAttribute('aria-busy');
    submit.disabled = false;
    log.scrollTop = log.scrollHeight;
  }
}

async function sendA2uiDirectMessage({ surfaceId, message, sender }) {
  const endpoint = getMessageEndpoint();
  if (!endpoint) {
    resetMessageFlow();
    a2ui.processMessages(
      buildMessageStatusUpdate({
        surfaceId,
        status: 'error',
        message,
        sender,
        errorText: 'Direct messaging isn’t configured right now. You can email hello@atulk.me instead.'
      })
    );
    return;
  }

  submit.disabled = true;
  log.setAttribute('aria-busy', 'true');
  a2ui.processMessages(buildMessageStatusUpdate({ surfaceId, status: 'sending' }));

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, sender }),
      credentials: 'omit',
      signal: AbortSignal.timeout(12_000)
    });

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.error || 'Couldn’t deliver your message right now. You can email hello@atulk.me instead.');
    }

    resetMessageFlow();
    a2ui.processMessages(buildMessageStatusUpdate({ surfaceId, status: 'sent', message, sender }));
  } catch (error) {
    resetMessageFlow();
    a2ui.processMessages(
      buildMessageStatusUpdate({
        surfaceId,
        status: 'error',
        message,
        sender,
        errorText: error?.message || 'Couldn’t deliver your message right now. You can email hello@atulk.me instead.'
      })
    );
  } finally {
    log.removeAttribute('aria-busy');
    submit.disabled = false;
    log.scrollTop = log.scrollHeight;
  }
}

function showLocalComposerCard({ draft = '', sender = '', echoText = '' } = {}) {
  if (echoText) showQuestion(echoText);
  const surfaceMessages = buildContactSurface({
    surfaceId: makeSurfaceId('client', 'compose'),
    mode: 'compose',
    draft,
    sender
  });
  const box = createAnswerContainer();
  const createdIds = renderFinalAnswer(box, {
    paragraphs: ['Write your message for Atul below and hit Send when ready.'],
    sources: [],
    a2ui: surfaceMessages
  });
  messageFlow.step = 'compose_surface';
  messageFlow.activeSurfaceId = createdIds[0] || '';
  const targetSelector = draft ? '[data-component-id="field_sender"] .a2ui-input' : '[data-component-id="field_message"] .a2ui-input';
  box.querySelector(targetSelector)?.focus({ preventScroll: true });
  log.scrollTop = log.scrollHeight;
}

async function handleA2uiAction(envelope) {
  const act = envelope?.action;
  if (!act?.name) return;

  if (act.name === 'open_message_composer') {
    if (submit.disabled) return;
    showLocalComposerCard({
      draft: typeof act.context?.message === 'string' ? act.context.message : '',
      sender: typeof act.context?.sender === 'string' ? act.context.sender : '',
      echoText: act.userMessage || 'Message Atul'
    });
    return;
  }

  if (act.name === 'cancel_message_composer') {
    if (submit.disabled) return;
    a2ui.processMessages(buildMessageStatusUpdate({ surfaceId: act.surfaceId, status: 'cancelled' }));
    resetMessageFlow();
    questionInput.focus({ preventScroll: true });
    return;
  }

  if (act.name === 'send_direct_message') {
    if (submit.disabled) return;
    const ok = a2ui.validateSurfaceChecks(act.surfaceId);
    if (!ok) return;
    const message = String(act.context?.message ?? '').trim();
    const sender = String(act.context?.sender ?? '').trim();
    if (message.length < 2 || !sender) return;
    await sendA2uiDirectMessage({ surfaceId: act.surfaceId, message, sender });
    return;
  }

  if (submit.disabled) return;
  const question = String(act.context?.question || act.userMessage || '').trim();
  if (!question) return;
  await askQuestion(question, { actionEnvelope: envelope, displayLabel: act.userMessage || question });
}

async function handleMessageFlowInput(rawInput) {
  const text = rawInput.trim();
  if (!text) return true;

  if (messageFlow.step === 'offer_surface') {
    if (YES_REPLY.test(text)) {
      questionInput.value = '';
      showStatus();
      resetMessageFlow();
      showLocalComposerCard({ echoText: text });
      return true;
    }
    if (NO_REPLY.test(text)) {
      showQuestion(text);
      questionInput.value = '';
      showStatus();
      resetMessageFlow();
      replyLocal(['No problem — let me know if you want to ask anything else about Atul.']);
      return true;
    }
    resetMessageFlow();
    return false;
  }

  if (messageFlow.step === 'compose_surface') {
    if (CANCEL_REPLY.test(text)) {
      showQuestion(text);
      questionInput.value = '';
      showStatus();
      if (messageFlow.activeSurfaceId) {
        a2ui.processMessages(buildMessageStatusUpdate({ surfaceId: messageFlow.activeSurfaceId, status: 'cancelled' }));
      }
      resetMessageFlow();
      return true;
    }
    resetMessageFlow();
    return false;
  }

  if (messageFlow.step === 'offer') {
    clearInlineActions();
    if (YES_REPLY.test(text)) {
      showQuestion(text);
      questionInput.value = '';
      showStatus();
      enterMessageStep();
      return true;
    }
    if (NO_REPLY.test(text)) {
      showQuestion(text);
      questionInput.value = '';
      showStatus();
      resetMessageFlow();
      replyLocal(['No problem — let me know if you want to ask anything else about Atul.']);
      return true;
    }
    // User asked or requested something else — exit offer cleanly and continue normal chat.
    resetMessageFlow();
    return false;
  }

  if (messageFlow.step === 'confirm') {
    clearInlineActions();
    if (YES_REPLY.test(text) || SEND_CONFIRM_REPLY.test(text)) {
      const sender = messageFlow.sender;
      showQuestion(text);
      questionInput.value = '';
      showStatus();
      await sendDirectMessage(sender);
      return true;
    }
    if (NO_REPLY.test(text) || CANCEL_REPLY.test(text)) {
      showQuestion(text);
      questionInput.value = '';
      showStatus();
      cancelMessageFlow();
      return true;
    }
    // User wants to ask/say something else instead of confirming the draft.
    resetMessageFlow();
    return false;
  }

  if (messageFlow.step === 'message') {
    clearInlineActions();
    showQuestion(text);
    questionInput.value = '';
    showStatus();

    if (CANCEL_REPLY.test(text)) {
      cancelMessageFlow();
      return true;
    }
    if (text.length < 2) {
      replyLocal(['Could you write a bit more for your message? (Or type cancel to stop.)']);
      appendInlineActions([{ label: 'Cancel', onClick: () => cancelMessageFlow({ echo: true }) }]);
      return true;
    }

    messageFlow.message = text;
    if (messageFlow.sender) {
      enterConfirmStep({ promptBot: true });
    } else {
      enterNameStep({ promptBot: true });
    }
    return true;
  }

  if (messageFlow.step === 'name') {
    clearInlineActions();
    showQuestion(text);
    questionInput.value = '';
    showStatus();

    if (CANCEL_REPLY.test(text) || (messageFlow.fromDraft && NO_REPLY.test(text))) {
      cancelMessageFlow();
      return true;
    }

    await sendDirectMessage(text);
    return true;
  }

  return false;
}

function handleAnswerAction(answer, createdIds = []) {
  if (createdIds.length) {
    if (answer?.draft || answer?.action === 'start_message') {
      messageFlow.step = 'compose_surface';
      messageFlow.activeSurfaceId = createdIds[0];
      return;
    }
    if (answer?.action === 'offer_message' || (Array.isArray(answer?.sourceIds) && answer.sourceIds.includes('contact'))) {
      messageFlow.step = 'offer_surface';
      messageFlow.activeSurfaceId = createdIds[0];
      return;
    }
    return;
  }

  if (answer?.draft) {
    messageFlow.message = answer.draft;
    if (answer.sender) {
      messageFlow.sender = answer.sender;
      enterConfirmStep();
    } else {
      messageFlow.sender = '';
      enterNameStep({ fromDraft: true });
    }
    return;
  }

  if (answer?.action === 'offer_message') {
    messageFlow.step = 'offer';
    appendInlineActions([
      {
        label: 'Yes, message Atul',
        onClick: () => {
          showQuestion('Yes');
          clearInlineActions();
          enterMessageStep();
        }
      },
      {
        label: 'No thanks',
        onClick: () => {
          showQuestion('No thanks');
          resetMessageFlow();
          replyLocal(['No problem — let me know if you want to ask anything else about Atul.']);
        }
      }
    ]);
  } else if (answer?.action === 'start_message') {
    enterMessageStep({ promptBot: false });
  }
}

function clearChat() {
  if (submit.disabled) return;
  resetMessageFlow();
  a2ui.clear();
  history.length = 0;
  suggestionsEl = null;
  log.replaceChildren();
  const intro = document.createElement('p');
  intro.className = 'portfolio-chat-intro';
  intro.textContent = INTRO_TEXT;
  log.append(intro);
  renderStarterChips();
  showStatus();
  updateClearVisibility();
  questionInput.focus({ preventScroll: true });
}

async function askQuestion(rawQuestion, { actionEnvelope = null, displayLabel = '' } = {}) {
  const question = rawQuestion.trim();
  if (!question || submit.disabled) return;

  if (!actionEnvelope && messageFlow.step) {
    const handled = await handleMessageFlowInput(question);
    if (handled) return;
  }

  if (suggestionsEl) {
    suggestionsEl.remove();
    suggestionsEl = null;
  }
  clearInlineActions();

  showQuestion(displayLabel || question);
  questionInput.value = '';
  showStatus();
  log.scrollTop = log.scrollHeight;

  // Layer 1: 0ms client-side deterministic fast-path.
  const fast = matchFastPath(question, history);
  if (fast) {
    const box = createAnswerContainer();
    const createdIds = renderFinalAnswer(box, fast);
    recordTurn(question, fast);
    handleAnswerAction(fast, createdIds);
    return;
  }

  // Layer 1.5: 0ms client-side session cache for repeated single-turn AI queries.
  const cacheKey = history.length === 0 ? normalizeCacheKey(question) : '';
  const cached = cacheKey ? readClientCache(cacheKey) : null;
  if (cached) {
    const box = createAnswerContainer();
    const createdIds = renderFinalAnswer(box, cached);
    recordTurn(question, cached);
    handleAnswerAction(cached, createdIds);
    return;
  }

  // Layer 2: Live SSE streaming from Vercel -> Azure Foundry (gpt-6-luna + GitHub repo tools).
  submit.disabled = true;
  log.setAttribute('aria-busy', 'true');
  const box = createAnswerContainer({ streaming: true });
  let streamed = '';
  log.scrollTop = log.scrollHeight;

  try {
    const answer = await requestAnswer({ question, actionEnvelope }, {
      onStatus(text) {
        if (!streamed) renderToolStatus(box, text);
      },
      onDelta(delta) {
        streamed += delta;
        renderStreamingText(box, streamed);
      }
    });
    const createdIds = renderFinalAnswer(box, answer);
    recordTurn(question, answer);
    if (answer.draft || answer.action || createdIds.length) {
      handleAnswerAction(answer, createdIds);
    } else if (Array.isArray(answer.sourceIds) && answer.sourceIds.includes('contact')) {
      messageFlow.step = 'offer';
      appendInlineActions([
        {
          label: 'Message Atul directly',
          onClick: () => {
            showQuestion('Message Atul');
            clearInlineActions();
            enterMessageStep();
          }
        }
      ]);
    }
    if (cacheKey && (answer.mode === 'ai' || answer.mode === 'guard') && !answer.draft) {
      writeClientCache(cacheKey, {
        paragraphs: answer.paragraphs,
        sources: answer.sources,
        sourceIds: answer.sourceIds,
        ...(answer.a2ui?.length ? { a2ui: answer.a2ui } : {})
      });
    }
    showStatus(answer.notice || '');
  } catch (error) {
    if (error?.statusCode === 429) {
      box.remove();
      showStatus(error.message);
    } else {
      // Layer 3: Client-side offline / network-failure fallback to curated notes.
      const fallback = buildFallbackAnswer(question, history);
      const createdIds = renderFinalAnswer(box, fallback);
      recordTurn(question, fallback);
      handleAnswerAction(fallback, createdIds);
      showStatus(fallback.notice || 'Showing curated portfolio notes right now.');
    }
  } finally {
    log.removeAttribute('aria-busy');
    submit.disabled = false;
    log.scrollTop = log.scrollHeight;
  }
}

renderStarterChips();
updateClearVisibility();
launcher.hidden = false;
launcher.addEventListener('click', () => setOpen(true));
close.addEventListener('click', () => setOpen(false));
clearBtn?.addEventListener('click', clearChat);
window.addEventListener('resize', fitPhoneChat);
visualViewport?.addEventListener('resize', fitPhoneChat);
visualViewport?.addEventListener('scroll', fitPhoneChat);
questionInput.addEventListener('focus', fitPhoneChat);
questionInput.addEventListener('blur', fitPhoneChat);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && chatOpen && !document.querySelector('dialog[open]')) {
    setOpen(false);
  }
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  askQuestion(questionInput.value);
});
