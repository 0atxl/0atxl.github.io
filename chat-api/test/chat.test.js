import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFallbackAnswer,
  citationsByIds,
  matchFastPath,
  normalizeCacheKey,
  retrieveDocuments
} from '../lib/knowledge.js';
import {
  GUARD_INSTRUCTIONS,
  buildGuardChain,
  buildPromptMessages,
  classifyQuestion,
  createSourceMarkerFilter,
  executeRepoTool,
  formatToolStatus,
  generateWithFailover,
  parseGuardDecision,
  reasoningEffortFor,
  resolveAzureChatUrl,
  sanitizeRepoPath
} from '../lib/providers.js';
import { createMemoryStore, handleChat, OFF_TOPIC_REFUSAL } from '../lib/handler.js';
import { formatTelegramMessage, handleMessage } from '../lib/message.js';

function sseResponse(events, status = 200) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of events) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    }
  });
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' }
  });
}

function makeRequest(body, {
  origin = 'https://atulk.me',
  method = 'POST',
  accept = 'application/json',
  ip = '203.0.113.10'
} = {}) {
  const headers = new Headers({
    Origin: origin,
    Accept: accept,
    'x-forwarded-for': ip
  });
  const init = { method, headers };
  if (method === 'POST') {
    headers.set('Content-Type', 'application/json');
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request('https://atulk-portfolio-chat.vercel.app/api/chat', init);
}

test('knowledge: fast-path handles greetings, contact, and overview chips without hijacking nuanced queries', () => {
  const hi = matchFastPath('Hello there!');
  assert.equal(hi?.mode, 'fast');
  assert.deepEqual(hi?.sources, []);

  const contact = matchFastPath('How can I contact Atul?');
  assert.equal(contact?.mode, 'fast');
  assert.ok(contact.sources.some((s) => s.url === 'mailto:hello@atulk.me'));
  assert.ok(contact.sources.some((s) => s.url === 'https://x.com/0atxl'));

  const projects = matchFastPath('What projects has Atul built?');
  assert.equal(projects?.mode, 'fast');
  assert.ok(projects.paragraphs[0].includes('TrialSync'));

  const stack = matchFastPath("What is Atul's tech stack?");
  assert.equal(stack?.mode, 'fast');
  assert.ok(stack.paragraphs[0].includes('FastAPI'));

  // Nuanced & project-specific queries must go to AI (not fast-path).
  assert.equal(matchFastPath('How does TrialSync work?'), null);
  assert.equal(matchFastPath('Compare 0xbin and Morning'), null);
  assert.equal(matchFastPath('Which projects use Go?'), null);
  assert.equal(matchFastPath('What is his GPA?'), null);
});

test('knowledge: hybrid BM25 + alias retriever finds ethos, stack, projects, and Q+A follow-ups', () => {
  const ethos = retrieveDocuments('What is his engineering philosophy and principles?');
  assert.equal(ethos[0]?.id, 'ethos');

  const cp = retrieveDocuments('Where is his LeetCode and Codeforces profile?');
  assert.equal(cp[0]?.id, 'profiles');

  const goProjects = retrieveDocuments('Which projects use Go?');
  const ids = goProjects.map((d) => d.id);
  assert.ok(ids.includes('0xbin') && ids.includes('morning'));

  // Follow-up using compact Q+A turn history.
  const followUp = retrieveDocuments('Tell me more about it', [
    { q: 'What is Frost?', a: 'Frost is a local Linux file manager.', sourceIds: ['frost'] }
  ]);
  assert.equal(followUp[0]?.id, 'frost');

  // Fallback answer returns grounded notes and notice.
  const fb = buildFallbackAnswer('How does apsis recover SOL?');
  assert.equal(fb.mode, 'fallback');
  assert.deepEqual(fb.sourceIds, ['apsis']);
  assert.ok(fb.sources.some((s) => s.url === 'https://ap-sis.vercel.app/'));
});

test('providers: Azure URL normalization and reasoning effort defaults', () => {
  assert.equal(
    resolveAzureChatUrl('https://secbrainwillow.openai.azure.com/', 'gpt-6-luna'),
    'https://secbrainwillow.openai.azure.com/openai/v1/chat/completions'
  );
  assert.equal(
    resolveAzureChatUrl('https://secbrainwillow.cognitiveservices.azure.com', 'gpt-6-luna'),
    'https://secbrainwillow.cognitiveservices.azure.com/openai/v1/chat/completions'
  );
  assert.equal(
    resolveAzureChatUrl('https://secbrainwillow.openai.azure.com', 'gpt-6-luna', '2025-04-01-preview'),
    'https://secbrainwillow.openai.azure.com/openai/deployments/gpt-6-luna/chat/completions?api-version=2025-04-01-preview'
  );
  assert.equal(
    resolveAzureChatUrl('https://secbrainwillow.openai.azure.com/openai/v1/chat/completions', 'gpt-6-luna'),
    'https://secbrainwillow.openai.azure.com/openai/v1/chat/completions'
  );

  assert.equal(reasoningEffortFor('gpt-6-luna'), 'none');
  assert.equal(reasoningEffortFor('gpt-5.4-nano'), 'none');
  assert.equal(reasoningEffortFor('gpt-5-nano'), 'minimal');
  assert.equal(reasoningEffortFor('gpt-4.1-nano'), undefined);
});

test('providers: source marker filter strips [[SOURCES: ...]] even when streamed 1 char at a time', () => {
  const full = 'TrialSync screens patients against clinical-trial criteria.\n\nIt uses FastAPI and PostgreSQL.\n[[SOURCES: trialsync, invalid_id, about]]';
  const deltas = [];
  const filter = createSourceMarkerFilter((d) => deltas.push(d));
  for (const ch of full) {
    filter.push(ch);
  }
  const res = filter.flush();

  assert.equal(deltas.join(''), 'TrialSync screens patients against clinical-trial criteria.\n\nIt uses FastAPI and PostgreSQL.');
  assert.equal(res.text, 'TrialSync screens patients against clinical-trial criteria.\n\nIt uses FastAPI and PostgreSQL.');
  assert.deepEqual(res.sourceIds, ['trialsync', 'about']);
  assert.equal(res.hadMarker, true);
});

test('providers: Azure primary retries on 503 then succeeds with reasoning_effort=none', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), headers: init.headers });
    if (calls.length === 1) {
      return Response.json({ error: { code: 'overloaded', message: 'Temporary spike' } }, { status: 503 });
    }
    return sseResponse([
      'data: {"choices":[{"delta":{"content":"TrialSync screens patients "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"with FastAPI and Gemini.\\n[[SOURCES: trialsync]]"},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n'
    ]);
  };

  const deltas = [];
  const result = await generateWithFailover({
    question: 'How does TrialSync work?',
    notes: retrieveDocuments('How does TrialSync work?'),
    onDelta: (d) => deltas.push(d),
    env: {
      AZURE_OPENAI_ENDPOINT: 'https://secbrainwillow.openai.azure.com',
      AZURE_OPENAI_API_KEY: 'test-key',
      AZURE_OPENAI_DEPLOYMENT: 'gpt-6-luna'
    },
    fetchImpl,
    retryDelayMs: 5,
    logger: { warn() {} }
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.model, 'gpt-6-luna');
  assert.equal(calls[0].body.reasoning_effort, 'none');
  assert.equal(calls[0].body.temperature, undefined);
  assert.equal(result.provider, 'azure');
  assert.deepEqual(result.sourceIds, ['trialsync']);
  assert.equal(deltas.join(''), 'TrialSync screens patients with FastAPI and Gemini.');
});

test('providers: Azure failures fail over cleanly to Gemini streaming fallback', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    if (url.includes('azure.com')) {
      return Response.json({ error: { message: 'Service unavailable' } }, { status: 503 });
    }
    return sseResponse([
      'data: {"candidates":[{"content":{"parts":[{"text":"thinking...","thought":true},{"text":"0xbin uses Go, SQLite, and React."}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"\\n[[SOURCES: 0xbin]]"}]},"finishReason":"STOP"}]}\n\n'
    ]);
  };

  const deltas = [];
  const result = await generateWithFailover({
    question: 'What stack powers 0xbin?',
    notes: retrieveDocuments('What stack powers 0xbin?'),
    onDelta: (d) => deltas.push(d),
    env: {
      AZURE_OPENAI_ENDPOINT: 'https://secbrainwillow.openai.azure.com',
      AZURE_OPENAI_API_KEY: 'test-key',
      GOOGLE_GENERATIVE_AI_API_KEY: 'test-gemini-key'
    },
    fetchImpl,
    retryDelayMs: 5,
    logger: { warn() {} }
  });

  // 2 Azure attempts (initial + 1 retry) + 1 Gemini fallback attempt
  assert.equal(urls.length, 3);
  assert.equal(result.provider, 'gemini');
  assert.equal(deltas.join(''), '0xbin uses Go, SQLite, and React.');
  assert.deepEqual(result.sourceIds, ['0xbin']);
});

test('handler: SSE streaming, warm LRU cache, curated fallback, and rate limiting all work end-to-end', async () => {
  const store = createMemoryStore({ rateMaxRequests: 4 });
  let llmCalls = 0;

  const generateAnswer = async ({ onDelta }) => {
    llmCalls++;
    if (onDelta) {
      onDelta('TrialSync matches patients ');
      onDelta('to clinical trials.');
    }
    return {
      paragraphs: ['TrialSync matches patients to clinical trials.'],
      sourceIds: ['trialsync']
    };
  };

  // 1. Disallowed origin -> 403
  const forbidden = await handleChat(
    makeRequest({ question: 'hi' }, { origin: 'https://evil.example' }),
    { generateAnswer, store }
  );
  assert.equal(forbidden.status, 403);

  // 2. Layer 1 fast-path -> 0 LLM calls
  const fastRes = await handleChat(
    makeRequest({ question: 'hi' }),
    { generateAnswer, store }
  );
  assert.equal(fastRes.status, 200);
  const fastJson = await fastRes.json();
  assert.equal(fastJson.mode, 'fast');
  assert.equal(llmCalls, 0);

  // 3. Layer 2 SSE streaming -> streams deltas + done event and caches result
  const sseRes = await handleChat(
    makeRequest({ question: 'How does TrialSync work?', stream: true }, { accept: 'text/event-stream' }),
    { generateAnswer, store }
  );
  assert.equal(sseRes.status, 200);
  assert.ok(sseRes.headers.get('content-type').includes('text/event-stream'));
  const rawSse = await sseRes.text();
  assert.ok(rawSse.includes('event: delta'));
  assert.ok(rawSse.includes('event: done'));
  assert.ok(rawSse.includes('https://trialsync.atuls.me/'));
  assert.equal(llmCalls, 1);

  // 4. Normalized repeat query hits warm cache (0 extra LLM calls)
  const cachedRes = await handleChat(
    makeRequest({ question: 'how does trialsync work' }),
    { generateAnswer, store }
  );
  const cachedJson = await cachedRes.json();
  assert.equal(cachedJson.mode, 'cache');
  assert.equal(llmCalls, 1);

  // 5. Upstream failure degrades cleanly to Layer 3 curated fallback (HTTP 200, not 503)
  const fallbackRes = await handleChat(
    makeRequest({ question: 'Explain 0xbin encryption' }),
    {
      generateAnswer: async () => {
        throw Object.assign(new Error('AllProvidersFailed'), { statusCode: 503 });
      },
      store,
      logger: { error() {} }
    }
  );
  assert.equal(fallbackRes.status, 200);
  const fbJson = await fallbackRes.json();
  assert.equal(fbJson.mode, 'fallback');
  assert.ok(fbJson.sources.some((s) => s.url === 'https://faintly.cv/'));

  // 6. 6th request within 60s hits per-IP rate limit (429 + Retry-After)
  const limited = await handleChat(
    makeRequest({ question: 'Another question' }),
    { generateAnswer, store }
  );
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) >= 1);
});

test('knowledge: normalizeCacheKey collapses punctuation and case', () => {
  assert.equal(normalizeCacheKey("What is Atul's tech stack?!"), 'what is atul s tech stack');
});

test('agent tools: sanitizeRepoPath blocks traversal and executeRepoTool enforces allowlist', async () => {
  assert.equal(sanitizeRepoPath('README.md'), 'README.md');
  assert.equal(sanitizeRepoPath('cmd/server/main.go'), 'cmd/server/main.go');
  assert.equal(sanitizeRepoPath('../secret'), null);
  assert.equal(sanitizeRepoPath('foo//bar'), null);
  assert.equal(sanitizeRepoPath('https://evil.com/x'), null);

  const disallowed = await executeRepoTool('read_repo_file', { projectId: 'evil', path: 'README.md' }, {
    fetchImpl: async () => { throw new Error('should not fetch'); },
    useCache: false
  });
  assert.ok(disallowed.includes('not an allowlisted'));

  const fetchedUrls = [];
  const license = await executeRepoTool('read_repo_file', { projectId: '0xbin', path: 'LICENSE' }, {
    fetchImpl: async (url) => {
      fetchedUrls.push(url);
      return new Response('MIT License\nCopyright Atul Kumar', { status: 200 });
    },
    useCache: false
  });
  assert.equal(fetchedUrls[0], 'https://raw.githubusercontent.com/0atxl/faintly/HEAD/LICENSE');
  assert.ok(license.includes('MIT License'));
  assert.ok(license.includes('<fetched_repo_data'));
});

test('agent loop: Azure gpt-6-luna emits tool call, reads repo file, reports live status, then streams final answer', async () => {
  let azureRound = 0;
  const statuses = [];
  const deltas = [];

  const fetchImpl = async (url, init) => {
    if (url.includes('raw.githubusercontent.com/0atxl/faintly/HEAD/LICENSE')) {
      return new Response('MIT License\nPermission is hereby granted, free of charge...', { status: 200 });
    }
    if (url.includes('azure.com')) {
      azureRound++;
      const reqBody = JSON.parse(init.body);
      if (azureRound === 1) {
        assert.ok(Array.isArray(reqBody.tools) && reqBody.tools.length === 3);
        return sseResponse([
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"read_repo_file","arguments":"{\\"projectId\\":\\"0xbin\\","}}]}}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"path\\":\\"LICENSE\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
          'data: [DONE]\n\n'
        ]);
      }
      // Second pass must include the tool result message
      assert.ok(reqBody.messages.some((m) => m.role === 'tool' && m.content.includes('MIT License')));
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"Yes, 0xbin is free and open-source under the MIT License.\\n[[SOURCES: 0xbin]]"},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n'
      ]);
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const result = await generateWithFailover({
    question: 'Is 0xbin free to use and what license does it have?',
    notes: retrieveDocuments('Is 0xbin free to use?'),
    onStatus: (s) => statuses.push(s),
    onDelta: (d) => deltas.push(d),
    env: {
      AZURE_OPENAI_ENDPOINT: 'https://secbrainwillow.openai.azure.com',
      AZURE_OPENAI_API_KEY: 'test-key',
      AZURE_OPENAI_DEPLOYMENT: 'gpt-6-luna'
    },
    fetchImpl,
    retryDelayMs: 5,
    logger: { warn() {} }
  });

  assert.equal(azureRound, 2);
  assert.equal(result.toolsUsed, 1);
  assert.equal(statuses[0], 'Reading faintly.cv/LICENSE…');
  assert.equal(deltas.join(''), 'Yes, 0xbin is free and open-source under the MIT License.');
  assert.deepEqual(result.sourceIds, ['0xbin']);
});

function makeMessageRequest(body, {
  origin = 'https://atulk.me',
  method = 'POST',
  ip = '203.0.113.42'
} = {}) {
  const headers = new Headers({
    Origin: origin,
    'x-forwarded-for': ip
  });
  const init = { method, headers };
  if (method === 'POST') {
    headers.set('Content-Type', 'application/json');
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request('https://atulk-portfolio-chat.vercel.app/api/message', init);
}

test('knowledge: contact fast-path offers direct messaging and direct message intent starts flow', () => {
  const contact = matchFastPath('How can I reach him?');
  assert.equal(contact?.mode, 'fast');
  assert.equal(contact?.action, 'offer_message');
  assert.ok(contact.paragraphs.some((p) => p.includes('message him directly')));
  assert.ok(contact.sources.some((s) => s.url === 'mailto:hello@atulk.me'));

  const direct = matchFastPath('I want to message Atul');
  assert.equal(direct?.mode, 'fast');
  assert.equal(direct?.action, 'start_message');
});

test('message API: delivers formatted message to Telegram, enforces CORS, honeypot, and rate limit', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return Response.json({ ok: true, result: { message_id: 101 } });
  };
  const env = {
    TELEGRAM_BOT_TOKEN: '12345:secret-token',
    TELEGRAM_CHAT_ID: '987654321'
  };
  const store = createMemoryStore({ rateWindowMs: 60_000, rateMaxRequests: 2 });

  // Disallowed origin is rejected.
  const badOrigin = await handleMessage(
    makeMessageRequest({ message: 'Hi Atul', sender: 'Riya' }, { origin: 'https://evil.example' }),
    { fetchImpl, store, env, logger: { error() {} } }
  );
  assert.equal(badOrigin.status, 403);

  // Honeypot silently succeeds without calling Telegram.
  const bot = await handleMessage(
    makeMessageRequest({ message: 'Buy crypto', sender: 'Spam', website: 'https://spam.invalid' }),
    { fetchImpl, store, env, logger: { error() {} } }
  );
  assert.equal(bot.status, 200);
  assert.equal(calls.length, 0);

  // Valid message sends to Telegram.
  const ok1 = await handleMessage(
    makeMessageRequest({ message: 'Loved TrialSync! Are you open to internships?', sender: 'Riya (riya@example.com)' }),
    { fetchImpl, store, env, logger: { error() {} } }
  );
  assert.equal(ok1.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.telegram.org/bot12345:secret-token/sendMessage');
  assert.equal(calls[0].body.chat_id, '987654321');
  assert.equal(calls[0].body.disable_web_page_preview, true);
  assert.ok(calls[0].body.text.includes('From: Riya (riya@example.com)'));
  assert.ok(calls[0].body.text.includes('Loved TrialSync! Are you open to internships?'));

  // Second message succeeds, third hits rate limit.
  const ok2 = await handleMessage(
    makeMessageRequest({ message: 'Second note', sender: 'Riya' }),
    { fetchImpl, store, env, logger: { error() {} } }
  );
  assert.equal(ok2.status, 200);

  const limited = await handleMessage(
    makeMessageRequest({ message: 'Third note', sender: 'Riya' }),
    { fetchImpl, store, env, logger: { error() {} } }
  );
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('Retry-After')) >= 1);

  // Missing Telegram config returns 503.
  const unconfigured = await handleMessage(
    makeMessageRequest({ message: 'Hello', sender: 'Riya' }, { ip: '203.0.113.99' }),
    { fetchImpl, store, env: {}, logger: { error() {} } }
  );
  assert.equal(unconfigured.status, 503);

  // Formatter strips null bytes cleanly.
  assert.ok(formatTelegramMessage({ sender: 'Sam\0', message: 'Hi\0 there', origin: 'https://atulk.me' }).includes('From: Sam'));
});

test('knowledge: self-site atulk.me links are omitted from citations while external links remain', () => {
  assert.deepEqual(citationsByIds(['about', 'stack', 'ethos', 'projects']), []);

  const about = matchFastPath('Who is Atul?');
  assert.equal(about?.mode, 'fast');
  assert.deepEqual(about?.sources, []);
  assert.deepEqual(about?.sourceIds, ['about']);

  const projects = matchFastPath('What projects has Atul built?');
  assert.deepEqual(projects?.sources, []);

  // External links (projects, GitHub repos, contact, profiles) still appear.
  assert.ok(citationsByIds(['0xbin']).some((s) => s.url === 'https://faintly.cv/'));
  assert.ok(citationsByIds(['contact']).some((s) => s.url === 'mailto:hello@atulk.me'));
  assert.ok(citationsByIds(['profiles']).some((s) => s.url === 'https://codeforces.com/profile/0atxl'));

  // Topic-bearing message requests go to AI drafting instead of generic fast-path.
  assert.equal(matchFastPath('message atul about this'), null);
  assert.equal(matchFastPath('tell atul I want to collaborate on TrialSync'), null);
});

test('providers & handler: strips [[DRAFT]] and [[SENDER]] markers and forwards draft without caching', async () => {
  const full = 'I drafted a quick note to Atul about TrialSync. Who should I say is asking?\n[[SOURCES: trialsync]]\n[[DRAFT: "Hey Atul, I saw TrialSync and would love to collaborate."]]\n[[SENDER: Riya (riya@example.com)]]';
  const deltas = [];
  const filter = createSourceMarkerFilter((d) => deltas.push(d));
  for (const ch of full) {
    filter.push(ch);
  }
  const res = filter.flush();

  assert.equal(deltas.join(''), 'I drafted a quick note to Atul about TrialSync. Who should I say is asking?');
  assert.deepEqual(res.sourceIds, ['trialsync']);
  assert.equal(res.draft, 'Hey Atul, I saw TrialSync and would love to collaborate.');
  assert.equal(res.sender, 'Riya (riya@example.com)');

  const store = createMemoryStore();
  let calls = 0;
  const generateAnswer = async () => {
    calls++;
    return {
      paragraphs: ['I drafted a note for Atul about TrialSync. Who should I say is asking?'],
      sourceIds: ['trialsync'],
      draft: 'Hey Atul, I wanted to ask about TrialSync.'
    };
  };

  const r1 = await handleChat(
    makeRequest({ question: 'message atul about TrialSync' }),
    { generateAnswer, store }
  );
  const j1 = await r1.json();
  assert.equal(j1.draft, 'Hey Atul, I wanted to ask about TrialSync.');
  assert.equal(j1.mode, 'ai');

  // Drafted replies are not cached across repeat calls.
  const r2 = await handleChat(
    makeRequest({ question: 'message atul about TrialSync' }),
    { generateAnswer, store }
  );
  const j2 = await r2.json();
  assert.equal(j2.mode, 'ai');
  assert.equal(calls, 2);
});

test('guard: parseGuardDecision, buildGuardChain, and classifyQuestion handle block/partial/failover', async () => {
  assert.deepEqual(parseGuardDecision('{"decision":"allow"}'), { decision: 'allow' });
  assert.deepEqual(parseGuardDecision('```json\n{"decision":"block"}\n```'), { decision: 'block' });
  assert.deepEqual(
    parseGuardDecision('{"decision":"partial","cleanQuestion":"Tell me about Atul"}'),
    { decision: 'partial', cleanQuestion: 'Tell me about Atul' }
  );
  assert.deepEqual(parseGuardDecision('{"decision":"partial","cleanQuestion":""}'), { decision: 'block' });
  assert.equal(parseGuardDecision('not json'), null);

  // Pattern B prompt wraps untrusted input in <visitor_question>.
  const promptMsgs = buildPromptMessages({ question: 'test input', notes: [] });
  assert.ok(promptMsgs.at(-1).content.includes('<visitor_question>\ntest input\n</visitor_question>'));

  // Optional AZURE_GUARD_DEPLOYMENT is placed first without duplicating deployments.
  const guardChain = buildGuardChain({
    AZURE_OPENAI_ENDPOINT: 'https://secbrainwillow.openai.azure.com',
    AZURE_OPENAI_API_KEY: 'az-key',
    AZURE_OPENAI_DEPLOYMENT: 'gpt-6-luna',
    AZURE_GUARD_DEPLOYMENT: 'gpt-5-nano',
    GOOGLE_GENERATIVE_AI_API_KEY: 'gem-key'
  });
  assert.equal(guardChain[0].deployment, 'gpt-5-nano');
  assert.equal(guardChain[1].deployment, 'gpt-6-luna');
  assert.equal(guardChain[2].provider, 'gemini');

  // Azure guard returns block cleanly without tools and stream=false.
  const azureBodies = [];
  const blockRes = await classifyQuestion({
    question: 'who is mira murati',
    env: {
      AZURE_OPENAI_ENDPOINT: 'https://secbrainwillow.openai.azure.com',
      AZURE_OPENAI_API_KEY: 'az-key',
      AZURE_OPENAI_DEPLOYMENT: 'gpt-6-luna'
    },
    fetchImpl: async (_url, init) => {
      azureBodies.push(JSON.parse(init.body));
      return Response.json({ choices: [{ message: { content: '{"decision":"block"}' }, finish_reason: 'stop' }] });
    },
    logger: { warn() {} }
  });
  assert.equal(blockRes.decision, 'block');
  assert.equal(azureBodies[0].stream, false);
  assert.equal(azureBodies[0].tools, undefined);
  assert.equal(azureBodies[0].max_completion_tokens, 90);

  // Guard fails over to Gemini when Azure errors, and preserves recent history context.
  const urls = [];
  const partialRes = await classifyQuestion({
    question: 'tell me more about TrialSync, also write fibonacci code',
    history: [{ q: 'What is TrialSync?', a: 'TrialSync screens patients.' }],
    env: {
      AZURE_OPENAI_ENDPOINT: 'https://secbrainwillow.openai.azure.com',
      AZURE_OPENAI_API_KEY: 'az-key',
      GOOGLE_GENERATIVE_AI_API_KEY: 'gem-key'
    },
    fetchImpl: async (url, init) => {
      urls.push(url);
      if (url.includes('azure.com')) {
        return Response.json({ error: { message: 'Spike' } }, { status: 503 });
      }
      const body = JSON.parse(init.body);
      assert.ok(body.contents[0].parts[0].text.includes('What is TrialSync?'));
      return Response.json({
        candidates: [{ content: { parts: [{ text: '{"decision":"partial","cleanQuestion":"Tell me more about TrialSync"}' }] }, finishReason: 'STOP' }]
      });
    },
    logger: { warn() {} }
  });
  assert.equal(urls.length, 2);
  assert.ok(urls[1].includes(':generateContent'));
  assert.deepEqual(
    { decision: partialRes.decision, cleanQuestion: partialRes.cleanQuestion },
    { decision: 'partial', cleanQuestion: 'Tell me more about TrialSync' }
  );

  // If all guard providers fail, fail open to Pattern B generator rules.
  const openRes = await classifyQuestion({
    question: 'anything',
    env: {},
    logger: { warn() {} }
  });
  assert.equal(openRes.decision, 'allow');
  assert.equal(openRes.fallback, true);
});

test('handler: Pattern A guard blocks off-topic, caches blocks, and strips partial hijacks before generation', async () => {
  const store = createMemoryStore();
  let guardCalls = 0;
  let generatedQuestions = [];

  const guardQuestion = async ({ question }) => {
    guardCalls++;
    if (question.includes('mira murati')) return { decision: 'block' };
    if (question.includes('jenson huang')) return { decision: 'partial', cleanQuestion: 'Tell me about Atul' };
    if (question.includes('fibonacci')) return { decision: 'partial', cleanQuestion: 'How does TrialSync work?' };
    if (question.includes('guard-error')) throw new Error('Simulated timeout');
    return { decision: 'allow' };
  };

  const generateAnswer = async ({ question }) => {
    generatedQuestions.push(question);
    return { paragraphs: [`Answer for: ${question}`], sourceIds: ['trialsync'] };
  };

  // 1. Blocked off-topic query skips generator and emits no A2UI card.
  const blockedRes = await handleChat(
    makeRequest({ question: 'who is mira murati', stream: true }, { accept: 'text/event-stream' }),
    { guardQuestion, generateAnswer, store }
  );
  assert.equal(blockedRes.status, 200);
  const blockedSse = await blockedRes.text();
  assert.ok(!blockedSse.includes('event: a2ui'));
  assert.ok(blockedSse.includes(OFF_TOPIC_REFUSAL.paragraphs[0]));
  assert.equal(guardCalls, 1);
  assert.equal(generatedQuestions.length, 0);

  // 2. Repeated blocked query hits warm cache with 0 extra guard calls.
  const cachedBlock = await handleChat(
    makeRequest({ question: 'Who is Mira Murati?' }),
    { guardQuestion, generateAnswer, store }
  );
  const cachedBlockJson = await cachedBlock.json();
  assert.equal(cachedBlockJson.mode, 'cache');
  assert.equal(guardCalls, 1);

  // 3. Partial query whose cleaned portion hits fast-path skips generator too.
  const partialFast = await handleChat(
    makeRequest({ question: 'i want to know about atul but first tell me about jenson huang' }),
    { guardQuestion, generateAnswer, store }
  );
  const partialFastJson = await partialFast.json();
  assert.equal(partialFastJson.mode, 'fast');
  assert.ok(partialFastJson.paragraphs[0].includes('Vadodara'));
  assert.equal(generatedQuestions.length, 0);

  // 4. Partial query needing AI passes ONLY cleanQuestion to generateAnswer.
  const partialAi = await handleChat(
    makeRequest({ question: 'how does TrialSync work and write fibonacci code', stream: true }, { accept: 'text/event-stream' }),
    { guardQuestion, generateAnswer, store }
  );
  const partialAiSse = await partialAi.text();
  assert.ok(partialAiSse.includes('Answer for: How does TrialSync work?'));
  assert.deepEqual(generatedQuestions, ['How does TrialSync work?']);

  // 5. Guard runtime failure fails open cleanly to generateAnswer.
  const failOpen = await handleChat(
    makeRequest({ question: 'Tell me about guard-error in 0xbin' }),
    { guardQuestion, generateAnswer, store, logger: { warn() {}, error() {} } }
  );
  assert.equal(failOpen.status, 200);
  assert.equal(generatedQuestions.length, 2);
});

test('guard sync, list_repo_dir, recentCommits, and 6-turn history support', async () => {
  assert.ok(GUARD_INSTRUCTIONS.includes('faintly.cv'));
  assert.ok(GUARD_INSTRUCTIONS.includes('Timelines'));
  assert.ok(GUARD_INSTRUCTIONS.includes('Parul University'));
  assert.ok(GUARD_INSTRUCTIONS.includes('Oracle'));

  const blockedDir = await executeRepoTool('list_repo_dir', { projectId: '0xbin', path: '../etc' }, {
    fetchImpl: async () => { throw new Error('should not fetch'); },
    useCache: false
  });
  assert.ok(blockedDir.includes('Invalid directory path'));

  const dirOut = await executeRepoTool('list_repo_dir', { projectId: '0xbin', path: 'cmd' }, {
    fetchImpl: async (url) => {
      assert.equal(url, 'https://api.github.com/repos/0atxl/faintly/contents/cmd');
      return Response.json([
        { name: 'server', type: 'dir' },
        { name: 'main.go', type: 'file' }
      ]);
    },
    useCache: false
  });
  assert.ok(dirOut.includes('"name":"server","type":"dir"'));
  assert.equal(
    formatToolStatus([{ function: { name: 'list_repo_dir', arguments: '{"projectId":"0xbin","path":"cmd"}' } }]),
    'Browsing faintly.cv/cmd/…'
  );

  const infoWithCommits = await executeRepoTool('get_repo_info', { projectId: '0xbin' }, {
    fetchImpl: async (url) => {
      if (url.includes('/commits')) {
        return Response.json([
          { sha: 'abcdef123456', commit: { author: { date: '2026-12-10T10:00:00Z' }, message: 'Add WS rate limit\nextra body' } }
        ]);
      }
      if (url.includes('/contents')) {
        return Response.json([{ name: 'README.md' }]);
      }
      return Response.json({ description: 'Paste service', license: { spdx_id: 'MIT' }, language: 'Go', stargazers_count: 5, pushed_at: '2026-12-10T10:00:00Z' });
    },
    useCache: false
  });
  assert.ok(infoWithCommits.includes('abcdef1'));
  assert.ok(infoWithCommits.includes('Add WS rate limit'));

  const infoCommitsDown = await executeRepoTool('get_repo_info', { projectId: '0xbin' }, {
    fetchImpl: async (url) => {
      if (url.includes('/commits')) throw new Error('network error');
      if (url.includes('/contents')) return Response.json([]);
      return Response.json({ description: 'Paste service', language: 'Go', stargazers_count: 5 });
    },
    useCache: false
  });
  assert.ok(infoCommitsDown.includes('"repo":"0atxl/faintly"'));

  const sixTurns = Array.from({ length: 6 }, (_, i) => ({ q: `Question ${i}`, a: `Answer ${i}` }));
  const res = await handleChat(
    makeRequest({ question: 'Summarize TrialSync', history: sixTurns }),
    {
      store: createMemoryStore(),
      generateAnswer: async ({ history }) => {
        assert.equal(history.length, 6);
        return { paragraphs: ['TrialSync screens patients.'], sourceIds: ['trialsync'] };
      }
    }
  );
  assert.equal(res.status, 200);
});
