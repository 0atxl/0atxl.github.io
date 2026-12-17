// Pure browser + Node ESM knowledge base, deterministic fast-path, and hybrid BM25/alias RAG retriever.
// Publish only information already shared on the portfolio or linked public pages.
import { buildAnswerA2ui, sanitizeActionUrl } from './a2ui.js';

export const starterPrompts = [
  { label: 'What has Atul built?', question: 'What projects has Atul built?' },
  { label: 'Where do his ideas come from?', question: 'Where do his ideas come from?' },
  { label: 'Competitive programming and certifications', question: 'Competitive programming and certifications' },
  { label: 'Leave Atul a message', question: 'Message Atul' }
];

export const publicNotes = [
  {
    id: 'about',
    title: 'About Atul',
    url: 'https://atulk.me/',
    summary: 'Final-year CSE student at Parul University (8.35 CGPA) in Vadodara (from Rourkela, India) focused on backend systems, concurrent apps, and applied AI.',
    aliases: [
      'atul kumar', 'about atul', 'about you', 'about yourself', 'who is atul',
      'your background', 'tell me about atul', 'biography', 'bio'
    ],
    keywords: 'atul kumar cs cse undergrad computer science engineering final year student parul university 8.35 cgpa 2023 2027 vadodara rourkela india backend systems concurrent apps ai automation llm rag applied mathematics research papers developer',
    text: 'Atul Kumar is a final-year B.Tech Computer Science and Engineering student at Parul University (CGPA 8.35 / 10.0, 2023–2027) based in Vadodara who grew up in Rourkela, India. He focuses on backend and systems engineering with strong DSA foundations—building reliable APIs, concurrent Go services, LLM/RAG features, and practical developer tools.'
  },
  {
    id: 'stack',
    title: 'Tech stack & skills',
    url: 'https://atulk.me/',
    summary: 'C++, Java, Go, Python, TypeScript; FastAPI, REST, WebSockets, PostgreSQL, SQLite; React, Vite, Next.js; Docker, Linux, CI/CD; Gemini, Groq, RAG, FAISS, XGBoost, MCP.',
    aliases: [
      'tech stack', 'your stack', 'his stack', 'your skills', 'his skills',
      'programming languages', 'what languages', 'technologies'
    ],
    keywords: 'stack skills languages c++ cpp java go golang python typescript backend fastapi rest apis websockets postgresql sqlite frontend react vite next.js nextjs git docker linux ci cd cloud deployment ai ml gemini api groq rag faiss xgboost scikit-learn mcp claude code codex dsa system design oracle java se 17',
    text: 'Atul works with C++, Java, Go, Python, and TypeScript. On the backend he uses FastAPI, REST APIs, WebSockets, PostgreSQL, and SQLite; on the frontend React, Vite, and Next.js; and across tooling Git, Docker, Linux, CI/CD, and cloud deployment. For AI & ML he uses the Gemini API, Groq, RAG, FAISS, XGBoost, scikit-learn, MCP, Claude Code, and Codex. He is also an Oracle Certified Java SE 17 Developer.'
  },
  {
    id: 'ethos',
    title: 'Engineering ethos',
    url: 'https://atulk.me/',
    summary: 'Atul finds ideas in problems people describe online, learns by building tools, and explores making products solo with AI.',
    aliases: [
      'ethos', 'engineering ethos', 'philosophy', 'principles', 'values', 'how does atul think', 'his ideas', 'inspiration', 'why does he build'
    ],
    keywords: 'ideas inspiration motivation solo ai tools ethos philosophy principles values mindset building fastest way learn fundamentals math systems trends automation mental energy research applied small well made tools compound teaching explaining reinforces learning',
    text: 'Atul often finds ideas in problems people describe online. He enjoys trying to solve them even when he won’t use the result himself. He learns new technologies by building things and is exploring how AI can help him make products on his own and help people check the evidence behind an answer.'
  },
  {
    id: 'contact',
    title: 'Contact and profiles',
    url: 'https://atulk.me/',
    summary: 'Email hello@atulk.me, GitHub/LinkedIn/X as 0atxl, plus competitive programming profiles.',
    links: [
      { title: 'Email', url: 'mailto:hello@atulk.me' },
      { title: 'GitHub', url: 'https://github.com/0atxl' },
      { title: 'LinkedIn', url: 'https://linkedin.com/in/0atxl' },
      { title: 'X', url: 'https://x.com/0atxl' }
    ],
    aliases: [
      'contact atul', 'contact you', 'contact him', 'your email', 'his email',
      'your github', 'his github', 'your linkedin', 'his linkedin', 'reach out',
      'reach atul', 'reach him', 'hire atul', 'social links', 'twitter', 'x profile'
    ],
    keywords: 'contact reach email mail hello@atulk.me social github linkedin x twitter profile profiles hire connect message handle 0atxl',
    text: 'You can reach Atul by email at hello@atulk.me, or connect with him on GitHub, LinkedIn, and X under the handle 0atxl. You can also ask me for his competitive programming profiles.'
  },
  {
    id: 'profiles',
    title: 'Competitive programming profiles & honors',
    url: 'https://atulk.me/',
    summary: 'Codeforces 1514 (Specialist), CodeChef 1604 (3-star), 700+ DSA problems solved, Oracle Certified Java SE 17 Developer.',
    links: [
      { title: 'Codeforces', url: 'https://codeforces.com/profile/0atxl' },
      { title: 'CodeChef', url: 'https://codechef.com/users/atxl' },
      { title: 'LeetCode', url: 'https://leetcode.com/u/0atxl' },
      { title: 'HackerRank', url: 'https://www.hackerrank.com/0atxl' }
    ],
    aliases: [
      'codeforces', 'codechef', 'leetcode', 'hackerrank', 'oracle', 'certification',
      'competitive programming', 'cp profiles', 'coding profiles', 'dsa profiles', 'honors', 'achievements'
    ],
    keywords: 'competitive programming cp dsa algorithms problem solving 700 problems 1514 specialist 1604 3-star oracle certified java se 17 developer codeforces codechef leetcode hackerrank 0atxl atxl profile profiles achievements honors',
    text: 'Atul has solved over 700 algorithm problems. His peak ratings are 1514 on Codeforces (Specialist) and 1604 on CodeChef (3-star). He’s also an Oracle Certified Java SE 17 Developer.'
  },
  {
    id: 'projects',
    title: 'Portfolio projects',
    url: 'https://atulk.me/#projects',
    summary: 'Ten featured projects: TrialSync, faintly.cv, Timelines, Morning, ClawForge, Frost, apsis, Stickies, Subpoena, and DOOR.',
    aliases: [
      'what have you built', 'what has atul built', 'your projects', 'his projects',
      'atul projects', 'what projects', 'list projects', 'all projects',
      'what do you build', 'what are you working on', 'portfolio projects', 'showcase'
    ],
    keywords: 'projects project portfolio examples showcase work built building repositories demos tools apps list overview faintly timelines',
    text: 'Atul’s portfolio features ten projects: TrialSync (clinical-trial eligibility screening with evidence), faintly.cv (encrypted ephemeral paste and live collaboration, formerly 0xbin), Timelines (interactive one-page HTML artifact builder), Morning (multilingual browser voice assistant), ClawForge (3D CAD studio and AI inference benchmark), Frost (local Linux file manager with a browser UI), apsis (Solana payment simulation and rent recovery), Stickies (native edge-of-screen desktop notes), Subpoena (courtroom-themed GitHub rap sheets), and DOOR (local-first GATE CS and DA practice).'
  },
  {
    id: '0xbin',
    title: 'faintly.cv',
    url: 'https://faintly.cv/',
    repo: 'https://github.com/0atxl/faintly',
    summary: 'Open-source ephemeral paste sharing & live collaboration with auto-expiry, burn-after-read, AES-256-GCM encryption, and WebSockets (Go, SQLite).',
    aliases: ['faintly', 'faintly.cv', 'faintly cv', '0xbin', '0x bin', 'pastebin', 'paste sharing'],
    keywords: 'faintly faintly.cv 0xbin paste pastes sharing encryption encrypted aes-256-gcm client side security expiry expiring burn after read collaboration realtime websocket rooms revision aware concurrent editing go golang api sqlite open source ci cd',
    text: 'faintly.cv (formerly 0xbin) is an open-source ephemeral paste and live collaboration service where pastes expire or burn after reading. Built with a Go backend, CI/CD, SQLite persistence, and AES-256-GCM client-side encryption, it supports real-time WebSocket rooms with revision-aware concurrent editing and persisted revision history.'
  },
  {
    id: 'timelines',
    title: 'Timelines',
    url: 'https://gettimelines.vercel.app/',
    repo: 'https://github.com/0atxl/Timelines',
    summary: 'Interactive one-page HTML artifact builder turning requirements into editable study plans, presentations, and project overviews.',
    aliases: ['timelines', 'timeline', 'artifact builder', 'one page html plan'],
    keywords: 'timelines timeline html artifact builder interactive one page plan study plans presentations overviews validated document generation responsive editing expandable phases checkable tasks browser local drafts typescript',
    text: 'Timelines is a tool that turns a set of requirements into an editable, interactive one-page HTML plan for study plans, presentations, and project overviews. It uses a validated document-generation pipeline with responsive editing, interactive timelines, expandable phases, checkable tasks, and browser-local drafts.'
  },
  {
    id: 'trialsync',
    title: 'TrialSync',
    url: 'https://trialsync.atuls.me/',
    repo: 'https://github.com/0atxl/TrialSync',
    summary: 'Clinical-trial patient eligibility screening with criterion-level evidence trails (FastAPI, React, PostgreSQL, LangChain, Gemini).',
    aliases: ['trialsync', 'trial sync', 'clinical trial', 'clinical trials'],
    keywords: 'trialsync clinical trial trials patient eligibility screen screening healthcare medical medicine match matching evidence trail citations criteria fastapi react postgresql transactions alembic migrations langchain gemini llm rag retrieval academic',
    text: 'TrialSync is an academic project for screening patients against clinical-trial eligibility criteria, producing an evidence trail with criterion-level evidence and missing information for each match. It uses FastAPI, React, PostgreSQL transactions, and Alembic migrations, paired with a LangChain and Gemini retrieval workflow that generates structured summaries citing approved trial criteria.'
  },
  {
    id: 'morning',
    title: 'Morning',
    url: 'https://morning.atuls.me/',
    repo: 'https://github.com/0atxl/morning',
    summary: 'Multilingual browser voice assistant for reminders, email drafts, and sourced answers (React, TS, Go on Azure, Deepgram, Groq).',
    aliases: ['morning', 'voice assistant'],
    keywords: 'morning multilingual voice speech microphone english hindi hinglish reminder reminders email draft drafts sourced answers react typescript go golang api azure deepgram live transcription groq structured json validation tavily mcp open meteo weather lookup search',
    text: 'Morning is a multilingual browser voice assistant for setting reminders, drafting editable emails, and getting sourced answers. It combines a React and TypeScript frontend with a Go API on Azure, Deepgram live transcription, and Groq structured JSON with server-side validation, using Tavily MCP and Open-Meteo for read-only lookups while leaving email drafts for users to review and send.'
  },
  {
    id: 'clawforge',
    title: 'ClawForge',
    url: 'https://tryclawforge.vercel.app/',
    repo: 'https://github.com/0atxl/clawforge',
    summary: 'Interactive 3D CAD studio streaming structured assemblies into Three.js with a side-by-side AI inference benchmark.',
    aliases: ['clawforge', 'claw forge', 'cad studio', '3d cad'],
    keywords: 'clawforge interactive 3d cad studio mechanical model models assemblies streaming structured three js threejs viewer side by side ai inference throughput benchmark gpu parts exploded views cross section cutaways',
    text: 'ClawForge is an interactive 3D CAD studio with a side-by-side AI inference benchmark. It streams structured CAD assemblies into a Three.js viewer and compares inference throughput, with interactive controls for inspecting parts, exploded views, and cross-section cutaways.'
  },
  {
    id: 'subpoena',
    title: 'Subpoena',
    url: 'https://subpoena.vercel.app/',
    repo: 'https://github.com/0atxl/subpoena',
    summary: 'Turns public GitHub repository and activity data into courtroom-themed summaries and printable rap sheets.',
    aliases: ['subpoena', 'rap sheet', 'rap sheets'],
    keywords: 'subpoena github activity commits repositories public contributions courtroom themed summaries printable rap sheet sheets shareable cards',
    text: 'Subpoena transforms public GitHub repository and contribution activity into courtroom-themed summaries and printable rap sheets, generating shareable cards directly from public GitHub data.'
  },
  {
    id: 'stickies',
    title: 'Stickies',
    url: 'https://getstickies.vercel.app/',
    repo: 'https://github.com/0atxl/stickies',
    summary: 'Small native desktop notes app that stays docked at the edge of the screen.',
    aliases: ['stickies', 'sticky notes', 'desktop notes'],
    keywords: 'stickies sticky note notes native desktop app edge screen writing quick capture',
    text: 'Stickies is a lightweight, native desktop notes application designed to stay neatly docked at the edge of the screen for quick note-taking. Both its website and GitHub repository are linked on the portfolio.'
  },
  {
    id: 'apsis',
    title: 'apsis',
    url: 'https://ap-sis.vercel.app/',
    repo: 'https://github.com/0atxl/ap-sis',
    summary: 'Simulates Solana payments before signing and closes empty token accounts in the same transaction to recover SOL deposits.',
    aliases: ['apsis', 'ap sis', 'solana payments', 'solana'],
    keywords: 'apsis ap sis solana crypto web3 payments payment transaction transactions wallet simulate simulation signing devnet sol empty token accounts rent refundable deposits recover recovery',
    text: 'apsis simulates Solana payments before signing and can bundle closing eligible empty token accounts into the same transaction to recover their refundable SOL rent deposits. The public demo runs on Solana Devnet and recovers existing deposits rather than generating yield.'
  },
  {
    id: 'frost',
    title: 'Frost',
    url: 'https://getfrost.vercel.app/',
    repo: 'https://github.com/0atxl/frost',
    summary: 'Local Linux file manager with a browser interface and an interactive sample-file demo.',
    aliases: ['frost', 'file manager', 'linux file manager'],
    keywords: 'frost linux local file manager files folders filesystem browser interface web ui desktop interactive demo sample files releases',
    text: 'Frost is a local Linux file manager featuring a browser-based interface. Its public website includes an interactive demo powered by sample files, and both source code and releases are published on GitHub.'
  },
  {
    id: 'door',
    title: 'DOOR',
    url: 'https://doorprep.vercel.app/',
    summary: 'Local-first practice app for the GATE CS and DA exams.',
    aliases: ['door', 'doorprep', 'gate practice', 'gate exam'],
    keywords: 'door doorprep gate cs da exam exams preparation prep practice study local first offline computer science data analytics',
    text: 'DOOR is a local-first practice application built for preparing for the GATE CS (Computer Science) and DA (Data Science & Artificial Intelligence) exams, with a public demo available at doorprep.vercel.app.'
  }
];

export const notesById = new Map(publicNotes.map((note) => [note.id, note]));

const ALLOWED_PORTFOLIO_URLS = new Set();
const ALLOWED_GITHUB_PREFIXES = [];

for (const note of publicNotes) {
  const candidates = [
    note.url,
    note.repo,
    ...(Array.isArray(note.links) ? note.links.map((l) => l?.url) : [])
  ];
  for (const raw of candidates) {
    const safe = sanitizeActionUrl(raw);
    if (!safe) continue;
    ALLOWED_PORTFOLIO_URLS.add(safe);
  }
  const safeRepo = sanitizeActionUrl(note.repo);
  if (safeRepo && safeRepo.startsWith('https://github.com/0atxl/')) {
    ALLOWED_GITHUB_PREFIXES.push(safeRepo.replace(/\/+$/, ''));
  }
}

export function isAllowlistedPortfolioUrl(rawUrl) {
  const safe = sanitizeActionUrl(rawUrl);
  if (!safe) return false;
  if (ALLOWED_PORTFOLIO_URLS.has(safe)) return true;
  if (safe.startsWith('https://github.com/0atxl/')) {
    return ALLOWED_GITHUB_PREFIXES.some((prefix) => safe === prefix || safe.startsWith(`${prefix}/`));
  }
  return false;
}

export const repoSlugByProjectId = Object.fromEntries(
  publicNotes
    .filter((note) => typeof note.repo === 'string' && note.repo.startsWith('https://github.com/'))
    .map((note) => [note.id, note.repo.replace('https://github.com/', '').replace(/\/+$/, '')])
);

export const portfolioIndexCard = [
  'Portfolio overview for Atul Kumar (handle: 0atxl, email: hello@atulk.me):',
  ...publicNotes.map((note) => `- [${note.id}] ${note.title}: ${note.summary}`)
].join('\n');

export const unknownAnswer = {
  paragraphs: [
    'I don’t have that specific detail on Atul, though I’d be happy to share about his projects, tech stack, engineering ethos, or how to get in touch with him.'
  ],
  sources: [],
  sourceIds: []
};

const stopWords = new Set(
  'a an and any are about at be by can could did do does for from get has have he him his how i in is it its me my of on or some tell that the their them there they this to use uses using was were what when where which who will with would you your'
    .split(' ')
);

const followUpCue = /^(and\b|also\b|what about\b|how about\b|tell me more\b|more\b|why\b|can you explain\b)|\b(it|its|that|this|those|them|first one|second one|last one|that project|this project|the repo|the website|the demo|the stack|tech stack)\b/i;

function stem(token) {
  if (token.length <= 3) return token;
  if (token.endsWith('ies') && token.length > 4) return `${token.slice(0, -3)}y`;
  if (token.endsWith('ing') && token.length > 5) return token.slice(0, -3);
  if (token.endsWith('tion') && token.length > 6) return token.slice(0, -4);
  if (token.endsWith('ed') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('es') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('s') && !token.endsWith('ss') && token.length > 3) return token.slice(0, -1);
  return token;
}

export function tokenize(value) {
  return (String(value ?? '').toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}+#@.-]+/gu) ?? [])
    .map((token) => token.replace(/^[.-]+|[.-]+$/g, ''))
    .filter(Boolean);
}

function phrase(value) {
  return ` ${tokenize(value).join(' ')} `;
}

export function normalizeCacheKey(question) {
  return tokenize(question).join(' ');
}

const corpusIndex = publicNotes.map((document) => {
  const rawTokens = tokenize(`${document.title} ${document.aliases.join(' ')} ${document.keywords} ${document.text}`);
  const stemmedTokens = rawTokens.map(stem);
  const tf = new Map();
  for (const token of stemmedTokens) {
    tf.set(token, (tf.get(token) ?? 0) + 1);
  }
  const uniqueTokens = new Set([...rawTokens, ...stemmedTokens]);
  return {
    document,
    aliases: document.aliases.map(phrase),
    tf,
    uniqueTokens,
    length: stemmedTokens.length || 1
  };
});

const avgDocLength = corpusIndex.reduce((sum, entry) => sum + entry.length, 0) / corpusIndex.length;
const docFreq = new Map();
for (const entry of corpusIndex) {
  for (const token of entry.tf.keys()) {
    docFreq.set(token, (docFreq.get(token) ?? 0) + 1);
  }
}

export const projectIds = new Set(['0xbin', 'trialsync', 'timelines', 'morning', 'clawforge', 'subpoena', 'stickies', 'apsis', 'frost', 'door']);
export const allProjectNotes = publicNotes.filter((note) => projectIds.has(note.id));

export function buildPortfolioA2ui(options = {}) {
  return buildAnswerA2ui({
    ...options,
    notesById,
    allProjectNotes,
    projectIdSet: projectIds
  });
}

function findNamedEntries(text) {
  const q = phrase(text);
  return corpusIndex.filter(({ aliases }) => aliases.some((alias) => q.includes(alias)));
}

function extractHistoryTexts(history = []) {
  const texts = [];
  const priorSourceIds = [];
  for (const item of Array.isArray(history) ? history : []) {
    if (typeof item === 'string') {
      texts.push(item);
    } else if (item && typeof item === 'object') {
      if (typeof item.q === 'string') texts.push(item.q);
      if (typeof item.a === 'string') texts.push(item.a);
      if (Array.isArray(item.sourceIds)) {
        for (const id of item.sourceIds) {
          if (notesById.has(id)) priorSourceIds.push(id);
        }
      }
    }
  }
  return { texts, priorSourceIds };
}

export function retrieveDocuments(question, history = [], { limit = 4 } = {}) {
  const namedNow = findNamedEntries(question);
  const rawTerms = [...new Set(tokenize(question).filter((t) => !stopWords.has(t)))];
  const queryStems = [...new Set(rawTerms.map(stem))];

  const N = corpusIndex.length;
  const k1 = 1.2;
  const b = 0.75;

  const scores = new Map();
  for (const entry of corpusIndex) {
    let score = 0;

    if (namedNow.includes(entry)) {
      score += 10;
    }

    for (const qStem of queryStems) {
      const freq = entry.tf.get(qStem) ?? 0;
      if (freq > 0) {
        const df = docFreq.get(qStem) ?? 1;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        score += idf * ((freq * (k1 + 1)) / (freq + k1 * (1 - b + b * (entry.length / avgDocLength))));
      } else if (qStem.length >= 5) {
        for (const token of entry.uniqueTokens) {
          if (token.startsWith(qStem) || qStem.startsWith(token) && token.length >= 5) {
            score += 0.6;
            break;
          }
        }
      }
    }

    if (score > 0) {
      scores.set(entry.document.id, score);
    }
  }

  // Carry over context from recent Q+A turns for pronouns/follow-ups or sparse queries.
  if (history?.length && (followUpCue.test(question) || scores.size === 0)) {
    const { texts, priorSourceIds } = extractHistoryTexts(history);
    for (let i = priorSourceIds.length - 1; i >= 0; i--) {
      const id = priorSourceIds[i];
      scores.set(id, (scores.get(id) ?? 0) + 4.5);
    }
    for (const prevText of [...texts].reverse()) {
      const carried = findNamedEntries(prevText);
      if (carried.length) {
        for (const entry of carried) {
          scores.set(entry.document.id, (scores.get(entry.document.id) ?? 0) + 3.5);
        }
        break;
      }
    }
  }

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => notesById.get(id))
    .filter(Boolean);
}

const complexQuestionHint = /\b(compare|comparison|versus|vs|difference|differ|better|best|why|explain|architecture|how does|how did|how is|built with|using|use|uses|workflow|deep dive|detail|details|favorite|favourite|recommend)\b/i;

export function matchFastPath(question, history = []) {
  const cleaned = String(question ?? '').trim();
  if (!cleaned) return null;

  const norm = normalizeCacheKey(cleaned);
  const words = norm ? norm.split(' ') : [];

  // 1. Pure greetings (instant, zero API calls).
  if (/^(hi|hello|hey|hiya|yo|sup|namaste|good morning|good afternoon|good evening|greetings)(\s+(there|assistant|bot|ai))?$/.test(norm)) {
    return {
      paragraphs: [
        'Hi! I’m the assistant for Atul Kumar’s portfolio. Ask me about his projects, tech stack, engineering ethos, or how to get in touch.'
      ],
      sources: [],
      sourceIds: [],
      mode: 'fast'
    };
  }

  // 2. Capability / identity questions.
  if (/^(who are you|what are you|what can you do|help|how does this work|what can i ask|what do you know)$/.test(norm)) {
    return {
      paragraphs: [
        'I’m Atul Kumar’s portfolio assistant. I can answer questions about his background, tech stack, engineering ethos, and projects like TrialSync, faintly.cv, Timelines, and Morning, and share links to demos and repositories.'
      ],
      sources: [],
      sourceIds: [],
      mode: 'fast'
    };
  }

  // Keep explicitly addressed, literal notes local. Contextual requests still
  // go to the assistant so it can draft a note based on the conversation.
  const note = cleaned.match(/^(?:(?:can you|please) )?(?:tell|message|dm|text) (?:atul|him)\s*:\s*([\s\S]+)/i);
  if (note && note[1].length >= 2) {
    return { paragraphs: ['Who’s the note from?'], draft: note[1], action: 'start_message', sources: [], sourceIds: [], mode: 'fast' };
  }

  // Never hijack follow-ups, multi-part, or analytical questions — route those to AI.
  if (words.length > 10 || complexQuestionHint.test(cleaned)) return null;
  const named = findNamedEntries(cleaned);
  if (named.some(({ document }) => projectIds.has(document.id))) return null;

  // 3a. Direct intent to send Atul a message right away.
  if (
    /^(?:can i|could i|can you|please|i want to|i d like to|let me) (?:send|leave|drop) (?:(?:atul|him) )?(?:a )?(?:message|note|dm)(?: (?:for|to) (?:atul|him))?$/.test(norm) ||
    /^(message|msg|dm|text|txt|ping) (atul|him|hm|you)$/.test(norm) ||
    /^(send|snd|leave|drop) (atul |him |hm |me )?(a )?(direct )?(message|msg|note|dm)( to (atul|him|hm|you))?$/.test(norm) ||
    /^(i want to|i d like to|id like to|can i|let me) (message|msg|dm|send a message to|leave a message for) (atul|him|hm|you)$/.test(norm) ||
    /^(direct message|send message|snd msg|leave message|msg)$/.test(norm)
  ) {
    const a2ui = buildPortfolioA2ui({ action: 'start_message', surfacePrefix: 'fast' });
    return {
      paragraphs: [
        'What would you like to tell Atul? You’ll see a draft before sending.'
      ],
      sources: [],
      sourceIds: [],
      mode: 'fast',
      action: 'start_message',
      ...(a2ui?.length ? { a2ui } : {})
    };
  }

  // 3b. Direct contact / links lookup (lists contacts and offers in-chat Telegram messaging).
  if (
    /^(contact|email|mail|reach out|github|linkedin|twitter|x|socials|social links)$/.test(norm) ||
    /^(how (can|do) i (contact|reach|email|connect with|message|get in touch with) (atul|him|you)|what is (atul s|atuls|his|your) (email|github|linkedin|contact|x|twitter)|where can i find (atul|him|you))$/.test(norm)
  ) {
    const doc = notesById.get('contact');
    const a2ui = buildPortfolioA2ui({
      sourceIds: [doc.id],
      action: 'offer_message',
      surfacePrefix: 'fast'
    });
    return {
      paragraphs: [
        doc.text,
        'You can also message him directly from here — would you like to?'
      ],
      sources: citationsFor([doc]),
      sourceIds: [doc.id],
      mode: 'fast',
      action: 'offer_message',
      ...(a2ui?.length ? { a2ui } : {})
    };
  }

  // 4. Direct competitive programming profiles lookup.
  if (/^(competitive programming(?: and certifications)?|honors|honours|achievements|certifications?|(?:what are|show me) (?:his|atul s|atuls) (?:honors|honours|achievements|certifications)|cp profiles|coding profiles|leetcode|codeforces|codechef|hackerrank|profiles)$/.test(norm)) {
    const doc = notesById.get('profiles');
    const a2ui = buildPortfolioA2ui({ sourceIds: [doc.id], surfacePrefix: 'fast' });
    return {
      paragraphs: [doc.text],
      sources: citationsFor([doc]),
      sourceIds: [doc.id],
      mode: 'fast',
      ...(a2ui?.length ? { a2ui } : {})
    };
  }

  // 5. Direct starter / overview lookups (only when not a nuanced follow-up).
  if (!history?.length || !followUpCue.test(cleaned)) {
    if (/^(projects|portfolio|what projects has atul built|what projects|list projects|show projects|what has atul built|what have you built|what is atul building)$/.test(norm)) {
      const doc = notesById.get('projects');
      const a2ui = buildPortfolioA2ui({ sourceIds: [doc.id], surfacePrefix: 'fast' });
      return {
        paragraphs: [doc.text],
        sources: citationsFor([doc]),
        sourceIds: [doc.id],
        mode: 'fast',
        ...(a2ui?.length ? { a2ui } : {})
      };
    }

    if (/^(stack|tech stack|skills|what is atul s tech stack|what is atuls tech stack|what is his tech stack|what are atul s skills|what skills does atul have|what languages does atul know)$/.test(norm)) {
      const doc = notesById.get('stack');
      return {
        paragraphs: [doc.text],
        sources: citationsFor([doc]),
        sourceIds: [doc.id],
        mode: 'fast'
      };
    }

    if (/^(about|about atul|who is atul|tell me about atul|background|bio)$/.test(norm)) {
      const doc = notesById.get('about');
      return {
        paragraphs: [doc.text],
        sources: citationsFor([doc]),
        sourceIds: [doc.id],
        mode: 'fast'
      };
    }

    if (/^(where do his ideas come from|where does atul get his ideas|ethos|engineering ethos|philosophy|what is atul s ethos|what is atuls ethos|principles)$/.test(norm)) {
      const doc = notesById.get('ethos');
      return {
        paragraphs: [doc.text],
        sources: citationsFor([doc]),
        sourceIds: [doc.id],
        mode: 'fast'
      };
    }
  }

  return null;
}

const SELF_SITE_HOSTS = new Set(['atulk.me', 'www.atulk.me']);

function isSelfSiteUrl(rawUrl) {
  try {
    return SELF_SITE_HOSTS.has(new URL(rawUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function citationsFor(documents) {
  const links = documents
    .flatMap(({ title, url, repo, links }) => links ?? [
      ...(url ? [{ title, url }] : []),
      ...(repo ? [{ title: `${title} GitHub`, url: repo }] : [])
    ])
    .filter((link) => link?.url && !isSelfSiteUrl(link.url));
  return [...new Map(links.map((link) => [link.url, link])).values()].slice(0, 6);
}

export function citationsByIds(sourceIds = []) {
  const docs = [];
  const seen = new Set();
  for (const id of Array.isArray(sourceIds) ? sourceIds : []) {
    const clean = String(id).trim().toLowerCase();
    if (!seen.has(clean) && notesById.has(clean)) {
      seen.add(clean);
      docs.push(notesById.get(clean));
    }
  }
  return citationsFor(docs);
}

export function buildFallbackAnswer(question, history = []) {
  const fast = matchFastPath(question, history);
  if (fast) return { ...fast, mode: 'fallback', notice: 'Showing curated portfolio notes.' };

  const namedProjects = findNamedEntries(question)
    .map((entry) => entry.document)
    .filter((doc) => projectIds.has(doc.id));

  const docs = namedProjects.length
    ? namedProjects.slice(0, 2)
    : retrieveDocuments(question, history, { limit: 2 });

  if (!docs.length) {
    return {
      ...unknownAnswer,
      mode: 'fallback',
      notice: 'Quick reply while live AI reconnects.'
    };
  }
  const sourceIds = docs.map(({ id }) => id);
  const a2ui = buildPortfolioA2ui({ sourceIds, question, surfacePrefix: 'fallback' });
  return {
    paragraphs: docs.map(({ text }) => text),
    sources: citationsFor(docs),
    sourceIds,
    ...(a2ui?.length ? { a2ui } : {}),
    mode: 'fallback',
    notice: 'Quick summary while live AI reconnects.'
  };
}
