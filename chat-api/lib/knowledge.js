// Pure browser + Node ESM portfolio knowledge base.
// Publish only information already shared on the portfolio or linked public pages.
import { buildAnswerA2ui, sanitizeActionUrl } from './a2ui.js';

export const starterPrompts = [
  { label: 'What has Atul built?', question: 'What projects has Atul built?' },
  { label: 'Where do his ideas come from?', question: 'Where do his ideas come from?' },
  { label: 'Competitive programming and certifications', question: 'Competitive programming and certifications' },
  { label: 'Leave Atul a message', question: 'I want to leave Atul a message.' }
];

export const publicNotes = [
  {
    id: 'about',
    title: 'About Atul',
    url: 'https://atulk.me/',
    summary: 'Final-year CSE student at Parul University (8.35 CGPA) in Vadodara (from Rourkela, India) focused on backend systems, concurrent apps, and applied AI.',
    text: 'Atul Kumar is a final-year B.Tech Computer Science and Engineering student at Parul University (CGPA 8.35 / 10.0, 2023–2027) based in Vadodara who grew up in Rourkela, India. He focuses on backend and systems engineering with strong DSA foundations—building reliable APIs, concurrent Go services, LLM/RAG features, and practical developer tools.'
  },
  {
    id: 'stack',
    title: 'Tech stack & skills',
    url: 'https://atulk.me/',
    summary: 'C++, Java, Go, Python, TypeScript; FastAPI, REST, WebSockets, PostgreSQL, SQLite; React, Vite, Next.js; Docker, Linux, CI/CD; Gemini, Groq, RAG, FAISS, XGBoost, MCP.',
    text: 'Atul works with C++, Java, Go, Python, and TypeScript. On the backend he uses FastAPI, REST APIs, WebSockets, PostgreSQL, and SQLite; on the frontend React, Vite, and Next.js; and across tooling Git, Docker, Linux, CI/CD, and cloud deployment. For AI & ML he uses the Gemini API, Groq, RAG, FAISS, XGBoost, scikit-learn, MCP, Claude Code, and Codex. He is also an Oracle Certified Java SE 17 Developer.'
  },
  {
    id: 'ethos',
    title: 'Engineering ethos',
    url: 'https://atulk.me/',
    summary: 'Atul finds ideas in problems people describe online, learns by building tools, and explores making products solo with AI.',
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
    text: 'Atul has solved over 700 algorithm problems. His peak ratings are 1514 on Codeforces (Specialist) and 1604 on CodeChef (3-star). He’s also an Oracle Certified Java SE 17 Developer.'
  },
  {
    id: 'projects',
    title: 'Portfolio projects',
    url: 'https://atulk.me/#projects',
    summary: 'Ten featured projects: TrialSync, faintly.cv, Timelines, Morning, ClawForge, Frost, apsis, Stickies, Subpoena, and DOOR.',
    text: 'Atul’s portfolio features ten projects: TrialSync (clinical-trial eligibility screening with evidence), faintly.cv (encrypted ephemeral paste and live collaboration, formerly 0xbin), Timelines (interactive one-page HTML artifact builder), Morning (multilingual browser voice assistant), ClawForge (3D CAD studio and AI inference benchmark), Frost (local Linux file manager with a browser UI), apsis (Solana payment simulation and rent recovery), Stickies (native edge-of-screen desktop notes), Subpoena (courtroom-themed GitHub rap sheets), and DOOR (local-first GATE CS and DA practice).'
  },
  {
    id: '0xbin',
    title: 'faintly.cv',
    url: 'https://faintly.cv/',
    repo: 'https://github.com/0atxl/faintly',
    summary: 'Open-source ephemeral paste sharing & live collaboration with auto-expiry, burn-after-read, AES-256-GCM encryption, and WebSockets (Go, SQLite).',
    text: 'faintly.cv (formerly 0xbin) is an open-source ephemeral paste and live collaboration service where pastes expire or burn after reading. Built with a Go backend, CI/CD, SQLite persistence, and AES-256-GCM client-side encryption, it supports real-time WebSocket rooms with revision-aware concurrent editing and persisted revision history.'
  },
  {
    id: 'timelines',
    title: 'Timelines',
    url: 'https://gettimelines.vercel.app/',
    repo: 'https://github.com/0atxl/Timelines',
    summary: 'Interactive one-page HTML artifact builder turning requirements into editable study plans, presentations, and project overviews.',
    text: 'Timelines is a tool that turns a set of requirements into an editable, interactive one-page HTML plan for study plans, presentations, and project overviews. It uses a validated document-generation pipeline with responsive editing, interactive timelines, expandable phases, checkable tasks, and browser-local drafts.'
  },
  {
    id: 'trialsync',
    title: 'TrialSync',
    url: 'https://trialsync.atuls.me/',
    repo: 'https://github.com/0atxl/TrialSync',
    summary: 'Clinical-trial patient eligibility screening with criterion-level evidence trails (FastAPI, React, PostgreSQL, LangChain, Gemini).',
    text: 'TrialSync is an academic project for screening patients against clinical-trial eligibility criteria, producing an evidence trail with criterion-level evidence and missing information for each match. It uses FastAPI, React, PostgreSQL transactions, and Alembic migrations, paired with a LangChain and Gemini retrieval workflow that generates structured summaries citing approved trial criteria.'
  },
  {
    id: 'morning',
    title: 'Morning',
    url: 'https://morning.atuls.me/',
    repo: 'https://github.com/0atxl/morning',
    summary: 'Multilingual browser voice assistant for reminders, email drafts, and sourced answers (React, TS, Go on Azure, Deepgram, Groq).',
    text: 'Morning is a multilingual browser voice assistant for setting reminders, drafting editable emails, and getting sourced answers. It combines a React and TypeScript frontend with a Go API on Azure, Deepgram live transcription, and Groq structured JSON with server-side validation, using Tavily MCP and Open-Meteo for read-only lookups while leaving email drafts for users to review and send.'
  },
  {
    id: 'clawforge',
    title: 'ClawForge',
    url: 'https://tryclawforge.vercel.app/',
    repo: 'https://github.com/0atxl/clawforge',
    summary: 'Interactive 3D CAD studio streaming structured assemblies into Three.js with a side-by-side AI inference benchmark.',
    text: 'ClawForge is an interactive 3D CAD studio with a side-by-side AI inference benchmark. It streams structured CAD assemblies into a Three.js viewer and compares inference throughput, with interactive controls for inspecting parts, exploded views, and cross-section cutaways.'
  },
  {
    id: 'subpoena',
    title: 'Subpoena',
    url: 'https://subpoena.vercel.app/',
    repo: 'https://github.com/0atxl/subpoena',
    summary: 'Turns public GitHub repository and activity data into courtroom-themed summaries and printable rap sheets.',
    text: 'Subpoena transforms public GitHub repository and contribution activity into courtroom-themed summaries and printable rap sheets, generating shareable cards directly from public GitHub data.'
  },
  {
    id: 'stickies',
    title: 'Stickies',
    url: 'https://getstickies.vercel.app/',
    repo: 'https://github.com/0atxl/stickies',
    summary: 'Small native desktop notes app that stays docked at the edge of the screen.',
    text: 'Stickies is a lightweight, native desktop notes application designed to stay neatly docked at the edge of the screen for quick note-taking. Both its website and GitHub repository are linked on the portfolio.'
  },
  {
    id: 'apsis',
    title: 'apsis',
    url: 'https://ap-sis.vercel.app/',
    repo: 'https://github.com/0atxl/ap-sis',
    summary: 'Simulates Solana payments before signing and closes empty token accounts in the same transaction to recover SOL deposits.',
    text: 'apsis simulates Solana payments before signing and can bundle closing eligible empty token accounts into the same transaction to recover their refundable SOL rent deposits. The public demo runs on Solana Devnet and recovers existing deposits rather than generating yield.'
  },
  {
    id: 'frost',
    title: 'Frost',
    url: 'https://getfrost.vercel.app/',
    repo: 'https://github.com/0atxl/frost',
    summary: 'Local Linux file manager with a browser interface and an interactive sample-file demo.',
    text: 'Frost is a local Linux file manager featuring a browser-based interface. Its public website includes an interactive demo powered by sample files, and both source code and releases are published on GitHub.'
  },
  {
    id: 'door',
    title: 'DOOR',
    url: 'https://doorprep.vercel.app/',
    summary: 'Local-first practice app for the GATE CS and DA exams.',
    text: 'DOOR is a local-first practice application built for preparing for the GATE CS (Computer Science) and DA (Data Science & Artificial Intelligence) exams, with a public demo available at doorprep.vercel.app.'
  }
];

export const notesById = new Map(publicNotes.map((note) => [note.id, note]));

export const projectIds = new Set(['0xbin', 'trialsync', 'timelines', 'morning', 'clawforge', 'subpoena', 'stickies', 'apsis', 'frost', 'door']);
export const allProjectNotes = publicNotes.filter((note) => projectIds.has(note.id));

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
    if (safe) ALLOWED_PORTFOLIO_URLS.add(safe);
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

export const portfolioKnowledgePrompt = [
  'Portfolio knowledge for Atul Kumar (handle: 0atxl, email: hello@atulk.me):',
  ...publicNotes.map((note) => `[${note.id}] ${note.title}: ${note.text}`)
].join('\n');

export function buildPortfolioA2ui(options = {}) {
  return buildAnswerA2ui({
    ...options,
    notesById,
    allProjectNotes,
    projectIdSet: projectIds
  });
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
