const speaker = document.querySelector('#sound-toggle');
let audio,
  enabled = false;
try {
  enabled = localStorage.getItem('portfolio-sound') === 'on';
} catch {}
function sync() {
  speaker.setAttribute('aria-pressed', String(enabled));
  speaker.title = enabled ? 'Mute sounds' : 'Enable sounds';
}
sync();
function unlock() {
  if (!enabled || !window.AudioContext) return;
  audio ||= new AudioContext();
  if (audio.state === 'suspended') audio.resume();
}
for (const event of ['pointerdown', 'keydown'])
  document.addEventListener(event, unlock, { capture: true });
speaker.addEventListener('click', () => {
  enabled = !enabled;
  sync();
  try {
    localStorage.setItem('portfolio-sound', enabled ? 'on' : 'off');
  } catch {}
  unlock();
  sound('boot');
});
const tones = {
  key: [530, 0.044],
  mouse: [880, 0.034],
  plug: [235, 0.09],
  switch: [400, 0.055],
  land: [175, 0.08],
  boot: [660, 0.23],
  paper: [1600, 0.16],
};
export function sound(kind) {
  if (!enabled || audio?.state !== 'running' || document.hidden) return;
  const [hz, duration] = tones[kind];
  const now = audio.currentTime;
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(kind === 'paper' ? 0.009 : 0.042, now + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  gain.connect(audio.destination);
  let source;
  if (kind === 'paper') {
    source = audio.createBufferSource();
    source.buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
    const channel = source.buffer.getChannelData(0);
    for (let i = 0; i < channel.length; i++)
      channel[i] = (Math.random() - 0.5) * (1 + Math.sin(i * 0.008));
  } else {
    source = audio.createOscillator();
    source.type = kind === 'boot' ? 'sine' : 'triangle';
    source.frequency.setValueAtTime(hz, now);
    source.frequency.setValueAtTime(kind === 'boot' ? 990 : hz * 0.53, now + duration * 0.31);
  }
  source.connect(gain);
  source.start(now);
  source.stop(now + duration);
}
document.querySelector('#theme-toggle').addEventListener('click', () => sound('switch'));
document.querySelector('#resume-copy-tab').addEventListener('click', () => sound('paper'));

// Browser-managed hotspots keep the cursor in sync with the native pointer.
const cuff = 'M9 21.5l11 .2-.3 4-11-.3ZM10 25l2-3m1 3 2-3m1 3 2-3';
const cursors = {
  arrow: [16, 3, 2, 'M3 2Q4 12 5 21L10 15.5 17 25 19 23 13.8 13.7 21 15Z'],
  hand: [
    17,
    11,
    2,
    'M9 22Q6 17 3 14Q2 10 6 12L9 15 8.8 4Q10.5 0 12 4L12.5 10Q14 7 16 10Q18 8 20 11Q25 10 22 17L20 22Z' +
      cuff,
  ],
  open: [
    18,
    14,
    12,
    'M9 22L2 14Q1 10 5 12L8 15 5 6Q5 3 8 5L11 12 10 3Q12 0 13 3L15 11 16 4Q18 1 19 5L18 12 22 7Q25 6 24 10L20 22Z' +
      cuff,
  ],
  grab: [
    18,
    14,
    13,
    'M9 22L3 15Q2 10 6 10Q7 5 11 7Q14 4 17 7Q20 6 21 9Q27 9 20 22ZM6 10Q11 9 13 13L9 15M11 7L10 10M17 7L15 11M21 9L19 12' +
      cuff,
  ],
  cross: [
    14,
    14,
    14,
    'M14 2V11M14 17V26M2 14H11M17 14H26M22 14A8 8 0 1 1 6 14A8 8 0 1 1 22 14ZM14 14h.1',
  ],
};
for (const name of ['plus', 'minus'])
  cursors[name] = [
    18,
    10,
    10,
    'M16 17L22 25Q26 26 25 22L17 15ZM18.5 10Q18 19 10 18.5Q2 18 2 10Q2 2 10 2Q19 2 18.5 10ZM6 10H14' +
      (name === 'plus' ? 'M10 6V14' : ''),
  ];
function inkCursors() {
  const dark = document.body.classList.contains('dark-mode');
  const [ink, paper] = dark ? ['#faf9f6', '#161615'] : ['#201f1e', '#fffefa'];
  for (const [name, [size, x, y, d]] of Object.entries(cursors)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 28 28" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" fill="none" stroke="${paper}" stroke-width="3.4"/><path d="${d}" fill="${name === 'cross' ? 'none' : paper}" stroke="${ink}" stroke-width="1.9"/></svg>`;
    document.documentElement.style.setProperty(
      '--cursor-' + name,
      `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${Math.round((x * size) / 28)} ${Math.round((y * size) / 28)}`,
    );
  }
}
inkCursors();
new MutationObserver(inkCursors).observe(document.body, {
  attributes: true,
  attributeFilter: ['class'],
});
