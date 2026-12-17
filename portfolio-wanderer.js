import {
  needsPlug,
  connect,
  carry,
  powered,
  displaced,
  restoreMouse,
  typeKey,
} from './portfolio-figure.js?v=7';
import { sound } from './portfolio-feedback.js?v=6';
import { createRig, ease, mix } from './portfolio-rig.js?v=6';

const avatar = document.querySelector('.wanderer-btn');
const rail = avatar.parentElement;
const note = rail.querySelector('.wanderer-note');
const controls = document.querySelector('.site-controls');
const name = document.querySelector('.site-name');
const stage = document.querySelector('#figure-stage');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const draw = createRig(avatar);
const guest = avatar.querySelector('#guest');
const cord = avatar.querySelector('#cord');
const { sin, cos, PI } = Math;
const tau = 2 * PI;
const pulse = (t, start, end, ramp) => ease((t - start) / ramp) * ease((end - t) / ramp);
const pair = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
function blend(a, b, t) {
  const result = { ...a };
  for (const key of ['hip', 'lean', 'front', 'turn', 'pitch', 'twist', 'breath']) {
    result[key] = mix(a[key] || 0, b[key] || 0, t);
  }
  for (const key of ['feet', 'hands']) result[key] = a[key].map((p, i) => pair(p, b[key][i], t));
  return result;
}

function seated(t) {
  const swing = (phase, offset) => {
    const angle = 0.14 + (0.24 + 0.21 * cos(t * 0.64)) * sin(phase) + 0.62 * pulse(t % 19, 11, 15, 1.3);
    return [9.4 + offset + 9.4 * sin(angle), -2 + 9.4 * cos(angle), 22 - angle * 38];
  };
  return {
    hip: -2,
    lean: -0.08 + 0.035 * sin(t * 1.6),
    breath: 0.24 * sin(t * 2.5),
    front: 0.52,
    turn: 0.65,
    pitch: 0,
    feet: [swing(2.66 * t, 1.3), swing(2.66 * t + 1.94, -1.4)],
    hands: [
      [5, -1],
      [-4.5, -1],
    ],
  };
}

// During stance the ankle travels backwards by exactly the displacement
// of the body. The swing passes through toe-off, clearance and heel strike.
// Twenty samples per half stride. Each leg alternates planted contact
// with these forward displacement, ankle height and shoe pitch samples.
// The heel lingers behind the hip before the knee carries it through.
const swingKeys = [
  [-0.5, -1.5, 0],
  [-0.54, -2.6, 17],
  [-0.56, -3.63, 31],
  [-0.56, -4.34, 40],
  [-0.54, -4.96, 46],
  [-0.51, -5.44, 48],
  [-0.46, -5.76, 47],
  [-0.4, -5.95, 44],
  [-0.32, -5.98, 39],
  [-0.24, -5.81, 33],
  [-0.15, -5.55, 26],
  [-0.05, -5.21, 19],
  [0.05, -4.8, 11],
  [0.15, -4.37, 4],
  [0.24, -3.89, -2],
  [0.33, -3.41, -8],
  [0.41, -2.94, -12],
  [0.47, -2.5, -14],
  [0.51, -2.07, -12],
  [0.52, -1.77, -7],
  [0.5, -1.5, 0],
];
function step(phase, length) {
  if (phase <= 0.5) return [(0.5 - 2 * phase) * length, -1.5, 0];
  const sample = (phase - 0.5) * 40;
  const i = Math.min(19, Math.floor(sample));
  const [x, y, pitch] = pair(swingKeys[i], swingKeys[i + 1], sample - i);
  return [x * length, y, pitch];
}
function walk(cycles, length, weight = 1) {
  const p = cycles % 1,
    beat = cos(tau * p);
  const stand = {
    hip: -20.41,
    lean: 0.025,
    front: 0.22,
    turn: 1,
    pitch: 0,
    feet: [
      [1.5, -1.5, 0],
      [-1.5, -1.5, 0],
    ],
    hands: [
      [2, -19.3],
      [-1, -19.3],
    ],
  };
  // Derive pelvis height from the planted foot. A brief compression
  // follows heel strike, then the supporting knee extends at midstance.
  const phase = (2 * p) % 1;
  const reach = (0.5 - phase) * length - 0.72 * Math.cos(PI * phase);
  const supportHeight =
    -1.5 - Math.sqrt(18.96 ** 2 - reach ** 2) + 0.52 * pulse(phase, 0.01, 0.38, 0.14);
  return blend(
    stand,
    {
      hip: supportHeight,
      lean: 0.093 + 0.026 * sin(tau * p),
      front: 0.08,
      turn: 1,
      pitch: 2 * cos(2 * tau * p),
      twist: -0.62 * beat,
      feet: [step(p, length), step((p + 0.5) % 1, length)],
      hands: [
        [1 - 6 * beat, -19.48 + sin(tau * p)],
        [1 + 6 * beat, -19.48 - sin(tau * p)],
      ],
    },
    weight,
  );
}

const crouch = {
  hip: -7.2,
  lean: 0.61,
  turn: 0.72,
  pitch: 18,
  front: 0.28,
  feet: [
    [7, -1.5, 0],
    [1, -1.5, 0],
  ],
  hands: [
    [12, -6],
    [2, -4],
  ],
};
function rise(t, time) {
  if (t < 0.46) return blend(seated(time), crouch, ease(t / 0.46));
  return blend(crouch, walk(0, 0, 0), ease((t - 0.46) / 0.54));
}

function entrance(t) {
  const peek = {
    hip: 14,
    lean: 0,
    front: 1,
    turn: 0,
    pitch: -10,
    hands: [
      [5, -0.6],
      [-5, -0.6],
    ],
    feet: [
      [3, 29, 45],
      [-3, 29, 45],
    ],
  };
  const pull = {
    hip: 1,
    lean: 0.37,
    front: 0.64,
    turn: 0.6,
    pitch: 24,
    hands: [
      [7, -1],
      [-2, -1],
    ],
    feet: [
      [8, -1.5, 0],
      [-2, 16, 55],
    ],
  };
  const pose =
    t < 1.42
      ? blend({ ...peek, hip: 23 }, peek, ease(t / 0.86))
      : t < 2.22
        ? blend(peek, pull, ease((t - 1.42) / 0.8))
        : t < 2.85
          ? blend(pull, crouch, ease((t - 2.22) / 0.63))
          : rise(0.46 + 0.54 * ease((t - 2.85) / 0.65), t);
  pose.clip = t < 2.84;
  pose.blink = t > 1.08 && t < 1.24;
  return pose;
}

let remembered = false;
try {
  remembered = localStorage.getItem('developer-arrived') === '1';
} catch {}
let mode = remembered || reduced.matches ? 'idle' : 'arrival';
let position = mode === 'arrival' ? 0.27 : 0.78;
let origin = position,
  target = 0.78,
  direction = 1;
let elapsed = 0,
  time = 0,
  untilWalk = 18,
  nextGuest = 8,
  visitor = 0;
let gesture = '',
  age = 0,
  gaze = 0.65,
  pitch = 0;
let pointer,
  left,
  span,
  box,
  visible = true,
  timer,
  last;
let greeting;
function rememberArrival() {
  if (mode !== 'arrival') return;
  try {
    localStorage.setItem('developer-arrived', '1');
  } catch {}
}

function measure() {
  box = rail.getBoundingClientRect();

  left = name.offsetWidth + 21;
  span = rail.clientWidth - controls.offsetWidth - 23 - left;
  avatar.hidden = span < 0;
}
function start(action) {
  rememberArrival();
  if (mode === 'computer' && needsPlug()) carry(0);
  if (mode === 'computer') stage.classList.remove('typing');
  mode = action;
  elapsed = 0;
  if (action === 'idle' && nextGuest < time) nextGuest = time + 6;
  if (action === 'idle') untilWalk = time + 17 + Math.random() * 11;
}
function react(action) {
  if (reduced.matches) return;
  gesture = action;
  age = 0;
}
function gesturePose(p) {
  const strength = pulse(age, 0, gesture === 'stretch' ? 2.6 : 1.65, 0.32);
  if (!strength) return;
  const wave = sin(15 * age);
  let hand;
  switch (gesture) {
    case 'inspect':
      hand = [6, -3];
      p.lean += 0.24 * strength;
      break;
    case 'wave':
      hand = [9 + 1.65 * wave, -19 + wave];
      p.turn *= 1 - strength;
      p.front = mix(p.front, 1, strength);
      p.hands[0] = pair(p.hands[0], hand, strength);
      return;
    case 'ask':
      p.turn = mix(p.turn, 1, strength);
      p.pitch = mix(p.pitch, -12, strength);
      p.hands[0] = pair(p.hands[0], [12, -14], strength);
      return;
    case 'resume':
      p.turn = mix(p.turn, 0.8, strength);
      p.pitch = mix(p.pitch, 14, strength);
      hand = [6, -9];
      p.paper = strength > 0.55;
      break;
    case 'shield':
      hand = [3.6, -20];
      p.blink = age < 0.68;
      break;
    case 'stretch':
      hand = [-6, -21];
      p.hands[0] = pair(p.hands[0], [5, -22], strength);
      p.lean -= 0.19 * strength;
      break;
    case 'dust':
      hand = [4 + wave * 2, -4];
      break;
    default:
      return;
  }
  p.hands[1] = pair(p.hands[1], hand, strength);
}

// Each visitor uses the available gap beside the character, never the controls.
const visitors = [
  '<path d="M0 0Q-6-6-3-1Q-2 1 0 0Q5 1 3-3Q2-4 0 0Z"/>',
  '<path d="M-5-2L5 0L-3 1.4L-1-.3Z M-1-.3L5 0"/>',
  '<path d="M-3 0Q-2-4 2-1L3 0ZM-2 0l-1 1M1 0l1 1"/>',
  '<circle r="1.1" fill="currentColor"/><circle r="3" opacity=".32"/>',
];
function visitorAt(x, p) {
  const t = time - nextGuest;
  if (t < 0 || span < 25 || busy()) {
    if (guest.firstChild || t >= 0) nextGuest = time + 6;
    guest.replaceChildren();
    return;
  }
  const side = x > left + span / 2 ? -1 : 1;
  // Plant hands and swing through a front-facing pose before reaching.
  if (t < 2) {
    const pivot = pulse(t, 0.18, 1.94, 0.86);
    if (t >= 1.04) direction = side;
    p.pivot = pivot;
    p.front = mix(p.front, 1, pivot);
    p.feet = p.feet.map((foot, i) => pair(foot, [(i ? -1 : 1) * 3.6, 12, 45], pivot));
    p.hands = [
      [5, -1],
      [-5, -1],
    ];
  } else direction = side;
  if (t > 10) {
    visitor = (visitor + 1) % 4;
    if (visitor === 3 && !document.body.classList.contains('dark-mode')) visitor = 0;
    nextGuest = time + 45 + Math.random() * 75;
    guest.replaceChildren();
    try {
      localStorage.setItem('next-visitor', String(visitor));
    } catch {}
    return;
  }
  if (!guest.firstChild) {
    guest.innerHTML = visitors[visitor];
    if (visitor === 1) sound('paper');
  }

  const reach = Math.min(80, span * 0.65);
  const travel = 1 - pulse(t, 0, 10, 3.3);
  let dx = side * reach * travel,
    dy = -24 - travel * (6 + 4 * sin(t * 5)),
    angle = 0,
    scale = 1,
    flip = 1;
  const hand = side === direction ? 0 : 1;
  if (visitor === 0) {
    scale = 0.17 + 0.83 * Math.abs(sin(t * 9));
    p.blink = t > 3.6 && t < 3.85;
  } else if (visitor === 2) {
    dx += side * 10;
    p.feet.forEach((f) => {
      f[1] -= pulse(t, 2, 8, 0.9) * 9;
      f[0] += 4 * pulse(t, 2, 8, 0.9);
    });
    dy = -1 + 0.28 * sin(t * 23);
    flip = t < 5 ? -side : side;
  } else if (visitor === 3) {
    dx += 7 * sin(t * 2);
    dy += 6 * cos(t * 3);
    scale = 0.8 + 0.2 * sin(t * 6);
  } else {
    const held = pulse(t, 2.55, 7.26, 0.64);
    const toss = pulse(t, 5.9, 7.12, 0.52);
    dy = -12 - 3 * toss - 17 * travel;
    dx = side * (8 + reach * travel + 2 * toss);
    flip = side * (2 * ease((t - 5) / 0.75) - 1);
    angle = (t < 5 ? -side : side) * travel * (t < 5 ? 22 : -20);
    p.hands[hand] = pair(p.hands[hand], [8 + 2 * toss, dy + 1], held);
    p.hands[1] = pair(p.hands[1], [5, -10], held * (1 - toss));
  }
  guest.setAttribute('transform', `translate(${dx} ${dy}) rotate(${angle}) scale(${flip} ${scale})`);
  guest.setAttribute('opacity', pulse(t, 0, 10, 0.5));
  return [dx, dy + 18];
}
function look(p, x, visitorTarget) {
  let aim = visitorTarget;
  if (pointer && time - pointer[2] < 3.8) {
    const dx = pointer[0] - box.left - x,
      dy = pointer[1] - box.top + 18;
    aim = [dx, dy];
  }
  let turn = 0.62 + 0.37 * sin(time * 0.92),
    tilt = 4 * sin(time * 1.31);
  if (aim) {
    turn = Math.tanh((aim[0] * direction) / 90);
    if (Math.hypot(...aim) < 15) aim = [0, 0];
    p.eyeX = 0.43 * Math.tanh((aim[0] * direction) / 30);
    p.eyeY = 0.46 * Math.tanh(aim[1] / 35);
    tilt = Math.atan2(aim[1], Math.abs(aim[0]) * 0.55 + 16) * 30 * Math.sign(turn || 1);
  }
  gaze = mix(gaze, turn, 1 - Math.exp(-frameDelta * 10));
  pitch = mix(pitch, tilt, 1 - Math.exp(-frameDelta * 9));
  torso = mix(torso, gaze * 0.12, 1 - Math.exp(-frameDelta * 4));
  p.lean += torso;
  if (visitorTarget && (!pointer || time - pointer[2] > 3.8))
    gaze = mix(gaze, Math.sign(visitorTarget[0] * direction) * 0.9, 0.45);
  p.turn = gaze * (1 - ease((p.front - 0.6) / 0.4));
  p.pitch = pitch;
}

// Traverse under the rail, then use the computer cable as a climbing rope.
// Reverse the same route on the way up. The illustration is a separate
// button, so the travelling character must never take its pointer events.
function trip(t, x) {
  const hold = {
    hip: 20,
    lean: 0,
    front: 0.7,
    turn: 0.7,
    pitch: -17,
    hands: [
      [4, 0.6],
      [-4, 0.6],
    ],
    feet: [
      [7, 34, 35],
      [-2, 35, 48],
    ],
  };
  const sideways = ease((t - 0.85) / 1.65);
  const down = ease((t - 2.5) / 1.7);
  // Sample after the computer's spring transform, including its pinned state.
  const key = stage.querySelector('#key-anchor').getBoundingClientRect();
  const keyX = key.left + key.width / 2 - box.left;
  const floor = key.top + key.height / 2 - box.top + 18;
  const y = down * (floor - 37);
  const dx = mix(x, keyX - 11, sideways);
  const pump = sin(t * 13) * pulse(t, 0.8, 4.22, 0.4);
  const grip = 1 - ease((t - 2.25) / 0.45);
  hold.hands = [
    [(4 + 3 * pump) * grip, down * 5 + Math.max(0, pump) * 3],
    [(-4 + 3 * pump) * grip, down * 5 - Math.min(0, pump) * 3],
  ];
  hold.feet[0] = [10 - 5 * down, 25 + 8 * down - 3 * pump, 28];
  hold.feet[1] = [5 - 8 * down, 27 + 7 * down + 3 * pump, 47];
  const pull = blend(seated(time), hold, ease(t / 0.85));
  const typing = {
    hip: 17.1,
    lean: 0.54,
    pitch: 27,
    turn: 1,
    front: 0.12,
    feet: [
      [3, 35.5, 0],
      [-3, 35.5, 0],
    ],
    hands: [
      [11, 18 + sin(time * 19)],
      [7, 17 - sin(time * 19)],
    ],
  };
  const contact = ease((t - 4.15) / 0.58);
  if (down > 0 && contact < 1)
    cord.setAttribute('d', `M0 ${-y * (1 - contact)}Q${pump} -2 0 ${15 * (1 - contact)}`);
  return { pose: blend(pull, typing, contact), x: dx, y };
}

// Pause travel in place. At the desk, finish withdrawing the hands before
// choosing a new task, since the visitor may have fixed the problem already.
const quietSeconds = 5;
let quietUntil = quietSeconds,
  invited = false,
  work = '',
  workTime = 0,
  travel = 0,
  returning = false,
  lastStroke = -1;
let held = false,
  fallback;
let lastDesk,
  pausedAt,
  recovery = 0;
const busy = () => held || time < quietUntil;
function defer() {
  quietUntil = time + quietSeconds;
  stage.classList.remove('typing');
  clearTimeout(fallback);
  if (reduced.matches || avatar.hidden)
    fallback = setTimeout(() => {
      if (held) return;
      if (needsPlug()) connect();
      restoreMouse(1);
    }, quietSeconds * 1000);
}
stage.addEventListener('activity', defer);
stage.addEventListener('pointerdown', () => {
  held = true;
});
for (const event of ['pointerup', 'pointercancel', 'blur'])
  window.addEventListener(event, () => {
    if (held) {
      held = false;
      defer();
    }
  });
stage.addEventListener('visit', () => {
  invited = !reduced.matches;
});
function beginTask() {
  work = needsPlug() ? 'plug' : displaced() ? 'mouse' : invited && powered() ? 'type' : '';
  workTime = 0;
  if (!work || work === 'type') invited = false;
  returning = !work;
}
function computerTrip(x) {
  const waiting = busy() || !!document.querySelector('dialog[open]');
  // Hold the current position instead of jumping back across the desk when
  // the visitor grabs a moving peripheral. Rejoin the desk route after rest.
  if (waiting && work && lastDesk) {
    pausedAt = lastDesk;
    if (work === 'plug' && needsPlug()) carry(0);
    work = '';
    stage.classList.remove('typing');
  }
  if (pausedAt) {
    recovery = waiting ? 0 : Math.min(1, recovery + frameDelta / 0.85);
    const rest = trip(4.8, x);
    const u = ease(recovery);
    const anchor = pausedAt;
    const pose = rest.pose;
    pose.lean = 0.1;
    pose.turn = 0.6;
    pose.pitch = 5;
    pose.hands = [
      [3, 18],
      [-2, 18],
    ];
    if (recovery === 1) {
      pausedAt = null;
      travel = 4.79;
      recovery = 0;
    }
    return { pose, x: mix(anchor.x, rest.x, u), y: mix(anchor.y, rest.y, u), facing: anchor.facing };
  }
  if (!waiting && !work) {
    if (returning && (needsPlug() || displaced() || invited)) returning = false;
    travel = Math.min(4.8, travel + frameDelta * (returning ? -1 : 1));
    if (travel <= 0 && returning) {
      start('idle');
      return { pose: seated(time), x, y: 0 };
    }
    if (travel >= 4.8) beginTask();
  }
  const result = trip(travel, x);
  const p = result.pose;
  if (waiting || !work) {
    stage.classList.remove('typing');
    if (travel > 4.6) {
      p.hands = [
        [4, 18],
        [-2, 18],
      ];
      p.lean = 0.1;
      p.pitch = 5;
      p.turn = 0.55;
    }
    if (waiting && work) {
      if (work === 'plug' && needsPlug()) carry(0);
      work = '';
      if (travel >= 4.8) travel = 4.79;
    }
    return result;
  }
  workTime += frameDelta;
  const t = workTime;
  const typing = work === 'type';
  stage.classList.toggle('typing', typing);
  if (typing) {
    const stroke = Math.floor(t * 6);
    // The pressed key and wrist share one beat, even after a pause.
    const lift = Math.cos(t * 6 * PI);
    p.hands[0][1] = 18 - lift;
    p.hands[1][1] = 18 + lift;
    if (stroke !== lastStroke) {
      typeKey(stroke % 2);
      lastStroke = stroke;
    }
  } else if (work === 'plug') {
    // Approach, grasp, lift, hold above the holes, then press and release.
    const reach = pulse(t, 0, 5, 0.82);
    const rise = ease((t - 1) / 1.24);
    const seat = ease((t - 3.14) / 0.52);
    if (needsPlug()) {
      carry(0.61 * rise + 0.21 * ease((t - 2.24) / 0.65) + 0.18 * seat);
      if (t >= 3.66) {
        sound('plug');
        connect();
      }
    }
    // Use the rendered center of the rotating plug for both hands. Keep
    // the shoes grounded while knees, shoulders and wrists do the lifting.
    const rect = stage.querySelector('#plug rect').getBoundingClientRect();
    const gx = rect.left + rect.width / 2 - box.left;
    const gy = rect.top + rect.height / 2 - box.top;
    const desk = stage.querySelector('svg').getBoundingClientRect();
    const floor = desk.top - box.top + (desk.width * 56) / 166 + 35;
    const gripY = gy - floor + 37;
    const crouch = 1 - rise;
    result.x = mix(result.x, gx - 10, reach);
    result.y = mix(result.y, floor - 37, reach);
    p.hip = mix(p.hip, 16.9 + 10 * crouch + 2 * seat, reach);
    p.lean = mix(p.lean, 0.19 + 0.57 * crouch + 0.22 * seat, reach);
    p.pitch = mix(p.pitch, -24 + 56 * crouch + 29 * seat, reach);
    p.hands[0] = pair(p.hands[0], [11, gripY - 1], reach);
    p.hands[1] = pair(p.hands[1], [8, gripY + 1], reach);
  } else {
    // Walk around the front of the keyboard, then push the mouse home.
    const approach = pulse(t, 0, 6, 2.25);
    if (t >= 2.3 && t < 3.74) restoreMouse(t > 3.6 ? 1 : 1 - Math.exp(-3 * frameDelta));
    const rect = stage.querySelector('#mouse').getBoundingClientRect();
    const goal = rect.left - box.left - 7;
    const floor = rect.top + rect.height / 2 - box.top + 18;
    const arc = Math.sin(PI * approach);
    const stride = Math.abs(goal - result.x);
    const moving = walk((approach * stride) / 23, 11.5, Math.min(1, arc * 4));
    const push = pulse(t, 1.85, 4.15, 0.4);
    result.pose = blend(p, blend(moving, p, push), Math.min(1, approach * 5));
    const offset = (37 - 2 * push) * Math.min(1, approach * 5) * (1 - push);
    for (const joint of [...result.pose.feet, ...result.pose.hands]) joint[1] += offset;
    result.pose.hip += offset;
    result.x = mix(result.x, goal, approach);
    result.y = mix(result.y, floor - 37, approach) + arc * 14;
    result.facing = t > 4.15 && t < 5.85 ? -1 : 1;
  }
  lastDesk = { x: result.x, y: result.y + result.pose.hip - 17.1, facing: result.facing };
  if (t >= (typing ? 2.7 : work === 'plug' ? 5 : 6)) {
    stage.classList.remove('typing');
    beginTask();
  }
  return result;
}
function render() {
  if (
    !busy() &&
    mode === 'idle' &&
    !reduced.matches &&
    (needsPlug() || displaced() || invited) &&
    age > 1.7 &&
    !document.querySelector('dialog[open]')
  ) {
    clearTimeout(greeting);
    note.textContent = '';
    measure();
    direction = 1;
    work = '';
    travel = 0;
    returning = false;
    pausedAt = lastDesk = null;
    recovery = 0;
    start('computer');
  }
  let facing;
  let x = left + position * span,
    y = 0;
  let pose = seated(Math.floor(time * 18) / 18);
  cord.setAttribute('d', '');
  if (mode !== 'idle' || reduced.matches) guest.replaceChildren();
  if (mode === 'arrival' || mode === 'walk') {
    const intro = mode === 'arrival';
    const t = elapsed - (intro ? 3.5 : 0.85);
    const distance = Math.abs(target - origin) * span;
    const cycles = Math.max(1, Math.ceil(distance / 26));
    const duration = distance >= 12 ? cycles * 0.94 : 0;
    if (t < 0) pose = intro ? entrance(elapsed) : rise(elapsed / 0.85, time);
    else if (t < duration && distance >= 12) {
      const u = t / duration;
      position = mix(origin, target, u);
      x = left + position * span;
      pose = walk(u * cycles, distance / (cycles * 2), pulse(t, 0, duration, 0.22));
    } else if (t < duration + 0.88 && distance >= 12) {
      pose = rise(1 - (t - duration) / 0.88, time);
    } else {
      position = target;
      start('idle');
      sound('land');
      if (intro) {
        nextGuest = time + 5;
        react('dust');
      }
    }
  } else if (mode === 'computer') {
    ({ pose, x, y, facing } = computerTrip(x));
  } else if (!reduced.matches) {
    const targetPoint = visitorAt(x, pose);
    look(pose, x, targetPoint);
    if (!guest.firstChild && age > 7 && time % 16 < 0.1) react('stretch');
    if (
      !busy() &&
      time > untilWalk &&
      span > 45 &&
      age > 3 &&
      !guest.childElementCount &&
      !avatar.matches(':hover,:focus-visible') &&
      !document.querySelector('dialog[open]')
    ) {
      origin = position;
      target = origin > 0.5 ? 0.22 : 0.78;
      direction = target > origin ? 1 : -1;
      start('walk');
    }
  }
  if (mode === 'idle' && !reduced.matches && (hour >= 23 || hour < 6)) {
    pose.pitch += 8;
    pose.blink = time % 9 > 7.7;
  }
  pose.blink ||= !reduced.matches && (time % 4.71 > 4.57 || time % 11.3 > 11.19);
  if (!reduced.matches && mode !== 'computer') gesturePose(pose);
  // Keep the hit target around the moving body while hanging below the line.
  if (mode === 'computer') {
    if (busy() && pointer) {
      const dx = pointer[0] - box.left - x,
        dy = pointer[1] - box.top - y - pose.hip + 16;
      pose.turn = Math.tanh((dx * (facing || direction)) / 38);
      pose.pitch = Math.atan2(dy, Math.abs(dx) + 12) * 22 * Math.sign(pose.turn || 1);
      pose.breath = 0.18 * sin(time * 2.5);
    }
    const offset = pose.hip + 2;
    pose.hip -= offset;
    for (const joint of [...pose.hands, ...pose.feet]) joint[1] -= offset;
    y += offset;
    cord.setAttribute('transform', `translate(0 ${-offset})`);
  }
  if (mode === 'walk' && pointer && time - pointer[2] < 3.8) {
    const dx = pointer[0] - box.left - x,
      dy = pointer[1] - box.top + 34;
    pose.turn = mix(1, Math.tanh((dx * direction) / 80), pulse(elapsed, 1, 3, 0.4));
    pose.pitch += Math.atan2(dy, Math.abs(dx) + 10) * 13 * Math.sign(pose.turn || 1);
  }
  pose.direction = facing || direction;
  draw(pose);
  avatar.style.left = x - 18 + 'px';
  avatar.style.transform = `translateY(${y}px)`;
  avatar.classList.toggle('travelling', mode === 'computer');
  note.style.left = x + 'px';
  note.style.transform = `translate(-50%,${y}px)`;
}

// No running clock when the drawing is offscreen, hidden or motion is reduced.
let frameDelta = 0,
  torso = 0,
  previousPaint = -1;
function tick() {
  const now = performance.now();
  const dt = Math.min(0.12, (now - last) / 1000);
  last = now;
  time += dt;
  elapsed += dt;
  age += dt;
  const fps = mode === 'idle' ? 18 : 24;
  const frame = Math.floor(time * fps);
  const tracking = mode === 'idle' && pointer && time - pointer[2] < 4.4;
  if (frame !== previousPaint || tracking || mode === 'computer' || guest.childElementCount) {
    previousPaint = frame;
    frameDelta += dt;
    render();
    frameDelta = 0;
  } else frameDelta += dt;
  timer = requestAnimationFrame(tick);
}
function refresh() {
  cancelAnimationFrame(timer);
  previousPaint = -1;
  measure();
  if (reduced.matches) {
    if (mode !== 'idle') start('idle');
    stage.classList.remove('typing');
    gesture = '';
  }
  if (avatar.hidden || reduced.matches) defer();
  if (avatar.hidden || document.hidden || !visible) {
    stage.classList.remove('typing');
    return;
  }
  last = performance.now();
  if (reduced.matches) render();
  else tick();
}
new IntersectionObserver(
  ([entry]) => {
    visible = entry.isIntersecting;
    refresh();
  },
  { rootMargin: '280px 0px 0px' },
).observe(rail);
const observer = new ResizeObserver(refresh);
for (const element of [rail, controls, name, stage, stage.parentElement]) observer.observe(element);
document.addEventListener('visibilitychange', refresh);
reduced.addEventListener('change', refresh);
window.addEventListener(
  'scroll',
  () => {
    box = rail.getBoundingClientRect();
  },
  { passive: true },
);
document.addEventListener('pointermove', (event) => {
  pointer = event.pointerType === 'mouse' ? [event.clientX, event.clientY, time] : null;
});
document.documentElement.addEventListener('pointerleave', () => {
  pointer = null;
});

for (const [selector, action] of [
  ['#portfolio-chat-launcher', 'ask'],
  ['#resume-trigger', 'resume'],
]) {
  const control = document.querySelector(selector);
  for (const event of ['pointerenter', 'focus'])
    control.addEventListener(event, () => {
      if (!reduced.matches && mode !== 'computer') {
        if (mode !== 'idle') start('idle');
        direction = 1;
      }
      react(action);
    });
}
new MutationObserver(() => {
  if (mode === 'idle') react('shield');
}).observe(document.querySelector('meta[name="color-scheme"]'), {
  attributes: true,
  attributeFilter: ['content'],
});
avatar.addEventListener('click', () => {
  if (mode !== 'idle') {
    stage.classList.remove('typing');
    start('idle');
  }
  react('wave');
  note.textContent = 'Hi there!';
  clearTimeout(greeting);
  greeting = setTimeout(() => {
    note.textContent = '';
  }, 1650);
  refresh();
});

// Only visit dates and public project links are remembered.
const today = new Date();
let hour = today.getHours();
setInterval(() => {
  hour = new Date().getHours();
}, 60000);
try {
  const day = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const previous = Number(localStorage.getItem('developer-day'));
  const latest = document.querySelector('#projects .ed-item-main').getAttribute('href');
  const old = localStorage.getItem('developer-project');
  if (remembered && previous && previous !== day)
    react(day - previous > 2 * 86400000 ? 'wave' : hour < 12 ? 'stretch' : 'dust');
  if (old && old !== latest) {
    const project = document.querySelector('#projects .ed-item-main').getBoundingClientRect();
    pointer = [project.x, project.y, 0];
    react('inspect');
  }
  visitor = Number(localStorage.getItem('next-visitor')) % 4 || 0;
  if (visitor === 3 && !document.body.classList.contains('dark-mode')) visitor = 0;
  localStorage.setItem('developer-day', day);
  localStorage.setItem('developer-project', latest);
} catch {}
refresh();
