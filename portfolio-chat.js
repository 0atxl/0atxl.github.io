import { starterPrompts } from './chat-api/lib/knowledge.js?v=15';
import {
  collectOpenUrls,
  retargetA2uiSurfaceIds
} from './chat-api/lib/a2ui.js?v=3';
import { createA2uiProcessor } from './portfolio-a2ui.js?v=3';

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

const INTRO_TEXT = log.querySelector('.portfolio-chat-intro').textContent;
const DEFAULT_PLACEHOLDER = questionInput.placeholder;
const DEFAULT_MAX_LENGTH = 500;
const EXPLICIT_SEND_RE = /^(?:(?:yes|yeah|yep|sure|ok|okay)\s+)?(?:send|deliver)(?:\s+(?:it|this|the\s+(?:message|note|draft)))?(?:\s+to\s+(?:atul|him))?(?:\s+now)?(?:\s+please)?$|^yes(?:\s+please)?$|^send\s+it$/i;

const history = [];
let chatOpen = false;
let restingHeight = 0;
let restingWidth = 0;
let suggestionsEl = null;
let activeInlineActionsEl = null;
let clientSurfaceTurn = 0;
let activeDraft = null;
const a2ui = createA2uiProcessor({ onAction: handleA2uiAction });

function isScrolledNearEnd() {
  return log.scrollHeight - log.scrollTop - log.clientHeight < 24;
}

function fitPhoneChat() {
  if (panel.hidden || !phoneLayout.matches) return;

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

function showQuestion(question) {
  const line = document.createElement('p');
  line.className = 'portfolio-chat-question';
  line.textContent = question;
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

async function requestAnswer({ question, actionEnvelope, draft }, callbacks) {
  const endpoint = panel.dataset.endpoint;
  if (!endpoint) throw new Error('Assistant endpoint is not configured.');

  const payloadDraft = draft?.message
    ? { message: draft.message, ...(draft.sender ? { sender: draft.sender } : {}) }
    : undefined;

  const requestBody = actionEnvelope
    ? { action: actionEnvelope, history: history.slice(-10), ...(payloadDraft ? { draft: payloadDraft } : {}), stream: true }
    : { question, history: history.slice(-10), ...(payloadDraft ? { draft: payloadDraft } : {}), stream: true };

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

function recordTurn(question, answer, draft = null) {
  const parts = Array.isArray(answer.paragraphs) ? [answer.paragraphs.join(' ')] : [];
  if (draft?.message) {
    parts.push(`[Draft${draft.sender ? ` from ${draft.sender}` : ''}: ${draft.message}]`);
  }
  const summary = parts.join(' ').slice(0, 580);
  const sourceIds = Array.isArray(answer.sourceIds) ? answer.sourceIds.slice(0, 4) : [];
  history.push({ q: question, a: summary, sourceIds });
  if (history.length > 10) history.shift();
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

function clearActiveDraft() {
  activeDraft = null;
  questionInput.placeholder = DEFAULT_PLACEHOLDER;
  questionInput.maxLength = DEFAULT_MAX_LENGTH;
  clearInlineActions();
}

function quickReplies(actions) {
  clearInlineActions();
  const group = document.createElement('div');
  group.className = 'portfolio-chat-inline-actions';
  for (const { label, onClick } of actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'portfolio-chat-chip';
    button.textContent = label;
    button.addEventListener('click', () => {
      if (submit.disabled) return;
      onClick();
    });
    group.append(button);
  }
  activeInlineActionsEl = group;
  log.append(group);
}

function draftActionButtons(hasSender) {
  const buttons = [];
  if (hasSender) {
    buttons.push({ label: 'Send it', onClick: confirmAndSend });
  }
  buttons.push({ label: 'Cancel', onClick: cancelActiveDraft });
  return buttons;
}

function renderDraftPreview(box, draft) {
  const preview = document.createElement('blockquote');
  const byline = document.createElement('small');
  byline.textContent = draft.sender ? `From ${draft.sender}` : 'Draft for Atul';
  preview.append(byline, document.createTextNode(draft.message));
  box.append(preview);

  questionInput.placeholder = draft.sender
    ? 'Send it, or ask for any change…'
    : 'Reply with your name or tweak the draft…';
  quickReplies(draftActionButtons(Boolean(draft.sender)));
}

function cancelActiveDraft() {
  if (!activeDraft) return;
  clearActiveDraft();
  showQuestion('Cancel');
  showStatus();
  const reply = { paragraphs: ['Nothing sent.'], sources: [], sourceIds: [] };
  renderFinalAnswer(createAnswerContainer(), reply);
  recordTurn('Cancel', reply);
  log.scrollTop = log.scrollHeight;
}

async function confirmAndSend() {
  if (!activeDraft?.message || !activeDraft?.sender || submit.disabled) return;
  const draftToSend = activeDraft;
  showQuestion('Send it');
  questionInput.value = '';
  showStatus();
  clearInlineActions();
  await deliverDraft(draftToSend);
}

async function deliverDraft({ message, sender }) {
  submit.disabled = true;
  clearBtn.disabled = true;
  log.setAttribute('aria-busy', 'true');
  const box = createAnswerContainer();
  renderToolStatus(box, 'Sending to Atul…');
  log.scrollTop = log.scrollHeight;
  let failure = 'I couldn’t confirm delivery. Check before retrying to avoid a duplicate.';
  try {
    const endpoint = panel.dataset.messageEndpoint;
    if (!endpoint) throw new Error();
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, sender }),
      credentials: 'omit',
      signal: AbortSignal.timeout(12_000)
    });
    const data = await response.json();
    if (!response.ok || data?.ok !== true) {
      if (typeof data?.error === 'string') failure = data.error;
      throw new Error();
    }
    clearActiveDraft();
    renderFinalAnswer(box, { paragraphs: ['Sent to Atul.'], sources: [] });
  } catch {
    activeDraft = { message, sender };
    renderFinalAnswer(box, {
      paragraphs: [failure],
      sources: [{ title: 'Email Atul', url: 'mailto:hello@atulk.me' }]
    });
    quickReplies(draftActionButtons(true));
  } finally {
    log.removeAttribute('aria-busy');
    submit.disabled = false;
    clearBtn.disabled = false;
    log.scrollTop = log.scrollHeight;
  }
}

async function handleA2uiAction(envelope) {
  const act = envelope?.action;
  if (submit.disabled || !act?.name) return;
  if (act.name === 'open_message_composer') {
    await askQuestion('I want to leave Atul a message.', { displayLabel: 'Message Atul' });
  } else if (act.name === 'ask_question') {
    const question = String(act.context?.question || act.userMessage || '').trim();
    if (question) {
      await askQuestion(question, { actionEnvelope: envelope, displayLabel: act.userMessage || question });
    }
  }
}

function finishAnswer(box, question, answer) {
  const hasDraftUpdate = Boolean(answer.draft || answer.sender);
  const mergedDraft = hasDraftUpdate
    ? {
        message: (answer.draft || activeDraft?.message || '').trim(),
        sender: (answer.sender || activeDraft?.sender || '').trim()
      }
    : null;
  renderFinalAnswer(box, hasDraftUpdate ? { paragraphs: answer.paragraphs, sources: [] } : answer);
  recordTurn(question, answer, mergedDraft?.message ? mergedDraft : null);

  if (answer.clearDraft) {
    clearActiveDraft();
  } else if (mergedDraft?.message) {
    activeDraft = mergedDraft;
    renderDraftPreview(box, activeDraft);
  } else if (activeDraft?.message) {
    quickReplies(draftActionButtons(Boolean(activeDraft.sender)));
  }

  log.scrollTop = log.scrollHeight;
}

function clearChat() {
  if (submit.disabled) return;
  clearActiveDraft();
  questionInput.value = '';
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

  // One tiny deterministic safety gate: only explicit confirmation on a visible complete draft triggers delivery.
  if (!actionEnvelope && activeDraft?.message && activeDraft?.sender && EXPLICIT_SEND_RE.test(question)) {
    showQuestion(question);
    questionInput.value = '';
    showStatus();
    clearInlineActions();
    await deliverDraft(activeDraft);
    return;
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

  submit.disabled = true;
  log.setAttribute('aria-busy', 'true');
  const box = createAnswerContainer({ streaming: true });
  let streamed = '';
  log.scrollTop = log.scrollHeight;

  try {
    const answer = await requestAnswer(
      { question, actionEnvelope, draft: activeDraft },
      {
        onStatus(text) {
          if (!streamed) renderToolStatus(box, text);
        },
        onDelta(delta) {
          streamed += delta;
          renderStreamingText(box, streamed);
        }
      }
    );
    finishAnswer(box, question, answer);
    showStatus(answer.notice || '');
  } catch (error) {
    if (error?.statusCode === 429) {
      box.remove();
      showStatus(error.message);
    } else {
      renderFinalAnswer(box, {
        paragraphs: ['Couldn’t reach the assistant right now. You can email Atul at hello@atulk.me.'],
        sources: [{ title: 'Email Atul', url: 'mailto:hello@atulk.me' }]
      });
      if (activeDraft?.message) {
        quickReplies(draftActionButtons(Boolean(activeDraft.sender)));
      }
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

questionInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!submit.disabled) form.requestSubmit();
  }
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  askQuestion(questionInput.value);
});
