import { z } from 'zod';
import { buildPortfolioA2ui, citationsByIds } from './knowledge.js';

const defaultAllowedOrigins = [
  'https://atulk.me',
  'https://www.atulk.me',
  'https://0atxl.github.io'
];

const questionSchema = z.string().trim().min(1).max(500);
const draftSchema = z.strictObject({
  message: z.string().trim().max(1000).optional(),
  sender: z.string().trim().max(160).optional()
});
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
    userMessage: z.string().trim().max(500).optional(),
    context: z.record(z.string(), z.unknown()).default({})
  })
});

const inputSchema = z.union([
  z.strictObject({
    question: questionSchema,
    history: z.array(turnSchema).max(10).default([]),
    draft: draftSchema.optional(),
    stream: z.boolean().optional()
  }),
  z.strictObject({
    action: a2uiActionEnvelopeSchema,
    history: z.array(turnSchema).max(10).default([]),
    draft: draftSchema.optional(),
    stream: z.boolean().optional()
  })
]);

const maxBodyBytes = 16_384;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 25;

export function createMemoryStore({
  rateWindowMs = RATE_WINDOW_MS,
  rateMaxRequests = RATE_MAX_REQUESTS
} = {}) {
  const hitsByIp = new Map();

  return {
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

function buildAiResponsePayload(result, question = '') {
  const skipA2ui = Boolean(result.draft || result.clearDraft);
  const a2ui = skipA2ui
    ? undefined
    : (result.a2ui?.length
        ? result.a2ui
        : buildPortfolioA2ui({
            sourceIds: result.sourceIds,
            draft: result.draft,
            repoMetaByProjectId: result.repoMetaByProjectId,
            question,
            surfacePrefix: 'ai'
          }));

  return {
    paragraphs: result.paragraphs,
    sources: citationsByIds(result.sourceIds),
    sourceIds: result.sourceIds,
    ...(result.clearDraft ? { clearDraft: true } : {}),
    ...(result.draft ? { draft: result.draft } : {}),
    ...(result.sender ? { sender: result.sender } : {}),
    ...(a2ui?.length ? { a2ui } : {}),
    mode: 'ai'
  };
}

export const UNAVAILABLE_REPLY = {
  paragraphs: ['Live assistant is temporarily unavailable. You can reach Atul directly at hello@atulk.me.'],
  sources: [{ title: 'Email', url: 'mailto:hello@atulk.me' }],
  sourceIds: [],
  mode: 'error'
};

export async function handleChat(
  request,
  {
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
    return json({ error: 'Enter a question of 1–500 characters.' }, 400);
  }

  const { history, draft = null, stream: requestedStream } = parsed.data;
  const wantsStream = requestedStream === true || (request.headers.get('accept') ?? '').includes('text/event-stream');

  let current = '';
  if ('action' in parsed.data) {
    const act = parsed.data.action.action;
    if (act.name === 'open_message_composer') {
      current = 'I want to leave Atul a message.';
    } else {
      const fromContext = typeof act.context?.question === 'string' ? act.context.question.trim() : '';
      const candidate = (fromContext || act.userMessage || '').trim();
      if (!candidate || candidate.length > 500) {
        return json({ error: 'Enter a question of 1–500 characters.' }, 400);
      }
      current = candidate;
    }
  } else {
    current = parsed.data.question;
  }

  if (!wantsStream) {
    try {
      const result = await generateAnswer({ question: current, history, draft });
      return json(buildAiResponsePayload(result, current));
    } catch (error) {
      logger.error?.('Portfolio chat generation failed', {
        name: error?.name,
        message: error?.message,
        status: error?.statusCode,
        provider: error?.provider,
        model: error?.model
      });
      return json(UNAVAILABLE_REPLY);
    }
  }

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
          question: current,
          history,
          draft,
          onStatus(text) {
            send('status', { text });
          },
          onDelta(text) {
            send('delta', { text });
          }
        });
        const payload = buildAiResponsePayload(result, current);
        if (payload.a2ui?.length) send('a2ui', { messages: payload.a2ui });
        send('done', payload);
      } catch (error) {
        logger.error?.('Portfolio chat stream failed', {
          name: error?.name,
          message: error?.message,
          status: error?.statusCode,
          provider: error?.provider,
          model: error?.model
        });
        send('done', UNAVAILABLE_REPLY);
      } finally {
        controller.close();
      }
    }
  });

  return new Response(stream, { status: 200, headers: sseHeaders });
}
