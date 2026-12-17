import { sound } from './portfolio-feedback.js?v=6';
// Separate pieces keep the hit area stable as the drawing opens.
const stage = document.getElementById('figure-stage');
const { spring, stepS, register, clamp } = globalThis.HL;
stage.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg"  viewBox="0 0 166 138" stroke="currentColor" fill="var(--paper)" stroke-width=".84" stroke-linecap="round" stroke-linejoin="round">
 <defs><pattern id="dots" width="7" height="4" patternUnits="userSpaceOnUse"><path stroke="var(--muted)" stroke-width="1" d="M1 1h.01m3.5 2h.01"/></pattern>
 <radialGradient id="fade"><stop stop-color="white"/><stop offset="1"/></radialGradient><mask id="v"><ellipse fill="url(#fade)" stroke="none" cx="84" cy="92" rx="84" ry="46"/></mask></defs>
 <path fill="url(#dots)" opacity=".68" mask="url(#v)" d="M0 45H166V138H0Z" stroke="none"/>

 <path id="wires" fill="none"/>
 <g id="case"><path d="M49 78l47-10 28 9v6L91 101 49 81z"/>
 <path d="M40 25L80 5Q83 3 87 5l39 18q3 1 3 5v49q0 3-3 4L91 99 40 75z"/>
 <path d="M91 43l37-18M49 21l48 22v52m-48-74" stroke="var(--muted)" fill="none"/>
 <path d="M39 29q0-6 5-4l44 21q4 2 4 7v42q0 6-5 4L43 78q-4-2-4-6z"/>
 <g transform="matrix(1 .48 0 1 39 23)">
 <rect x="5" y="6" width="43" height="32" rx="5"/>
 <rect id="glass" x="7" y="8" width="39" height="28" rx="4" stroke="var(--muted)"/>
 <path id="scan" d="M11 12h31m-32 4h33m-33 4h33m-33 4h33m-33 4h33m-32 4h31" stroke-width=".45" opacity=".16"/>
 <g id="prompt" stroke-width="1.4" fill="none">
 <path d="M22 18v1.6m8-1.6v1.6M21 24q5 6 10 0"/>
 <path id="crt-pointer" d="M0 0l1 5 1-2 2-.3Z" stroke-width=".65" fill="currentColor"/>
 </g>
 <path d="M27 46h19m-18 1.5h17" />
 <rect id="power" x="6" y="44" width="5" height="5" rx="1" fill="var(--soft)"/>
 <path d="M14 48h5" stroke="var(--muted)"/>
 </g>
 <g transform="matrix(1 -.5 0 1 98 46)">
 <path d="M4 2v13m2-13v13m2-13v13m2-13v13m2-13v13m2-13v13m2-13v13m2-13v13m2-13v13m2-13v13m2-13v13m2-13v13" stroke-width=".7"/>
 <path d="M4 37h22M4 40h22M4 43h22" stroke="var(--muted)"/>
 </g>
 <path d="M73 16l5-2 18 8-5 3z" stroke="var(--muted)"/>
 </g><g id="keyboard"><path d="M10 98v4l63 30 24-12v-4z"/>
 <g transform="matrix(1 .48 -1 .5 34 86)">
 <rect width="63" height="24" rx="2"/>
 <rect id="key-anchor" x="8.18" y="7.5" width="5" height="4" visibility="hidden"/>
 <g id="caps" stroke-width=".48"> </g>
 </g></g>
 <g id="mouse">
 <rect x="103" y="94" width="29" height="21" fill="transparent" stroke="none"/>
 <path d="M105 105v2q1 7 11 4l12-6q3-1 2-5Z" fill="var(--soft)"/>
 <path d="M108 102l11-5q6-3 10 1t-2 6l-12 6q-10 2-10-3-1-3 3-5Z"/>
 <path id="left-button" d="M114 99l6-3q4-1 6 0l-8 5Z"/>
 <path id="right-button" d="M118 101l8-5q8 4 1 8l-4 2Z"/>
 <path id="wheel" d="M119 100l5-3" stroke-dasharray="1 1" stroke-width="1.55"/>
 </g>
 <g id="outlet">
 <path d="M6 70l12-6 13 6 2 8-15 7-14-7Z"/>
 <path d="M6 70l12 6 13-6M18 76v9" fill="none"/>
 <path d="M10 70l8-4 9 4-9 4Z" fill="var(--soft)" stroke-width=".55"/>
 <path d="M15.5 69h.5m4 2h.5" stroke-width="1.8"/>
 </g>
 <path id="power-wire" fill="none" stroke-width="1.16"/>
 <g id="plug"><rect x="-10" y="-9" width="20" height="18" fill="transparent" stroke="none"/>
 <path id="pins" d="M-2 3v4m4-3v4" stroke-width="1.3"/>
 <path d="M-4-3Q0-6 4-3V3Q0 6-4 3ZM-1-4v-3h2v3"/>
 <path d="M-3 1q3 2 6 0" stroke-width=".5"/>
 </g>
 <rect id="switch" width="18" height="16" fill="transparent" stroke="none"/>
</svg>`;
stage.hidden = false;

const screen = stage.querySelector('#case');
const keys = stage.querySelector('#keyboard');
const mouse = stage.querySelector('#mouse');

const lift = spring(0, { eps: 0.001 });
const lean = spring(0, { eps: 0.001 });
let pinned = false;

const $ = (id) => stage.querySelector('#' + id);
const plug = $('plug'),
  toggle = $('switch'),
  caps = $('caps');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let connected = false,
  wanted = true,
  bootTimer,
  mouseTimer;
try {
  wanted = localStorage.getItem('computer-switch') !== 'off';
  connected = localStorage.getItem('computer-connected') === 'yes';
} catch {}
export const needsPlug = () => !connected && wanted;
export const powered = () => connected && wanted;
function updatePower() {
  clearTimeout(bootTimer);
  const wasOn = stage.classList.contains('on');
  stage.classList.toggle('on', powered());
  stage.classList.toggle('shutdown', wasOn && !powered());
  if (!powered()) stage.classList.remove('typing');
  stage.classList.toggle('boot', powered());
  if (powered()) bootTimer = setTimeout(() => stage.classList.remove('boot'), 800);
  toggle.setAttribute('aria-pressed', String(wanted));
  plug.setAttribute('aria-label', connected ? 'Unplug computer' : 'Plug in computer');
  stage.dispatchEvent(new Event('powerchange'));
  try {
    localStorage.setItem('computer-switch', wanted ? 'on' : 'off');
    localStorage.setItem('computer-connected', connected ? 'yes' : 'no');
  } catch {}
}
export function carry(value) {
  // Lift the loose plug clear of the outlet before rotating upright.
  // The last part of the stroke is vertical, along the socket pins.
  const ramp = (start, end) => {
    const t = clamp((value - start) / (end - start), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const liftPlug = ramp(0, 0.61);
  const align = ramp(0.36, 0.75);
  const insert = ramp(0.82, 1);
  const x = 13 + 14 * liftPlug - 9 * align;
  const y = 91 - 35 * liftPlug + 10 * insert;
  const angle = 69 * (1 - align);
  const r = (angle * Math.PI) / 180;
  plug.setAttribute('transform', `translate(${x} ${y}) rotate(${angle})`);
  // Each exposed pin ends precisely at its hole as the plug seats.
  const depth = 4 * (1 - insert);
  $('pins').setAttribute('d', `M-2.25 3v${depth}M2.25 5v${depth}`);
  $('pins').style.visibility = depth < 0.05 ? 'hidden' : 'visible';
  const endX = x + 7 * Math.sin(r),
    endY = y - 7 * Math.cos(r);
  tip.x = endX;
  tip.y = endY;
  tip.dx = Math.sin(r);
  tip.dy = -Math.cos(r);
  loop.wake();
}
// The strain relief fixes the tangent at the plug. The free cable follows
// a damped chain, with gravity in SVG units/s² and a soft stretch limit.
const cord = Array.from({ length: 13 }, () => ({ x: 0, y: 0, vx: 0, vy: 0 }));
let initialized = false;
const tip = { x: 0, y: 0, dx: 0, dy: 0 };
function drawCord(dt) {
  const last = cord.length - 1;
  const a = cord[0],
    b = cord[last];
  a.x = 39 + lean.x * 3;
  a.y = 55 - 4 * lift.x;
  b.x = tip.x;
  b.y = tip.y;
  const distance = Math.hypot(b.x - a.x, b.y - a.y);
  const tension = clamp(distance / 40, 0, 1);
  const stiffness = 92 + 80 * tension;
  const gravity = 820;
  // Bending stiffness keeps the cable clear of the outlet and maintains a
  // short straight section at each connector even as the slack changes.
  const c1x = a.x - 16 + 11 * tension,
    c1y = a.y - 17 + 22 * tension;
  const c2x = b.x + tip.dx * 16,
    c2y = b.y + tip.dy * 22;
  const maxSegment = Math.max(43, distance * 1.17) / last;
  const steps = Math.max(1, Math.ceil(dt * 180));
  const h = dt / steps;
  const snap = !initialized || motion.matches;
  let moving = false;
  for (let step = 0; step < steps; step++) {
    let speed = 0;
    for (let i = 1; i < last; i++) {
      const p = cord[i],
        u = i / last,
        v = 1 - u;
      const curve = (start, c1, c2, end) =>
        v ** 3 * start + 3 * v * v * u * c1 + 3 * v * u * u * c2 + u ** 3 * end;
      const x = curve(a.x, c1x, c2x, b.x);
      const y = curve(a.y, c1y, c2y, b.y);
      const weight = gravity * Math.sin(Math.PI * u);
      if (snap) {
        p.x = x;
        p.y = y + weight / stiffness;
        p.vx = p.vy = 0;
        continue;
      }
      let fx = stiffness * (x - p.x),
        fy = stiffness * (y - p.y) + weight;
      for (const other of [cord[i - 1], cord[i + 1]]) {
        const dx = other.x - p.x,
          dy = other.y - p.y,
          d = Math.hypot(dx, dy);
        if (d > maxSegment) {
          const pull = (470 * (d - maxSegment)) / d;
          fx += dx * pull;
          fy += dy * pull;
        }
      }
      p.vx += (fx - 12 * p.vx) * h;
      p.vy += (fy - 12 * p.vy) * h;
      speed = Math.max(speed, Math.abs(p.vx), Math.abs(p.vy));
    }
    for (let i = 1; i < last; i++) {
      const p = cord[i];
      p.x += p.vx * h;
      p.y += p.vy * h;
      if (p.y > 94) {
        p.y = 94;
        p.vy = 0;
      }
    }
    moving = speed > 0.07;
  }
  initialized = true;
  let d = `M${a.x} ${a.y}`;
  for (let i = 1; i < last; i++) {
    const p = cord[i],
      q = cord[i + 1];
    d += `Q${p.x} ${p.y} ${(p.x + q.x) / 2} ${(p.y + q.y) / 2}`;
  }
  $('power-wire').setAttribute('d', d + `L${b.x} ${b.y}`);
  return moving;
}
export function connect() {
  if (connected) return;
  connected = true;
  carry(1);
  updatePower();
  if (powered()) sound('boot');
}
function control(node, label, click) {
  node.setAttribute('role', 'button');
  node.setAttribute('tabindex', '0');
  node.setAttribute('aria-label', label);
  node.addEventListener('click', click);
  node.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) click(e);
    }
  });
}
control(plug, 'Plug in computer', () => {
  sound('plug');
  if (!connected) connect();
  else {
    connected = false;
    carry(0);
    updatePower();
  }
});
$('outlet').addEventListener('click', () => plug.dispatchEvent(new Event('click')));
control(toggle, 'Computer power switch', () => {
  wanted = !wanted;
  if (!connected) carry(0);
  updatePower();
  sound(powered() ? 'boot' : 'switch');
});
control(screen, 'Toggle exploded view and invite developer', () => {
  pinned = !pinned;
  screen.setAttribute('aria-pressed', String(pinned));
  pose(pinned ? 1 : 0);
  stage.dispatchEvent(new Event('visit'));
});
screen.setAttribute('aria-pressed', 'false');
const mx = spring(0, { k: 220, c: 21 }),
  my = spring(0, { k: 220, c: 21 });
const bend = spring(0, { k: 65, c: 9 });
let drag,
  dragged = false;
export const displaced = () => Math.hypot(mx.t, my.t) > 1;
export function restoreMouse(fraction) {
  mx.t *= 1 - fraction;
  my.t *= 1 - fraction;
  loop.wake();
}
function pointIn(node, e) {
  return new DOMPoint(e.clientX, e.clientY).matrixTransform(node.getScreenCTM().inverse());
}
function moveMouse(x, y) {
  // Keep the shell off the keyboard, below the case and within cable reach.
  mx.t = clamp(x, -6, 23);
  my.t = clamp(y, -6, Math.sqrt(27 ** 2 - mx.t ** 2));
  loop.wake();
}
let rightButton = false;
mouse.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || drag) return;
  const p = pointIn(stage.querySelector('svg'), e);
  drag = { id: e.pointerId, x: p.x - mx.x, y: p.y - my.x, start: p };
  dragged = false;
  rightButton = e.target.id === 'right-button';
  mouse.setPointerCapture(e.pointerId);
  mouse.classList.add('held');
});
mouse.addEventListener('pointermove', (e) => {
  if (e.pointerId !== drag?.id) return;
  const p = pointIn(stage.querySelector('svg'), e);
  dragged ||= Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > 2;
  if (dragged) moveMouse(p.x - drag.x, p.y - drag.y);
});
mouse.addEventListener('lostpointercapture', () => {
  drag = null;
  mouse.classList.remove('held');
});
mouse.addEventListener('keydown', (e) => {
  if (!e.key.startsWith('Arrow')) return;
  e.preventDefault();
  moveMouse(
    mx.t + ({ ArrowLeft: -4, ArrowRight: 4 }[e.key] || 0),
    my.t + ({ ArrowUp: -4, ArrowDown: 4 }[e.key] || 0),
  );
});
function pressMouse(right) {
  sound('mouse');
  mouse.dataset.pressed = right ? 'right' : 'left';
  clearTimeout(mouseTimer);
  mouseTimer = setTimeout(() => delete mouse.dataset.pressed, 160);
}
control(mouse, 'Miniature mouse. Drag or use arrow keys to move.', (e) => {
  if (dragged && e.type === 'click') return;
  pressMouse(e.type === 'click' && rightButton);
});
mouse.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  pressMouse(true);
});
mouse.addEventListener(
  'wheel',
  (e) => {
    $('wheel').setAttribute(
      'stroke-dashoffset',
      Number($('wheel').getAttribute('stroke-dashoffset')) + Math.sign(e.deltaY),
    );
  },
  { passive: true },
);
// Key centers live in the keyboard's local oblique projection.
const tiles = [];
const layout = [
  ['escape', ...'1234567890-='],
  ['tab', ...'qwertyuiop[]'],
  ['capslock', ..."asdfghjkl;'", 'enter'],
  ['shift', ...'zxcvbnm,./', 'arrowup', 'backspace'],
  ['control', 'alt', 'meta', ' ', 'alt', 'arrowleft', 'arrowdown', 'arrowright'],
];
const pitch = 57 / 13;
for (const [row, labels] of layout.entries()) {
  let x = 3;
  for (const letter of labels) {
    const w = (letter === ' ' ? 6 : 1) * pitch;
    const y = 2 + row * 4;
    const wall = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    wall.setAttribute('fill', 'var(--soft)');
    const tile = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    for (const [attr, v] of Object.entries({ x, y, width: w - 0.32, height: 3.68, rx: 0.48 }))
      tile.setAttribute(attr, v);
    tiles.push({
      tile,
      wall,
      letter,
      x: x + w / 2,
      y: y + 2,
      w,
      z: spring(0, { k: 320, c: 23 }),
      height: 0,
    });
    x += w;
  }
}
// Rear keys first, so the nearer side walls occlude them.
tiles.sort((a, b) => a.y + a.x - b.y - b.x);
for (const key of tiles) caps.append(key.wall, key.tile);
function distance(k, point) {
  const dx = Math.max(0, Math.abs(k.x - point.x) - (k.w - pitch) / 2);
  return Math.hypot(dx, k.y - point.y);
}
let flashTimer;
function hit(key) {
  if (!key) return;
  sound('key');
  stage.classList.add('key-activity');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => stage.classList.remove('key-activity'), 95);
  clearTimeout(key.timer);
  key.tile.setAttribute('fill', 'currentColor');
  key.down = true;
  loop.wake();
  key.timer = setTimeout(() => {
    key.down = false;
    key.tile.removeAttribute('fill');
    loop.wake();
  }, 100);
}
export function typeKey(index) {
  hit(tiles.find((k) => k.letter === (index ? 'a' : 'z')));
}
function localPoint(event) {
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(caps.getScreenCTM().inverse());
}
control(keys, 'Play miniature keyboard', (event) => {
  const point = event.type === 'click' ? localPoint(event) : { x: 30, y: 18 };

  hit(tiles.reduce((a, b) => (distance(a, point) < distance(b, point) ? a : b)));
});
document.addEventListener('keydown', (e) => {
  if (
    e.repeat ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.target.closest('input,textarea,dialog,[contenteditable],[role=button]')
  )
    return;
  const key = tiles.find((k) => k.letter === e.key.toLowerCase());
  if (key) {
    activity();
    hit(key);
  }
});
const slack = spring(0, { k: 60, c: 9 });
const loop = register(stage, (dt) => {
  if (!tip.x) return false;
  const moving = stepS(lift, dt),
    turning = stepS(lean, dt);
  const h = lift.x,
    sx = lean.x * 3,
    sy = -4 * h;
  slack.t = h * 6;
  let active = stepS(slack, dt);
  screen.setAttribute('transform', `translate(${sx} ${sy})`);
  keys.setAttribute('transform', `translate(${-6 * h} ${5 * h})`);
  bend.t = mx.x * 0.5 - my.x * 0.35;
  for (const sp of [mx, my, bend]) if (stepS(sp, dt)) active = true;
  const dx = mx.x + 5 * h,
    dy = my.x + 2 * h;
  mouse.setAttribute('transform', `translate(${dx} ${dy})`);
  $('crt-pointer').setAttribute('transform', `translate(${15 + mx.x * 0.85} ${14 + my.x * 0.56})`);
  toggle.setAttribute('x', 38 + sx);
  toggle.setAttribute('y', 66 + sy);

  $('wires').setAttribute(
    'd',
    `M${34 - 6 * h} ${87 + 5 * h} C${59 - slack.x} 99 93 109 ${113 + sx} ${78 + sy} M${124 + sx} ${68 + sy} C${168 - slack.x + bend.x} 64 ${136 + dx - bend.x} ${80 + dy * 0.45} ${124 + dx} ${97 + dy}`,
  );
  if (drawCord(dt)) active = true;
  for (const key of tiles) {
    key.z.t = key.down ? 0 : (0.9 + 1.65 * h) * (1 - key.height);
    if (stepS(key.z, dt)) active = true;
    const shift = Math.max(0, key.z.x);
    if (key.drawn === shift) continue;
    key.drawn = shift;
    const x = key.x - key.w / 2,
      y = key.y - 2;
    key.wall.setAttribute(
      'd',
      `M${x - shift} ${y + 3.68 - shift}l${shift} ${shift}h${key.w - 0.32}v-3.68l${-shift} ${-shift}Z`,
    );
    key.tile.setAttribute('transform', `translate(${-shift} ${-shift})`);
  }
  return moving || turning || active;
});
function pose(height, x = 0) {
  lift.t = height;
  lean.t = x;
  loop.wake();
}
let lastPoint;
function activity(e) {
  if (e?.type === 'pointermove') {
    if (lastPoint?.[0] === e.clientX && lastPoint[1] === e.clientY) return;
    lastPoint = [e.clientX, e.clientY];
  }
  stage.dispatchEvent(new Event('activity'));
}
for (const event of [
  'pointermove',
  'pointerdown',
  'pointerup',
  'pointercancel',
  'keydown',
  'click',
  'wheel',
])
  stage.addEventListener(event, activity, { capture: true, passive: true });
stage.addEventListener('pointermove', (event) => {
  if (drag) return;
  const p = pointIn(stage.querySelector('svg'), event);
  if (!pinned && event.pointerType === 'mouse')
    pose(clamp(p.y / 115, 0.35, 1), clamp(p.x / 83 - 1, -1, 1));
  const point = localPoint(event);
  for (const k of tiles)
    k.height = motion.matches ? 0 : 0.93 * Math.exp(-(distance(k, point) ** 2) / 46);
  loop.wake();
});
stage.addEventListener('pointerleave', () => {
  for (const k of tiles) k.height = 0;
  if (!pinned) pose(0);
  loop.wake();
});
updatePower();
carry(connected ? 1 : 0);
loop.wake();
