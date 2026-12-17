// Load the viewer only when requested. The preview and download share one source.
const dialog = document.querySelector('#resume-dialog');
const sheet = document.querySelector('#resume-sheet');
const canvas = sheet.querySelector('canvas');
const original = document.createElement('canvas');
const status = sheet.querySelector('[role=status]');
const download = document.querySelector('#resume-copy-tab');
const viewport = sheet.parentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let rendering;
let packet;

async function renderResume() {
  const pdf = await import('./vendor/pdfjs/pdf.min.mjs');
  pdf.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const task = pdf.getDocument({ url: download.href, isEvalSupported: false });
  try {
    const file = await task.promise;
    const page = await file.getPage(1);
    const viewport = page.getViewport({ scale: Math.min(6, Math.max(4, devicePixelRatio * 3)) });
    original.width = viewport.width;
    original.height = viewport.height;
    await page.render({ canvas: original, viewport }).promise;
    // Match the page's links at both fit and zoom sizes.
    for (const { url, rect } of await page.getAnnotations()) {
      if (!url || !/^(https:|mailto:|tel:)/i.test(url)) continue;
      const [x1, y1] = viewport.convertToViewportPoint(rect[0], rect[1]);
      const [x2, y2] = viewport.convertToViewportPoint(rect[2], rect[3]);
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', url);
      link.style.left = (Math.min(x1, x2) / viewport.width) * 100 + '%';
      link.style.top = (Math.min(y1, y2) / viewport.height) * 100 + '%';
      link.style.width = (Math.abs(x2 - x1) / viewport.width) * 100 + '%';
      link.style.height = (Math.abs(y2 - y1) / viewport.height) * 100 + '%';
      sheet.append(link);
    }
    canvas.hidden = false;
    status.hidden = true;
    // Downsample fine type to the actual display resolution, including after zoom.
    const resize = new ResizeObserver(() => {
      if (!sheet.clientWidth) return;
      canvas.width = Math.min(original.width, Math.round(sheet.clientWidth * devicePixelRatio));
      canvas.height = Math.round((canvas.width * original.height) / original.width);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(original, 0, 0, canvas.width, canvas.height);
    });
    resize.observe(sheet);
  } finally {
    await task.destroy();
  }
}

document.querySelector('#resume-trigger').addEventListener('click', () => {
  dialog.showModal();
  if (rendering) return;
  status.textContent = 'Loading résumé…';
  rendering = renderResume().catch((error) => {
    console.warn('Résumé preview failed', error);
    rendering = null;
    status.textContent = 'Preview unavailable. Use Keep a copy to read the résumé.';
  });
});

// Keep the same part of the page beneath the pointer as the zoom changes.
let scale = 1;
function zoomTo(value, point) {
  const rect = viewport.getBoundingClientRect();
  const x = point ? point.clientX - rect.left : rect.width / 2;
  const y = point ? point.clientY - rect.top : rect.height / 2;
  const next = Math.min(4, Math.max(1, value));
  const ratio = next / scale;
  const before = sheet.getBoundingClientRect();
  const anchorX = (x + rect.left - before.left) * ratio;
  const anchorY = (y + rect.top - before.top) * ratio;
  scale = next;
  zoomReset.textContent = Math.round(100 * scale) + '%';
  zoomIn.disabled = scale === 4;
  zoomOut.disabled = scale === 1;
  sheet.style.setProperty('--zoom', scale);
  viewport.classList.toggle('zoomed', scale > 1);
  const after = sheet.getBoundingClientRect();
  viewport.scrollBy(after.left + anchorX - rect.left - x, after.top + anchorY - rect.top - y);
}

const zoomOut = dialog.querySelector('[data-zoom=out]');
const zoomIn = dialog.querySelector('[data-zoom=in]');
const zoomReset = dialog.querySelector('[data-zoom=reset]');
zoomOut.disabled = true;
zoomOut.onclick = () => zoomTo(scale / 1.25);
zoomIn.onclick = () => zoomTo(scale * 1.25);
zoomReset.onclick = () => zoomTo(1);

async function closeResume() {
  if (!dialog.open || dialog.classList.contains('closing')) return;
  if (!reduced.matches) {
    dialog.classList.add('closing');
    // Wait for the fade, including when a quick dismissal reverses the entrance.
    await Promise.allSettled(dialog.getAnimations().map(animation => animation.finished));
  }
  dialog.close();
  dialog.classList.remove('closing');
}

dialog.addEventListener('cancel', event => {
  event.preventDefault();
  closeResume();
});

dialog.querySelector('#resume-close').onclick = () => closeResume();
const contacts = new Map();
let backgroundClick;

function geometry() {
  const [a, b = a] = contacts.values();
  return {
    clientX: (a.clientX + b.clientX) / 2,
    clientY: (a.clientY + b.clientY) / 2,
    distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
  };
}
viewport.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.target.closest('a')) return;
  backgroundClick = e.target === viewport && contacts.size === 0 ? e : null;
  contacts.set(e.pointerId, e);
  viewport.setPointerCapture(e.pointerId);
});
viewport.addEventListener('pointermove', (e) => {
  if (!contacts.has(e.pointerId)) return;
  const before = geometry();
  contacts.set(e.pointerId, e);
  const after = geometry();
  if (before.distance && after.distance) zoomTo((scale * after.distance) / before.distance, before);
  if (scale > 1) {
    viewport.classList.add('dragging');
    viewport.scrollBy(before.clientX - after.clientX, before.clientY - after.clientY);
  }
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  viewport.addEventListener(event, (e) => {
    if (
      event === 'pointerup' &&
      backgroundClick &&
      Math.hypot(e.clientX - backgroundClick.clientX, e.clientY - backgroundClick.clientY) < 4
    )
      closeResume();
    backgroundClick = null;
    contacts.delete(e.pointerId);
    if (!contacts.size) viewport.classList.remove('dragging');
  });
}
viewport.addEventListener('dblclick', (event) => {
  if (!event.target.closest('a')) zoomTo(scale > 1 ? 1 : 2, event);
});
viewport.addEventListener(
  'wheel',
  (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    zoomTo(scale * Math.exp(-event.deltaY * 0.005), event);
  },
  { passive: false },
);
dialog.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === '+' || event.key === '=') zoomTo(scale * 1.25);
  if (event.key === '-') zoomTo(scale / 1.25);
  if (event.key === '0') zoomTo(1);
});
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) closeResume();
});
dialog.addEventListener('close', () => {
  packet?.remove();
  packet = null;
  zoomTo(1);
});

// Animate a paper copy, leaving the source page and native download untouched.
download.addEventListener('click', () => {
  if (reduced.matches || canvas.hidden || packet) return;
  const copy = document.createElement('div');
  copy.className = 'resume-copy';
  copy.setAttribute('aria-hidden', 'true');
  const rect = canvas.getBoundingClientRect();
  const frame = dialog.getBoundingClientRect();
  const scale = Math.min(1, (frame.height - 74) / rect.height, (frame.width - 32) / rect.width);
  copy.style.width = rect.width * scale + 'px';
  copy.style.height = rect.height * scale + 'px';
  for (let i = 0; i < 3; i++) {
    const third = document.createElement('canvas');
    third.width = canvas.width;
    third.height = canvas.height / 3;
    third.getContext('2d').drawImage(canvas, 0, -i * third.height);
    const panel = document.createElement('div');
    panel.append(third);
    copy.append(panel);
  }
  packet = copy;
  dialog.append(copy);
  copy.addEventListener('animationend', (event) => {
    if (event.target !== copy) return;
    copy.remove();
    if (copy === packet) packet = null;
  });
});
