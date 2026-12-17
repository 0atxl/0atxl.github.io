import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore, handleChat, UNAVAILABLE_REPLY } from '../lib/handler.js';
import {
  buildPromptMessages,
  createSourceMarkerFilter,
  executeRepoTool,
  sanitizeRepoPath
} from '../lib/providers.js';
import { buildPortfolioA2ui, isAllowlistedPortfolioUrl } from '../lib/knowledge.js';
import { extractA2uiFromMarkerBuffer } from '../lib/a2ui.js';
import { handleMessage } from '../lib/message.js';

const ORIGIN = 'https://atulk.me';

function makeChatRequest(body, { origin = ORIGIN, accept = 'application/json', ip = '203.0.113.10' } = {}) {
  return new Request('https://atulk-portfolio-chat.vercel.app/api/chat', {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      Accept: accept,
      'x-real-ip': ip
    },
    body: JSON.stringify(body)
  });
}

function makeMessageRequest(body, { origin = ORIGIN, ip = '203.0.113.20' } = {}) {
  return new Request('https://atulk-portfolio-chat.vercel.app/api/message', {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      'x-real-ip': ip
    },
    body: JSON.stringify(body)
  });
}

test('handleChat enforces origin allowlist, input bounds, and rate limiting', async () => {
  const store = createMemoryStore({ rateWindowMs: 60_000, rateMaxRequests: 1 });
  const generateAnswer = async () => ({ paragraphs: ['Hi!'], sourceIds: [] });

  const badOrigin = await handleChat(
    makeChatRequest({ question: 'Hi' }, { origin: 'https://evil.example' }),
    { generateAnswer, store }
  );
  assert.equal(badOrigin.status, 403);

  const badDraft = await handleChat(
    makeChatRequest({ question: 'Hi', draft: { message: 'ok', extra: 'nope' } }, { ip: '203.0.113.11' }),
    { generateAnswer, store }
  );
  assert.equal(badDraft.status, 400);

  const ok = await handleChat(makeChatRequest({ question: 'Hi' }), { generateAnswer, store });
  assert.equal(ok.status, 200);

  const limited = await handleChat(makeChatRequest({ question: 'Again' }), { generateAnswer, store });
  assert.equal(limited.status, 429);
});

test('handleChat forwards history and draft for JSON and SSE, and returns UNAVAILABLE_REPLY on error', async () => {
  let received = null;
  const draft = { message: 'Hi Atul, interested in faintly.cv for 600.', sender: 'Arvind' };
  const history = [{ q: 'Tell me about faintly.cv', a: 'Encrypted paste sharing in Go.', sourceIds: ['0xbin'] }];

  const jsonRes = await handleChat(
    makeChatRequest({ question: 'change name to puja', history, draft }),
    {
      store: createMemoryStore(),
      generateAnswer: async (args) => {
        received = args;
        return {
          paragraphs: ['Updated your draft sender.'],
          sourceIds: [],
          draft: draft.message,
          sender: 'Puja'
        };
      }
    }
  );
  assert.equal(jsonRes.status, 200);
  assert.deepEqual(received.draft, draft);
  assert.deepEqual(received.history, history);
  const jsonBody = await jsonRes.json();
  assert.equal(jsonBody.mode, 'ai');
  assert.equal(jsonBody.sender, 'Puja');
  assert.equal(jsonBody.a2ui, undefined);

  const sseRes = await handleChat(
    makeChatRequest({ question: 'What is TrialSync?', stream: true }, { accept: 'text/event-stream' }),
    {
      store: createMemoryStore(),
      generateAnswer: async ({ onStatus, onDelta }) => {
        onStatus('Reading TrialSync GitHub…');
        onDelta('TrialSync checks eligibility.');
        return { paragraphs: ['TrialSync checks eligibility.'], sourceIds: ['trialsync'] };
      }
    }
  );
  assert.equal(sseRes.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const sseText = await sseRes.text();
  assert.match(sseText, /event: status/);
  assert.match(sseText, /event: delta/);
  assert.match(sseText, /event: done/);

  const errRes = await handleChat(
    makeChatRequest({ question: 'Hello' }),
    {
      store: createMemoryStore(),
      logger: { error() {} },
      generateAnswer: async () => {
        throw new Error('Upstream down');
      }
    }
  );
  assert.equal(errRes.status, 200);
  assert.deepEqual(await errRes.json(), UNAVAILABLE_REPLY);
});

test('createSourceMarkerFilter parses SOURCES, DRAFT, SENDER (including sender-only), CLEAR_DRAFT, and A2UI', () => {
  const streamed = [];
  const full = createSourceMarkerFilter((chunk) => streamed.push(chunk));
  full.push('Got it, ');
  full.push('review below.\n[[SOURCES: none]]\n[[DRAFT: Hi Atul, I want to buy faintly.cv for 600.]]\n[[SENDER: Puja, puja@cy.in]]');
  const r1 = full.flush();
  assert.equal(streamed.join(''), 'Got it, review below.');
  assert.equal(r1.draft, 'Hi Atul, I want to buy faintly.cv for 600.');
  assert.equal(r1.sender, 'Puja, puja@cy.in');

  const senderOnly = createSourceMarkerFilter();
  senderOnly.push('Updated!\n[[SOURCES: none]]\n[[SENDER: Arvind (@arvind on X)]]');
  const r2 = senderOnly.flush();
  assert.equal(r2.draft, undefined);
  assert.equal(r2.sender, 'Arvind (@arvind on X)');

  const cleared = createSourceMarkerFilter();
  cleared.push('No problem—nothing sent.\n[[SOURCES: none]]\n[[CLEAR_DRAFT]]');
  const r3 = cleared.flush();
  assert.equal(r3.clearDraft, true);
  assert.equal(r3.text, 'No problem—nothing sent.');

  const withA2ui = createSourceMarkerFilter();
  const a2uiPayload = JSON.stringify({
    version: '1.0',
    createSurface: {
      surfaceId: 's1',
      components: [
        { id: 'root', component: 'Text', text: 'Summary' }
      ]
    }
  });
  withA2ui.push(`Here you go.\n[[SOURCES: trialsync]]\n[[A2UI: ${a2uiPayload}]]`);
  const r4 = withA2ui.flush();
  assert.deepEqual(r4.sourceIds, ['trialsync']);
  assert.equal(r4.a2ui?.length, 1);
});

test('buildPromptMessages injects active_draft and retains up to 10 history turns', () => {
  const history = Array.from({ length: 12 }, (_, i) => ({ q: `Q${i}`, a: `A${i}`, sourceIds: [] }));
  const messages = buildPromptMessages({
    question: 'change name to puja',
    history,
    draft: { message: 'Hi Atul, interested in faintly.cv.', sender: 'Arvind' }
  });

  const userHistoryMsgs = messages.slice(1, -1).filter((m) => m.role === 'user');
  assert.equal(userHistoryMsgs.length, 10);
  assert.equal(userHistoryMsgs[0].content, 'Q2');
  assert.equal(userHistoryMsgs[9].content, 'Q11');

  const finalUser = messages.at(-1).content;
  assert.match(finalUser, /<active_draft>/);
  assert.match(finalUser, /From: Arvind/);
  assert.match(finalUser, /Message: Hi Atul, interested in faintly\.cv\./);
});

test('read-only GitHub tools validate paths, return recentCommits, list dirs, and read files', async () => {
  assert.equal(sanitizeRepoPath('../secret'), null);
  assert.equal(sanitizeRepoPath('a\\b'), null);
  assert.equal(sanitizeRepoPath('cmd/server/main.go'), 'cmd/server/main.go');

  const fetchImpl = async (url) => {
    if (url.endsWith('/repos/0atxl/faintly')) {
      return Response.json({
        description: 'Encrypted paste sharing',
        license: { spdx_id: 'MIT' },
        language: 'Go',
        topics: ['go'],
        stargazers_count: 12,
        pushed_at: '2026-12-10T00:00:00Z'
      });
    }
    if (url.endsWith('/repos/0atxl/faintly/contents')) {
      return Response.json([
        { name: 'cmd', type: 'dir' },
        { name: 'go.mod', type: 'file' }
      ]);
    }
    if (url.includes('/commits?per_page=5')) {
      return Response.json([
        { sha: 'abcdef123456', commit: { author: { date: '2026-12-10T00:00:00Z' }, message: 'Add revision history\n\ndetails' } }
      ]);
    }
    if (url.includes('raw.githubusercontent.com/0atxl/faintly/HEAD/go.mod')) {
      return new Response('module faintly\n', { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };

  let capturedMeta = null;
  const info = await executeRepoTool('get_repo_info', { projectId: '0xbin' }, {
    fetchImpl,
    useCache: false,
    onRepoMeta: (_id, meta) => { capturedMeta = meta; }
  });
  assert.match(info, /"recentCommits"/);
  assert.equal(capturedMeta.recentCommits[0].sha, 'abcdef1');
  assert.equal(capturedMeta.recentCommits[0].message, 'Add revision history');

  const dir = await executeRepoTool('list_repo_dir', { projectId: '0xbin' }, { fetchImpl, useCache: false });
  assert.match(dir, /"name":"cmd","type":"dir"/);

  const file = await executeRepoTool('read_repo_file', { projectId: '0xbin', path: 'go.mod' }, { fetchImpl, useCache: false });
  assert.match(file, /module faintly/);

  const badPath = await executeRepoTool('read_repo_file', { projectId: '0xbin', path: '../etc/passwd' }, { fetchImpl, useCache: false });
  assert.match(badPath, /Invalid file path/);
});

test('minimal A2UI supports contact/projects/comparison/repo-meta, omits drafts, and blocks unallowlisted URLs', () => {
  const contact = buildPortfolioA2ui({ sourceIds: ['contact'] });
  assert.equal(contact?.[0]?.createSurface?.components?.[0]?.component, 'Row');

  const projects = buildPortfolioA2ui({ sourceIds: ['projects'] });
  assert.equal(projects?.[0]?.createSurface?.components?.[0]?.component, 'Row');

  const comparison = buildPortfolioA2ui({
    sourceIds: ['0xbin', 'trialsync'],
    question: 'Compare faintly.cv vs TrialSync'
  });
  assert.equal(comparison?.[0]?.createSurface?.components?.[1]?.component, 'Tabs');

  const repoMeta = buildPortfolioA2ui({
    sourceIds: ['0xbin'],
    repoMetaByProjectId: { '0xbin': { language: 'Go', license: 'MIT', stars: 10, lastPush: '2026-12-10' } }
  });
  assert.equal(repoMeta?.[0]?.createSurface?.components?.[0]?.component, 'Text');
  assert.match(repoMeta?.[0]?.createSurface?.components?.[0]?.text, /Go · MIT · 10★/);

  const draftSuppressed = buildPortfolioA2ui({ sourceIds: ['contact'], draft: 'Hi Atul!' });
  assert.equal(draftSuppressed, undefined);

  const badUrlMarker = `[[A2UI: ${JSON.stringify({
    version: '1.0',
    createSurface: {
      surfaceId: 'x',
      components: [
        {
          id: 'root',
          component: 'Button',
          child: 'lbl',
          action: { functionCall: { '@call': 'openUrl', args: { url: 'https://phishing.example' } } }
        },
        { id: 'lbl', component: 'Text', text: 'Click' }
      ]
    }
  })}]]`;
  assert.equal(extractA2uiFromMarkerBuffer(badUrlMarker, { isAllowedUrl: isAllowlistedPortfolioUrl }), null);
});

test('handleMessage validates input, origin, honeypot, and delivers via Telegram', async () => {
  const store = createMemoryStore({ rateWindowMs: 60_000, rateMaxRequests: 5 });
  const env = { TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_CHAT_ID: '123' };

  const badOrigin = await handleMessage(
    makeMessageRequest({ message: 'Hello', sender: 'Puja' }, { origin: 'https://evil.example' }),
    { store, env }
  );
  assert.equal(badOrigin.status, 403);

  const invalid = await handleMessage(
    makeMessageRequest({ message: 'a', sender: '' }),
    { store, env }
  );
  assert.equal(invalid.status, 400);

  let telegramCalls = 0;
  const honeypot = await handleMessage(
    makeMessageRequest({ message: 'Buy spam', sender: 'Bot', website: 'https://spam.example' }),
    {
      store,
      env,
      fetchImpl: async () => {
        telegramCalls++;
        return Response.json({ ok: true });
      }
    }
  );
  assert.equal(honeypot.status, 200);
  assert.equal(telegramCalls, 0);

  const sent = await handleMessage(
    makeMessageRequest({ message: 'Hi Atul, let us connect.', sender: 'Puja, puja@cy.in' }),
    {
      store,
      env,
      fetchImpl: async (url, init) => {
        telegramCalls++;
        assert.equal(url, 'https://api.telegram.org/bottok/sendMessage');
        const payload = JSON.parse(init.body);
        assert.match(payload.text, /From: Puja, puja@cy\.in/);
        assert.match(payload.text, /Hi Atul, let us connect\./);
        return Response.json({ ok: true });
      }
    }
  );
  assert.equal(sent.status, 200);
  assert.deepEqual(await sent.json(), { ok: true });
  assert.equal(telegramCalls, 1);
});
