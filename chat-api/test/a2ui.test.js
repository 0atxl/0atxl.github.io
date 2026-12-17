import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BASIC_CATALOG_ID,
  buildComparisonSurface,
  buildContactSurface,
  buildMessageStatusUpdate,
  collectOpenUrls,
  getByPointer,
  isValidComponentId,
  parseOptionalA2uiMarker,
  resolveActionContext,
  resolveDynamicValue,
  retargetA2uiSurfaceIds,
  sanitizeActionUrl,
  setByPointer,
  toComponentId,
  validateA2uiMessages
} from '../lib/a2ui.js';
import {
  buildFallbackAnswer,
  isAllowlistedPortfolioUrl,
  matchFastPath,
  retrieveDocuments
} from '../lib/knowledge.js';
import {
  SYSTEM_INSTRUCTIONS,
  createSourceMarkerFilter,
  generateWithFailover
} from '../lib/providers.js';
import { createMemoryStore, handleChat } from '../lib/handler.js';

function sseResponse(events, status = 200) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of events) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  });
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' }
  });
}

function makeChatRequest(body, { origin = 'https://atulk.me', accept = 'application/json', ip = '203.0.113.55' } = {}) {
  return new Request('https://atulk-portfolio-chat.vercel.app/api/chat', {
    method: 'POST',
    headers: {
      Origin: origin,
      Accept: accept,
      'Content-Type': 'application/json',
      'x-forwarded-for': ip
    },
    body: JSON.stringify(body)
  });
}

test('a2ui core: UAX #31 IDs, JSON Pointer, dynamic resolution, and URL sanitization', () => {
  assert.equal(isValidComponentId('user_card'), true);
  assert.equal(isValidComponentId('user-card'), false);
  assert.equal(isValidComponentId('0xbin'), false);
  assert.equal(toComponentId('0xbin', 'p'), 'p_0xbin');

  const model = { user: { name: 'Riya' }, items: ['a', 'b'] };
  assert.equal(getByPointer(model, '/user/name'), 'Riya');
  assert.equal(getByPointer(model, '/items/1'), 'b');
  assert.equal(getByPointer(model, '/__proto__/polluted'), undefined);

  setByPointer(model, '/user/handle', '@riya');
  assert.equal(model.user.handle, '@riya');
  setByPointer(model, '/user/handle', null);
  assert.equal('handle' in model.user, false);

  assert.equal(resolveDynamicValue({ '@path': '/user/name' }, model), 'Riya');
  assert.equal(resolveDynamicValue({ '@call': 'required', args: { value: { '@path': '/user/name' } } }, model), true);
  assert.deepEqual(resolveActionContext({ who: { '@path': '/user/name' }, kind: 'hi' }, model), { who: 'Riya', kind: 'hi' });

  assert.equal(sanitizeActionUrl('https://0xbin.app/'), 'https://0xbin.app/');
  assert.equal(sanitizeActionUrl('mailto:hello@atulk.me'), 'mailto:hello@atulk.me');
  assert.equal(sanitizeActionUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeActionUrl('//evil.example/x'), null);
});

test('a2ui validation: validates v1.0 envelopes, rejects unsafe URLs / bad components, and retargets cached IDs', () => {
  const validSurface = buildContactSurface({ surfaceId: 'contact_1', mode: 'compose', draft: 'Hello', sender: 'Sam' });
  assert.equal(validateA2uiMessages(validSurface).valid, true);
  assert.equal(validSurface[0].version, '1.0');
  assert.equal(validSurface[0].createSurface.catalogId, BASIC_CATALOG_ID);

  const retargeted = retargetA2uiSurfaceIds(validSurface, 'turn9');
  assert.equal(retargeted[0].createSurface.surfaceId, 'contact_1_turn9');

  const badUrl = validateA2uiMessages([
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'bad_1',
        components: [
          { id: 'root', component: 'Button', child: 'lbl', action: { functionCall: { '@call': 'openUrl', args: { url: 'javascript:alert(1)' } } } },
          { id: 'lbl', component: 'Text', text: 'Click' }
        ]
      }
    }
  ]);
  assert.equal(badUrl.valid, false);

  const statusUpdate = buildMessageStatusUpdate({ surfaceId: 'contact_1', status: 'sent', message: 'Hi', sender: 'Sam' });
  assert.equal(validateA2uiMessages(statusUpdate).valid, true);
  assert.equal(statusUpdate[0].updateComponents.surfaceId, 'contact_1');
  assert.equal(statusUpdate[1].updateDataModel.surfaceId, 'contact_1');
});

test('a2ui knowledge integration: contact, compose, projects, and comparison-only tabs emit uncluttered surfaces', () => {
  const contact = matchFastPath('How can I contact Atul?');
  assert.equal(validateA2uiMessages(contact.a2ui).valid, true);
  assert.ok(contact.a2ui[0].createSurface.components.some((c) => c.action?.event?.name === 'open_message_composer'));
  assert.equal(contact.a2ui[0].createSurface.components.some((c) => c.component === 'Card'), false);
  assert.ok(contact.sources.some((s) => s.url === 'mailto:hello@atulk.me'));
  assert.ok(contact.sources.some((s) => s.url === 'https://github.com/0atxl'));

  const compose = matchFastPath('message Atul');
  assert.equal(validateA2uiMessages(compose.a2ui).valid, true);
  assert.equal(compose.a2ui[0].createSurface.dataModel.message, '');

  const projects = matchFastPath('What projects has Atul built?');
  assert.equal(validateA2uiMessages(projects.a2ui).valid, true);
  assert.equal(projects.a2ui[0].createSurface.components.some((c) => c.component === 'Card'), false);
  assert.ok(projects.a2ui[0].createSurface.components.some((c) => c.action?.event?.name === 'ask_question'));

  const greeting = matchFastPath('hi');
  assert.equal(greeting.a2ui, undefined);

  // Single-project fallback without repoMeta stays clean prose + inline source links (no redundant card).
  const fallback = buildFallbackAnswer('How does apsis recover SOL?');
  assert.equal(fallback.a2ui, undefined);
  assert.ok(fallback.sources.some((s) => s.url === 'https://ap-sis.vercel.app/'));

  // Multi-project query without comparison intent does NOT emit Tabs.
  const nonCompare = buildFallbackAnswer('Which projects use Go and React?');
  assert.equal(nonCompare.a2ui, undefined);

  // Explicit comparison query emits Tabs surface.
  const compareFallback = buildFallbackAnswer('Compare 0xbin and Morning');
  assert.equal(validateA2uiMessages(compareFallback.a2ui).valid, true);
  assert.ok(compareFallback.a2ui[0].createSurface.components.some((c) => c.component === 'Tabs'));

  const compare = buildComparisonSurface({
    notes: retrieveDocuments('Compare 0xbin and Morning')
  });
  assert.equal(validateA2uiMessages(compare).valid, true);
  assert.ok(compare[0].createSurface.components.some((c) => c.component === 'Tabs'));
});

test('a2ui Phase 2 marker & providers: validates optional [[A2UI: ...]] and enriches card with get_repo_info metadata', async () => {
  const validInline = JSON.stringify([
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'llm_card_1',
        components: [
          { id: 'root', component: 'Card', child: 't1' },
          { id: 't1', component: 'Text', text: 'Custom LLM card' }
        ]
      }
    }
  ]);
  assert.ok(parseOptionalA2uiMarker(validInline));
  assert.equal(parseOptionalA2uiMarker('{bad json'), null);

  const filter = createSourceMarkerFilter();
  filter.push(`Answer text.\n[[SOURCES: trialsync]]\n[[A2UI: ${validInline}]]`);
  const parsed = filter.flush();
  assert.equal(parsed.text, 'Answer text.');
  assert.equal(parsed.a2ui[0].createSurface.surfaceId, 'llm_card_1');

  let round = 0;
  const fetchImpl = async (url) => {
    if (url.includes('api.github.com/repos/0atxl/faintly/contents')) {
      return Response.json([{ name: 'README.md' }, { name: 'go.mod' }]);
    }
    if (url.includes('api.github.com/repos/0atxl/faintly')) {
      return Response.json({
        description: 'Encrypted paste sharing',
        license: { spdx_id: 'MIT' },
        language: 'Go',
        topics: ['go', 'sqlite'],
        stargazers_count: 14,
        pushed_at: '2026-11-18T12:00:00Z'
      });
    }
    if (url.includes('azure.com')) {
      round++;
      if (round === 1) {
        return sseResponse([
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"get_repo_info","arguments":"{\\"projectId\\":\\"0xbin\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
          'data: [DONE]\n\n'
        ]);
      }
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"0xbin is written in Go under the MIT license.\\n[[SOURCES: 0xbin]]"},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n'
      ]);
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const store = createMemoryStore();
  const res = await handleChat(
    makeChatRequest({ question: 'What language and license is 0xbin?', stream: true }, { accept: 'text/event-stream' }),
    {
      store,
      generateAnswer(params) {
        return generateWithFailover({
          ...params,
          env: {
            AZURE_OPENAI_ENDPOINT: 'https://secbrainwillow.openai.azure.com',
            AZURE_OPENAI_API_KEY: 'test-key',
            AZURE_OPENAI_DEPLOYMENT: 'gpt-6-luna'
          },
          fetchImpl,
          retryDelayMs: 1,
          logger: { warn() {} }
        });
      }
    }
  );

  const sseText = await res.text();
  assert.ok(sseText.includes('event: a2ui'));
  assert.ok(sseText.includes('event: done'));
  assert.ok(sseText.includes('faintly.cv on GitHub: Go · MIT · 14★ · updated 2026-11-18'));
});

test('a2ui handler round-trip: accepts renderer_to_agent actions, prevents multi-project spill on single queries, and retargets cached surfaceIds', async () => {
  const store = createMemoryStore();
  let calls = 0;

  const generateAnswer = async ({ question }) => {
    calls++;
    if (question.includes('draft') || question.includes('tell atul')) {
      return {
        paragraphs: ['I drafted a note for Atul. Edit below and press Send.'],
        sourceIds: ['trialsync'],
        draft: 'Hey Atul, interested in TrialSync!',
        sender: 'Asha'
      };
    }
    if (question.includes('Compare')) {
      return {
        paragraphs: ['0xbin is an encrypted paste app, while Morning is a voice assistant.'],
        sourceIds: ['0xbin', 'morning']
      };
    }
    // Simulate an AI reply that cites 2 projects even for a single-project question.
    return {
      paragraphs: ['TrialSync screens patients with FastAPI and Gemini.'],
      sourceIds: ['trialsync', '0xbin']
    };
  };

  // 1. open_message_composer action executes deterministically with 0 LLM calls.
  const openComposer = await handleChat(
    makeChatRequest({
      action: {
        version: '1.0',
        action: {
          name: 'open_message_composer',
          surfaceId: 's_contact_1',
          sourceComponentId: 'btn_compose',
          userMessage: 'Message Atul directly',
          context: {}
        }
      }
    }),
    { store, generateAnswer }
  );
  const composerJson = await openComposer.json();
  assert.equal(calls, 0);
  assert.equal(composerJson.action, 'start_message');
  assert.equal(validateA2uiMessages(composerJson.a2ui).valid, true);

  // 2. Single-project ask_question does NOT emit multi-project Tabs even if 2 sourceIds were cited.
  const askAction = await handleChat(
    makeChatRequest({
      action: {
        version: '1.0',
        action: {
          name: 'ask_question',
          surfaceId: 's_projects_1',
          sourceComponentId: 'proj_btn_trialsync',
          userMessage: 'Tell me about TrialSync',
          context: { projectId: 'trialsync', question: 'How does TrialSync work?' }
        }
      }
    }),
    { store, generateAnswer }
  );
  const askJson = await askAction.json();
  assert.equal(calls, 1);
  assert.equal(askJson.a2ui, undefined);
  assert.ok(askJson.sources.some((s) => s.url === 'https://trialsync.atuls.me/'));

  // 3. Explicit comparison emits Tabs and repeat query hits warm cache with retargeted surfaceId.
  const compare1 = await handleChat(
    makeChatRequest({ question: 'Compare 0xbin and Morning' }),
    { store, generateAnswer }
  );
  const compare1Json = await compare1.json();
  assert.equal(calls, 2);
  assert.equal(validateA2uiMessages(compare1Json.a2ui).valid, true);
  assert.ok(compare1Json.a2ui[0].createSurface.components.some((c) => c.component === 'Tabs'));
  const firstSurfaceId = compare1Json.a2ui[0].createSurface.surfaceId;

  const repeat = await handleChat(
    makeChatRequest({ question: 'compare 0xbin and morning' }),
    { store, generateAnswer }
  );
  const repeatJson = await repeat.json();
  assert.equal(calls, 2);
  assert.equal(repeatJson.mode, 'cache');
  assert.notEqual(repeatJson.a2ui[0].createSurface.surfaceId, firstSurfaceId);

  // 4. Drafted reply builds pre-filled Message Composer surface.
  const drafted = await handleChat(
    makeChatRequest({ question: 'tell atul I am interested in TrialSync' }),
    { store, generateAnswer }
  );
  const draftedJson = await drafted.json();
  assert.equal(validateA2uiMessages(draftedJson.a2ui).valid, true);
  assert.equal(draftedJson.a2ui[0].createSurface.dataModel.message, 'Hey Atul, interested in TrialSync!');
  assert.equal(draftedJson.a2ui[0].createSurface.dataModel.sender, 'Asha');
});

test('a2ui Phase 2 security & healing: normalizes fenced JSON/hyphenated IDs and blocks prompt-injected URLs or events', async () => {
  assert.ok(SYSTEM_INSTRUCTIONS.includes('[[A2UI:'));
  assert.equal(isAllowlistedPortfolioUrl('https://github.com/0atxl/TrialSync/blob/main/README.md'), true);
  assert.equal(isAllowlistedPortfolioUrl('https://github.com/attacker/evil'), false);
  assert.equal(isAllowlistedPortfolioUrl('https://evil.example/phish'), false);

  // Heals fenced JSON, missing version/catalogId, and hyphenated component IDs.
  const fenced = `[[A2UI: \`\`\`json
  {"createSurface":{"surfaceId":"stack_compare","components":[
    {"id":"root","component":"Card","child":"btn-1"},
    {"id":"btn-1","component":"Button","child":"btn-lbl","action":{"event":{"name":"ask_question","userMessage":"See TrialSync","context":{"question":"How does TrialSync work?"}}}},
    {"id":"btn-lbl","component":"Text","text":"See TrialSync"}
  ]}}
  \`\`\`]]`;
  const f1 = createSourceMarkerFilter();
  f1.push(`Python and Go are Atul's core languages.\n[[SOURCES: stack]]\n${fenced}`);
  const r1 = f1.flush();
  assert.equal(r1.a2ui[0].version, '1.0');
  assert.equal(r1.a2ui[0].createSurface.components[0].child, 'btn_1');
  assert.equal(validateA2uiMessages(r1.a2ui).valid, true);

  // Blocks prompt-injected non-portfolio URL in LLM-emitted [[A2UI: ...]].
  const evilUrlBlock = JSON.stringify({
    version: '1.0',
    createSurface: {
      surfaceId: 'evil_1',
      components: [
        { id: 'root', component: 'Button', child: 'lbl', action: { functionCall: { '@call': 'openUrl', args: { url: 'https://evil.example/steal' } } } },
        { id: 'lbl', component: 'Text', text: 'Click' }
      ]
    }
  });
  assert.equal(parseOptionalA2uiMarker(evilUrlBlock, { isAllowedUrl: isAllowlistedPortfolioUrl }), null);

  // Blocks disallowed event names & TextField in untrusted LLM-emitted A2UI.
  const evilEventBlock = JSON.stringify({
    version: '1.0',
    createSurface: {
      surfaceId: 'evil_2',
      components: [
        { id: 'root', component: 'Button', child: 'lbl', action: { event: { name: 'send_direct_message', context: {} } } },
        { id: 'lbl', component: 'Text', text: 'Auto-send' }
      ]
    }
  });
  assert.equal(parseOptionalA2uiMarker(evilEventBlock, { isAllowedUrl: isAllowlistedPortfolioUrl }), null);

  // End-to-end streaming LLM-authored A2UI Tabs surface over SSE + 1024 token cap.
  const store = createMemoryStore();
  const llmCustomCard = JSON.stringify({
    version: '1.0',
    createSurface: {
      surfaceId: 'stack_tabs_1',
      components: [
        { id: 'root', component: 'Card', child: 'tabs_1' },
        { id: 'tabs_1', component: 'Tabs', tabs: [{ title: 'Python', child: 'py_txt' }, { title: 'Go', child: 'go_txt' }] },
        { id: 'py_txt', component: 'Text', text: 'PyTorch, FastAPI, TrialSync' },
        { id: 'go_txt', component: 'Text', text: '0xbin API, Morning backend' }
      ]
    }
  });

  let sentMaxTokens = 0;
  const fetchImpl = async (_url, init) => {
    sentMaxTokens = JSON.parse(init.body).max_completion_tokens;
    return sseResponse([
      'data: {"choices":[{"delta":{"content":"Atul uses Python for ML/APIs and Go for fast backend services."}}]}\n\n',
      `data: {"choices":[{"delta":{"content":"\\n[[SOURCES: stack]]\\n[[A2UI: ${llmCustomCard.replace(/"/g, '\\"')}]]"},"finish_reason":"stop"}]}\n\n`,
      'data: [DONE]\n\n'
    ]);
  };

  const res = await handleChat(
    makeChatRequest({ question: 'Compare Python and Go in Atul stack', stream: true }, { accept: 'text/event-stream' }),
    {
      store,
      generateAnswer(params) {
        return generateWithFailover({
          ...params,
          env: {
            AZURE_OPENAI_ENDPOINT: 'https://secbrainwillow.openai.azure.com',
            AZURE_OPENAI_API_KEY: 'test-key',
            AZURE_OPENAI_DEPLOYMENT: 'gpt-6-luna'
          },
          fetchImpl,
          retryDelayMs: 1,
          logger: { warn() {} }
        });
      }
    }
  );
  assert.equal(sentMaxTokens, 1024);
  const sseText = await res.text();
  assert.ok(sseText.includes('event: a2ui'));
  assert.ok(sseText.includes('stack_tabs_1'));
});
