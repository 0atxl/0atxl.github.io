import { z } from 'zod';
import {
  buildFallbackAnswer,
  buildPortfolioA2ui,
  citationsByIds,
  matchFastPath,
  normalizeCacheKey,
  retrieveDocuments
} from './knowledge.js';
import { retargetA2uiSurfaceIds } from './a2ui.js';

const defaultAllowedOrigins = [
  'https://atulk.me',
  'https://www.atulk.me',
  'https://0atxl.github.io'
];

const questionSchema = z.string().trim().min(1).max(400);
const turnSchema = z.union([
  questionSchema,
  z.strictObject({
    q: questionSchema,
    a: z.string().trim().max(600).optional(),
    sourceIds: z.array(z.string().trim().min(1).max(32)).max(4).optional()
  })
]);

const a2uiActionEnvelopeSchema = z.strictObject({
  version: z.literal('1.0'),
  action: z.strictObject({
    name: z.string().trim().min(1).max(64),
    surfaceId: z.string().trim().min(1).max(120),
    sourceComponentId: z.string().trim().min(1).max(120),
    timestamp: z.string().trim().max(64).optional(),
    userMessage: z.string().trim().max(400).optional(),
    context: z.record(z.string(), z.unknown()).default({})
  })
});

const inputSchema = z.union([
  z.strictObject({
    question: questionSchema,
    history: z.array(turnSchema).max(6).default([]),
    stream: z.boolean().optional()
  }),
  z.strictObject({
    action: a2uiActionEnvelopeSchema,
    history: z.array(turnSchema).max(6).default([]),
    stream: z.boolean().optional()
  })
]);

const maxBodyBytes = 12_288;

// Warm-instance in-memory LRU cache (single-turn AI replies) and per-IP sliding-window rate limiter.
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX_ENTRIES = 100;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 25;

export function createMemoryStore({
  cacheTtlMs = CACHE_TTL_MS,
  cacheMaxEntries = CACHE_MAX_ENTRIES,
  rateWindowMs = RATE_WINDOW_MS,
  rateMaxRequests = RATE_MAX_REQUESTS
} = {}) {
  const cache = new Map();
  const hitsByIp = new Map();

  return {
    getCached(key, now = Date.now()) {
      const entry = cache.get(key);
      if (!entry) return null;
      if (now - entry.at > cacheTtlMs) {
        cache.delete(key);
        return null;
      }
      // Refresh LRU order.
      cache.delete(key);
      cache.set(key, entry);
      return entry.value;
    },

    setCached(key, value, now = Date.now()) {
      if (cache.has(key)) cache.delete(key);
      cache.set(key, { at: now, value });
      if (cache.size > cacheMaxEntries) {
        const oldest = cache.keys().next().value;
        cache.delete(oldest);
      }
    },

    checkRateLimit(ip, now = Date.now()) {
      if (!ip) return { allowed: true, retryAfterSec: 0 };
      const cutoff = now - rateWindowMs;
      const recent = (hitsByIp.get(ip) ?? []).filter((ts) => ts > cutoff);
      if (recent.length >= rateMaxRequests) {
        hitsByIp.set(ip, recent);
        const retryAfterSec = Math.max(1, Math.ceil((recent[0] + rateWindowMs - now) / 1000));
        return { allowed: false, retryAfterSec };
      }
      recent.push(now);
      hitsByIp.set(ip, recent);
      if (hitsByIp.size > 500) {
        for (const [k, list] of hitsByIp) {
          if (!list.some((ts) => ts > cutoff)) hitsByIp.delete(k);
        }
      }
      return { allowed: true, retryAfterSec: 0 };
    }
  };
}

const defaultStore = createMemoryStore();

function getAllowedOrigins(env = process.env) {
  const extra = String(env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set([...defaultAllowedOrigins, ...extra]);
}

function getClientIp(request) {
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get('x-forwarded-for');
  if (!forwarded) return '';
  return forwarded.split(',')[0].trim();
}

async function readJson(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let body = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) throw new RangeError('Request body too large');
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function formatSse(event, payload) {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function createImmediateSseResponse(payload, baseHeaders) {
  const headers = new Headers(baseHeaders);
  headers.set('Content-Type', 'text/event-stream; charset=utf-8');
  headers.set('X-Accel-Buffering', 'no');
  const body = (payload?.a2ui?.length ? formatSse('a2ui', { messages: payload.a2ui }) : '') + formatSse('done', payload);
  return new Response(body, { status: 200, headers });
}

function buildAiResponsePayload(result, question = '') {
  const a2ui = !result.draft && result.a2ui?.length
    ? result.a2ui
    : buildPortfolioA2ui({
        sourceIds: result.sourceIds,
        draft: result.draft,
        sender: result.sender,
        repoMetaByProjectId: result.repoMetaByProjectId,
        question,
        surfacePrefix: 'ai'
      });

  return {
    paragraphs: result.paragraphs,
    sources: citationsByIds(result.sourceIds),
    sourceIds: result.sourceIds,
    ...(result.draft ? { draft: result.draft } : {}),
    ...(result.sender ? { sender: result.sender } : {}),
    ...(a2ui?.length ? { a2ui } : {}),
    mode: 'ai'
  };
}

let cacheHitCounter = 0;

export const OFF_TOPIC_REFUSAL = {
  paragraphs: [
    'I only answer questions about Atul Kumar, his portfolio projects, tech stack, and how to reach him.'
  ],
  sources: [],
  sourceIds: [],
  mode: 'guard'
};

export async function handleChat(
  request,
  {
    guardQuestion,
    generateAnswer,
    store = defaultStore,
    env = process.env,
    logger = console
  }
) {
  const origin = request.headers.get('origin');
  const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' });
  const json = (body, status = 200) => Response.json(body, { status, headers });

  if (!getAllowedOrigins(env).has(origin)) {
    return json({ error: 'Open this chat from Atul’s portfolio.' }, 403);
  }
  headers.set('Access-Control-Allow-Origin', origin);

  if (request.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Accept');
    headers.set('Access-Control-Max-Age', '600');
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== 'POST') {
    headers.set('Allow', 'POST, OPTIONS');
    return json({ error: 'Use POST to ask a question.' }, 405);
  }

  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return json({ error: 'Expected an application/json request.' }, 415);
  }
  if (Number(request.headers.get('content-length')) > maxBodyBytes) {
    return json({ error: 'Your request is too large.' }, 413);
  }

  const rate = store.checkRateLimit(getClientIp(request));
  if (!rate.allowed) {
    headers.set('Retry-After', String(rate.retryAfterSec));
    return json({ error: 'Too many questions in a short time. Try again in a moment.' }, 429);
  }

  let parsed;
  try {
    parsed = inputSchema.safeParse(await readJson(request));
  } catch (error) {
    return error instanceof RangeError
      ? json({ error: 'Your request is too large.' }, 413)
      : json({ error: 'Couldn’t read that question.' }, 400);
  }
  if (!parsed.success) {
    return json({ error: 'Enter a question of 1–400 characters.' }, 400);
  }

  const { history, stream: requestedStream } = parsed.data;
  const wantsStream = requestedStream === true || (request.headers.get('accept') ?? '').includes('text/event-stream');

  let current = '';
  if ('action' in parsed.data) {
    const act = parsed.data.action.action;
    if (act.name === 'open_message_composer') {
      const draft = typeof act.context?.message === 'string' ? act.context.message.slice(0, 1000) : '';
      const sender = typeof act.context?.sender === 'string' ? act.context.sender.slice(0, 160) : '';
      const a2ui = buildPortfolioA2ui({ action: 'start_message', draft, sender, surfacePrefix: 'action' });
      const reply = {
        paragraphs: ['What would you like to tell Atul? You’ll see a draft before sending.'],
        sources: [],
        sourceIds: [],
        ...(draft ? { draft } : {}),
        ...(sender ? { sender } : {}),
        action: 'start_message',
        ...(a2ui?.length ? { a2ui } : {}),
        mode: 'fast'
      };
      return wantsStream ? createImmediateSseResponse(reply, headers) : json(reply);
    }

    const fromContext = typeof act.context?.question === 'string' ? act.context.question.trim() : '';
    const candidate = (fromContext || act.userMessage || '').trim();
    if (!candidate || candidate.length > 400) {
      return json({ error: 'Enter a question of 1–400 characters.' }, 400);
    }
    current = candidate;
  } else {
    current = parsed.data.question;
  }

  // Layer 1: Instant deterministic fast-path (0 AI tokens, <5ms).
  const fast = matchFastPath(current, history);
  if (fast) {
    return wantsStream ? createImmediateSseResponse(fast, headers) : json(fast);
  }

  // Layer 1.5: Warm-instance cache hit for normalized single-turn questions.
  const cacheKey = history.length === 0 ? normalizeCacheKey(current) : '';
  if (cacheKey) {
    const cached = store.getCached(cacheKey);
    if (cached) {
      cacheHitCounter = (cacheHitCounter + 1) % 1_000_000;
      const hit = {
        ...cached,
        ...(cached.a2ui?.length ? { a2ui: retargetA2uiSurfaceIds(cached.a2ui, `c${cacheHitCounter}`) } : {}),
        mode: 'cache'
      };
      return wantsStream ? createImmediateSseResponse(hit, headers) : json(hit);
    }
  }

  // Layer 1.75: Pre-flight Pattern A scope guardrail (blocks off-topic / strips hijacked parts).
  let effectiveQuestion = current;
  if (typeof guardQuestion === 'function') {
    const guard = await guardQuestion({ question: current, history }).catch((error) => {
      logger.warn?.('Portfolio chat guard failed; falling back to generator scope rules', {
        name: error?.name,
        message: error?.message
      });
      return { decision: 'allow', fallback: true };
    });

    if (guard?.decision === 'block') {
      if (cacheKey) store.setCached(cacheKey, OFF_TOPIC_REFUSAL);
      return wantsStream ? createImmediateSseResponse(OFF_TOPIC_REFUSAL, headers) : json(OFF_TOPIC_REFUSAL);
    }

    if (guard?.decision === 'partial' && typeof guard.cleanQuestion === 'string' && guard.cleanQuestion.trim()) {
      effectiveQuestion = guard.cleanQuestion.trim();
      const cleanedFast = matchFastPath(effectiveQuestion, history);
      if (cleanedFast) {
        if (cacheKey) store.setCached(cacheKey, cleanedFast);
        return wantsStream ? createImmediateSseResponse(cleanedFast, headers) : json(cleanedFast);
      }
    }
  }

  // Layer 2: Hybrid BM25 + alias RAG retrieval -> streaming or JSON AI generation.
  const notes = retrieveDocuments(effectiveQuestion, history, { limit: 4 });

  if (!wantsStream) {
    try {
      const result = await generateAnswer({ question: effectiveQuestion, history, notes });
      const payload = buildAiResponsePayload(result, effectiveQuestion);
      if (cacheKey && !result.draft) store.setCached(cacheKey, payload);
      return json(payload);
    } catch (error) {
      logger.error?.('Portfolio chat generation failed; falling back to curated notes', {
        name: error?.name,
        message: error?.message,
        status: error?.statusCode,
        provider: error?.provider,
        model: error?.model
      });
      // Layer 3: Automatic graceful fallback to curated portfolio notes.
      return json(buildFallbackAnswer(effectiveQuestion, history));
    }
  }

  // SSE streaming response.
  const sseHeaders = new Headers(headers);
  sseHeaders.set('Content-Type', 'text/event-stream; charset=utf-8');
  sseHeaders.set('X-Accel-Buffering', 'no');

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event, payload) => {
        controller.enqueue(encoder.encode(formatSse(event, payload)));
      };

      try {
        const result = await generateAnswer({
          question: effectiveQuestion,
          history,
          notes,
          onStatus(text) {
            send('status', { text });
          },
          onDelta(text) {
            send('delta', { text });
          }
        });
        const payload = buildAiResponsePayload(result, effectiveQuestion);
        if (cacheKey && !result.draft) store.setCached(cacheKey, payload);
        if (payload.a2ui?.length) send('a2ui', { messages: payload.a2ui });
        send('done', payload);
      } catch (error) {
        logger.error?.('Portfolio chat stream failed; falling back to curated notes', {
          name: error?.name,
          message: error?.message,
          status: error?.statusCode,
          provider: error?.provider,
          model: error?.model
        });
        const fallback = buildFallbackAnswer(effectiveQuestion, history);
        if (fallback.a2ui?.length) send('a2ui', { messages: fallback.a2ui });
        send('done', fallback);
      } finally {
        controller.close();
      }
    }
  });

  return new Response(stream, { status: 200, headers: sseHeaders });
}
