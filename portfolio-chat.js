import {
  buildFallbackAnswer,
  matchFastPath,
  normalizeCacheKey,
  starterPrompts
} from './chat-api/lib/knowledge.js?v=14';
import { advanceDraft, startDraft } from './chat-api/lib/compose.js?v=3';
import {
  collectOpenUrls,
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

const CACHE_PREFIX = 'atulk-chat:v11:';
const CACHE_TTL_MS = 30 * 60 * 1000;
const INTRO_TEXT = log.querySelector('.portfolio-chat-intro').textContent;
const DEFAULT_PLACEHOLDER = questionInput.placeholder;
const DEFAULT_MAX_LENGTH = 400;
const history = [];
let chatOpen = false;
let restingHeight = 0;
let restingWidth = 0;
let suggestionsEl = null;
let activeInlineActionsEl = null;
let clientSurfaceTurn = 0;
let messageFlow = null;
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

async function requestAnswer({ question, actionEnvelope }, callbacks) {
  const endpoint = panel.dataset.endpoint;
  if (!endpoint) return buildFallbackAnswer(question, history);

  const requestBody = actionEnvelope
    ? { action: actionEnvelope, history: history.slice(-6), stream: true }
    : { question, history: history.slice(-6), stream: true };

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
  if (history.length > 6) history.shift();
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
  messageFlow = null;
  questionInput.placeholder = DEFAULT_PLACEHOLDER;
  questionInput.maxLength = DEFAULT_MAX_LENGTH;
  clearInlineActions();
}

function quickReplies(labels) {
  clearInlineActions();
  const group = document.createElement('div');
  group.className = 'portfolio-chat-inline-actions';
  for (const label of labels) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'portfolio-chat-chip';
    button.textContent = label;
    button.addEventListener('click', () => askQuestion(label));
    group.append(button);
  }
  activeInlineActionsEl = group;
  log.append(group);
}

// The same text field handles regular questions, AI-generated drafts and direct notes.
function presentDraft(state, box = createAnswerContainer(), { justTyped = false, introParagraphs = [] } = {}) {
  messageFlow = state;
  const { step, message, sender, prefill } = state;
  const writing = step === 'message';
  const naming = step === 'name';
  questionInput.maxLength = writing ? 1000 : naming ? 160 : DEFAULT_MAX_LENGTH;
  questionInput.placeholder = writing
    ? (prefill ? 'Update your note below, or type Cancel…' : 'Your note to Atul…')
    : naming ? 'Name and optional contact…' : 'Send it, edit, or ask for a tweak…';
  questionInput.value = prefill || '';
  const hasIntro = Array.isArray(introParagraphs) && introParagraphs.length > 0;
  const fallbackPrompt = writing
    ? (prefill ? 'Update your note below, or type Cancel.' : 'What would you like to tell Atul? I’ll show you the note before sending it.')
    : naming ? 'Who’s it from? Include an email or handle if you’d like a reply.' : 'Send this to Atul? You can also ask me to tweak it or cancel.';
  box.replaceChildren();
  if (hasIntro) {
    for (const text of introParagraphs.slice(0, 2)) {
      if (typeof text !== 'string' || !text.trim()) continue;
      const p = document.createElement('p');
      p.textContent = text;
      box.append(p);
    }
  }
  if (message && !(naming && justTyped)) {
    const preview = document.createElement('blockquote');
    const byline = document.createElement('small');
    byline.textContent = sender ? `From ${sender}` : 'Draft for Atul';
    preview.append(byline, document.createTextNode(message));
    box.append(preview);
  }
  if (!hasIntro) {
    const line = document.createElement('p');
    line.textContent = fallbackPrompt;
    box.append(line);
  }
  quickReplies(writing ? ['Cancel'] : naming ? ['Edit', 'Cancel'] : ['Send it', 'Edit', 'Change name', 'Cancel']);
  log.scrollTop = log.scrollHeight;
  questionInput.focus({ preventScroll: true });
  if (writing && prefill && typeof questionInput.setSelectionRange === 'function') {
    const end = questionInput.value.length;
    questionInput.setSelectionRange(end, end);
  }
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
    resetMessageFlow();
    renderFinalAnswer(box, { paragraphs: ['Sent to Atul.'], sources: [] });
  } catch {
    renderFinalAnswer(box, {
      paragraphs: [failure],
      sources: [{ title: 'Email Atul', url: 'mailto:hello@atulk.me' }]
    });
    presentDraft(startDraft(message, sender));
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
  if (messageFlow && messageFlow.step !== 'offer') {
    showStatus('Finish or cancel your note first.');
    return;
  }
  if (act.name === 'open_message_composer') {
    showQuestion('Message Atul');
    showStatus();
    presentDraft(startDraft());
  } else if (act.name === 'ask_question') {
    resetMessageFlow();
    const question = String(act.context?.question || act.userMessage || '').trim();
    if (question) await askQuestion(question, { actionEnvelope: envelope, displayLabel: act.userMessage || question });
  }
}

function finishAnswer(box, question, answer) {
  // Legacy servers include a separate form with the draft. Keep any natural AI
  // reply above the preview card while the normal input controls confirmation.
  if (answer.draft || answer.action === 'start_message') {
    const mergedSender = answer.sender?.trim() || messageFlow?.sender || '';
    const introParagraphs = answer.mode === 'ai' && Array.isArray(answer.paragraphs) ? answer.paragraphs : [];
    presentDraft(startDraft(answer.draft?.trim(), mergedSender), box, { introParagraphs });
    return;
  }
  renderFinalAnswer(box, answer);
  recordTurn(question, answer);
  if (answer.action === 'offer_message' || answer.sourceIds?.includes('contact')) {
    messageFlow = { step: 'offer' };
  }
  log.scrollTop = log.scrollHeight;
}

async function draftWithAi(prompt, fallbackState, { preserveSender = '' } = {}) {
  showStatus();
  submit.disabled = true;
  log.setAttribute('aria-busy', 'true');
  const box = createAnswerContainer({ streaming: true });
  let streamed = '';
  log.scrollTop = log.scrollHeight;

  try {
    const answer = await requestAnswer({ question: prompt }, {
      onStatus(text) {
        if (!streamed) renderToolStatus(box, text);
      },
      onDelta(delta) {
        streamed += delta;
        renderStreamingText(box, streamed);
      }
    });
    if (answer?.draft) {
      const sender = answer.sender?.trim() || preserveSender || '';
      const introParagraphs = answer.mode === 'ai' && Array.isArray(answer.paragraphs) ? answer.paragraphs : [];
      presentDraft(startDraft(answer.draft.trim(), sender), box, { introParagraphs });
      return;
    }
    if (fallbackState.step === 'confirm' && Array.isArray(answer?.paragraphs) && answer.paragraphs.length) {
      renderFinalAnswer(box, answer);
      messageFlow = fallbackState;
      quickReplies(['Send it', 'Edit', 'Change name', 'Cancel']);
      return;
    }
    presentDraft(fallbackState, box);
  } catch {
    presentDraft(fallbackState, box);
    if (fallbackState.step === 'confirm') {
      showStatus('Couldn’t reach live assistant — showing your current draft.');
    }
  } finally {
    log.removeAttribute('aria-busy');
    submit.disabled = false;
    log.scrollTop = log.scrollHeight;
  }
}

function clearChat() {
  if (submit.disabled) return;
  resetMessageFlow();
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

  if (!actionEnvelope && messageFlow) {
    const next = advanceDraft(messageFlow, question);
    if (next.step === 'chat') {
      resetMessageFlow();
    } else {
      showStatus(next.error);
      if (next.error) return;
      showQuestion(question);
      questionInput.value = '';
      clearInlineActions();
      if (next.step === 'send') {
        await deliverDraft(next);
      } else if (next.step === 'cancel') {
        resetMessageFlow();
        renderFinalAnswer(createAnswerContainer(), { paragraphs: ['Nothing sent.'], sources: [] });
      } else if (next.step === 'revise') {
        const revisePrompt = `Please revise this draft message for Atul (from ${next.sender || 'a visitor'}):\nCurrent draft: "${next.message}"\nRequested change: ${next.instruction}`;
        await draftWithAi(revisePrompt, startDraft(next.message, next.sender), {
          preserveSender: next.sender
        });
      } else if (next.needsAiDraft) {
        const cleanFallback = startDraft(next.message, next.sender);
        await draftWithAi(next.rawRequest, cleanFallback, {
          preserveSender: next.sender
        });
      } else {
        presentDraft(next, createAnswerContainer(), { justTyped: messageFlow.step === 'message' });
      }
      log.scrollTop = log.scrollHeight;
      return;
    }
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
    finishAnswer(box, question, fast);
    return;
  }

  // Layer 1.5: 0ms client-side session cache for repeated single-turn AI queries.
  const cacheKey = history.length === 0 ? normalizeCacheKey(question) : '';
  const cached = cacheKey ? readClientCache(cacheKey) : null;
  if (cached) {
    const box = createAnswerContainer();
    finishAnswer(box, question, cached);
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
    finishAnswer(box, question, answer);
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
      finishAnswer(box, question, fallback);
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
