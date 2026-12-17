// Coordinates are CSS pixels, relative to the floor under the pelvis.
// Positive X is forward. Mirroring happens after solving the joints.
export const mix = (a, b, t) => a + (b - a) * t;
const clamp = (t) => Math.max(0, Math.min(1, t));
export function ease(t) {
  t = clamp(t);
  return t * t * (3 - 2 * t);
}
const { sin, cos, hypot, sqrt } = Math;
const add = ([x, y], [a, b]) => [x + a, y + b];
const between = (a, b, t) => a.map((x, i) => mix(x, b[i], t));
const normal = ([x, y], [u, v], r) => {
  const k = r / (hypot(u - x, v - y) || 1);
  return [(y - v) * k, (u - x) * k];
};

// Intersect two circles. Clamp unreachable targets and keep the bend
// direction stable through full extension, even during a grip change.
function solve(root, goal, a, b, side) {
  const dx = goal[0] - root[0],
    dy = goal[1] - root[1];
  const length = hypot(dx, dy);
  const d = Math.min(a + b - 0.01, Math.max(Math.abs(a - b) + 0.01, length));
  const x = length ? dx / length : 0,
    y = length ? dy / length : 1;
  const along = (a * a - b * b + d * d) / (2 * d);
  const across = side * sqrt(Math.max(0, a * a - along * along));
  return [root, add(root, [along * x - across * y, along * y + across * x]), add(root, [d * x, d * y])];
}

// Round the joint on both sides of a tapered outline. Small differences
// in ink width are tied to pose so held frames don't flicker.
function contour([a, b, c], start, middle, end) {
  const edge = (sign) => {
    const offset = (p, q, r) => normal(p, q, r * sign);
    const first = add(a, offset(a, b, start));
    const knee = add(b, offset(a, c, middle));
    const last = add(c, offset(b, c, end));
    return [first, between(first, knee, 0.76), knee, between(knee, last, 0.24), last];
  };
  const [p, q, r, s, t] = edge(1),
    [u, v, w, x, y] = edge(-1);
  const cap = between(c, b, (-end * 1.9) / hypot(c[0] - b[0], c[1] - b[1]));
  return `M${p}L${q}Q${r} ${s}L${t}Q${cap} ${y}L${x}Q${w} ${v}L${u}Z`;
}

export function createRig(button) {
  const limb = (kind) =>
    kind === 'leg'
      ? '<g><path/><path fill="none" stroke-width=".55"/><path d="M-1-.8Q.4-1 1-.36L2.9.05Q3.8.3 3.6 1.1L-1.2 1.14Z"/></g>'
      : '<g><path/><ellipse rx=".85" ry="1.09"/><path/></g>';
  button.innerHTML = `<svg viewBox="0 0 36 48" aria-hidden="true" stroke="currentColor" fill="var(--paper)"
      stroke-width=".78" stroke-linejoin="round" stroke-linecap="round">
    <defs><clipPath id="developer-edge"><rect x="-22" y="-60" width="44" height="60.5"/></clipPath></defs>
    <g transform="translate(18 36)">
      <path id="cord" fill="none" stroke-width=".7"/>
      <g id="guest"></g>
      <g id="developer">
        ${limb('arm')}${limb('leg')}${limb('leg')}
        <g>
          <path d="M-1-10L-.93-14H1L1.1-10Z"/>
          <path/>
          <path fill="currentColor" stroke="none" d="M.9-8.6L2.55-8.7V-7Q1.8-6.2.9-7Z"/>
        </g>
        <g>
          <path/>
          <path fill="currentColor" stroke-width=".45"/>
          <path d="M.65-3.5Q1.65-5.65-.55-5.8" fill="none" stroke-width=".67"/>
          <path fill="none" stroke-width="1.02"/>
          <path fill="none" stroke-width=".52"/>
        </g>
        ${limb('arm')}
        <g stroke-width=".68"><path d="M0 0V-8H4L6-6V0Z"/><path d="M4-8V-6H6M1.4-4.4H4M1.4-2.5H4.6" stroke-width=".46"/></g>
      </g>
    </g>
  </svg>`;
  const body = button.querySelector('#developer');
  const [farArm, farLeg, nearLeg, shirt, head, nearArm, paper] = body.children;
  const [face, hair, , eyes, smile] = head.children;
  const attr = (node, name, value) => {
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  };
  const path = (node, d) => attr(node, 'd', d);
  const move = (node, p, angle = 0, scale = 1) =>
    attr(node, 'transform', `translate(${p}) rotate(${angle}) scale(${scale} 1)`);
  function leg(node, root, [x, y, pitch], pivot) {
    const joints = solve(root, [x, y], 9.55, 9.45, -1);
    if (pivot) {
      joints[1] = between(joints[1], [x, root[1] + 5], pivot);
    }
    const [, knee, foot] = joints;
    path(node.children[0], contour(joints, 1.44, 1.14 + 0.04 * sin(x), 0.91));
    const cuff = between(knee, foot, 0.78);
    path(node.children[1], `M${add(cuff, normal(knee, foot, 1))}L${add(cuff, normal(knee, foot, -1))}`);
    move(node.children[2], foot, pitch);
  }
  function arm(node, root, goal, bend) {
    const joints = solve(root, goal, 6, 5.85, bend);
    const [, elbow, hand] = joints;
    path(node.children[0], contour(joints, 1, 0.75, 0.59));
    const palm = node.children[1];
    attr(palm, 'cx', String(hand[0]));
    attr(palm, 'cy', String(hand[1]));
    const wrist = (Math.atan2(elbow[0] - hand[0], hand[1] - elbow[1]) * 180) / Math.PI;
    attr(palm, 'transform', `rotate(${wrist} ${hand.join(' ')})`);
    const rim = between(root, elbow, 0.77);
    const corner = (p, width) => add(p, normal(root, elbow, width));
    path(
      node.children[2],
      `M${corner(root, 1.1)}Q${between(root, elbow, -0.35)} ${corner(root, -1.1)}L${corner(rim, -1.48)}L${corner(rim, 1.48)}Z`,
    );
    return hand;
  }
  return (pose) => {
    const { hip, lean, feet, hands, front, turn, pitch, blink, twist = 0, breath = 0 } = pose;
    attr(body, 'transform', `scale(${pose.direction} 1)`);
    if (pose.clip) attr(body, 'clip-path', 'url(#developer-edge)');
    else body.removeAttribute('clip-path');
    const spine = (length) => add([0, hip], [length * sin(lean), -length * cos(lean) - breath]);
    const shoulder = spine(10);
    leg(farLeg, [-twist + front * 1.35, hip], feet[0], pose.pivot);
    leg(nearLeg, [twist - front * 1.35, hip], feet[1], pose.pivot);
    // The hem stays near the pelvis as the shoulders lean into a task.
    const slouch = Math.max(0, lean) * 1.8 + breath * 0.5;
    path(
      shirt.children[1],
      `M-3.3-.15Q${-2.9 - slouch}-4.2-2.98-8.2Q-3-11.8-.75-11.45Q.2-10.7 1-11.36Q3.1-11.1 3-7.7L3.43-.52Q1.6 ${0.25 + twist * 0.4} -3.3-.15Z`,
    );
    move(shirt, [0, hip - breath], (lean * 180) / Math.PI, 0.94 + front * 0.23);
    arm(farArm, add(shoulder, [twist + front * 3, 0]), hands[0], 1);
    const hand = arm(nearArm, add(shoulder, [-twist - front * 3 - 0.64, 0]), hands[1], 1);
    attr(paper, 'display', pose.paper ? 'inline' : 'none');
    if (pose.paper) move(paper, hand, -12);
    // Turn from profile to front to looking back over the shoulder.
    const side = Math.abs(turn);
    move(head, add(spine(15.8), [0.5 * turn, 0]), pitch, turn < 0 ? -1 : 1);
    head.setAttribute('transform', head.getAttribute('transform') + ' scale(.92)');
    const nose = 3.45 + side * 0.86;
    path(
      face,
      `M-3.52-.6C-3.65-5.2 3.6-5 3.45-.5L${nose} .52L3.38 .92Q3.14 3.67 .15 3.51Q-3.34 3.6-3.52-.6Z`,
    );
    const fringe = -3.18 + side * 2.82;
    path(
      hair,
      `M-3.45 1.6Q-4.55.7-4.1-.55L-4.8-.2Q-4.5-2-3.36-2.7L-4.1-3.4Q-3-3-2.32-3.62Q.9-5.08 2.78-3.26L3.98-3.17L3.46-2.52Q4.3-1.38 3.5-.91L2.24-2.28Q1.6-1.17 .43-1L.8-1.8L${fringe}-.52L${fringe} 1Q${fringe - 1.2}-.3 ${fringe - 1} 1.48Z`,
    );
    const eye = (x) =>
      blink
        ? `M${x - 0.36} .37h.72`
        : `M${x + (pose.eyeX || 0) * Math.sign(turn || 1)} ${0.16 + (pose.eyeY || 0)}v.41`;
    attr(eyes, 'stroke-width', blink ? '.48' : '1.02');
    path(eyes, eye(1.47 + side * 0.88) + (side < 0.75 ? eye(-1.47 + side * 2.72) : ''));
    path(smile, `M${side * 2.25 - 0.65} 1.9q.65 .65 1.32-.03`);
  };
}
