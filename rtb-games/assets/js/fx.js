// เอฟเฟกต์: การ์ดบิน, อนุภาค (canvas เดียว ทำงานเฉพาะตอนมีอนุภาค), ข้อความเด้ง
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
const layer = () => document.getElementById('fx');
const canvas = document.getElementById('particles');
const ctx = canvas.getContext('2d');
let parts = [], raf = 0, last = 0;

function fit() { canvas.width = innerWidth; canvas.height = innerHeight; }

function tick(t) {
  const dt = Math.min(0.04, (t - last) / 1000 || 0.016);
  last = t;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  parts = parts.filter(p => (p.life -= dt) > 0 && p.y < canvas.height + 30);
  for (const p of parts) {
    p.vy += p.g * dt; p.vx *= 1 - p.drag * dt; p.vy *= 1 - p.drag * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.va * dt;
    ctx.save();
    ctx.globalAlpha = Math.min(1, p.life * 2.5);
    ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.scale(1, p.flip ? Math.cos(p.a * 2) : 1);
    ctx.fillStyle = p.c;
    ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.flip ? p.s * 1.5 : p.s);
    ctx.restore();
  }
  raf = parts.length ? requestAnimationFrame(tick) : 0;
  if (!raf) ctx.clearRect(0, 0, canvas.width, canvas.height);
}
function kick() { if (!raf) { fit(); last = performance.now(); raf = requestAnimationFrame(tick); } }

export function burst(x, y, colors, n = 16, power = 260) {
  if (calm.matches || document.hidden) return;
  for (let i = 0; i < n && parts.length < 260; i++) {
    const a = Math.random() * 6.28, v = power * (0.35 + Math.random() * 0.8);
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 260, drag: 2.2, a, va: 6, s: 4 + Math.random() * 6, c: colors[i % colors.length], life: 0.5 + Math.random() * 0.4 });
  }
  kick();
}
export function confetti(colors) {
  if (calm.matches || document.hidden) return;
  for (let i = 0; i < 150; i++) {
    parts.push({ x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * 0.5, vx: (Math.random() - 0.5) * 90, vy: 60 + Math.random() * 120, g: 150, drag: 0.7, a: Math.random() * 6, va: 2 + Math.random() * 4, s: 7 + Math.random() * 6, c: colors[i % colors.length], life: 4.5, flip: true });
  }
  kick();
}

export const center = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/** การ์ดบินจาก rect หนึ่งไปอีก rect; คืน promise เมื่อถึงที่ */
export function fly(html, from, to, { delay = 0, ms = 380, spin = 0, endRot = 0, flip = false } = {}) {
  if (calm.matches || document.hidden || !from || !to) return Promise.resolve();
  const el = document.createElement('div');
  el.className = 'fly';
  el.innerHTML = html;
  const w = to.width, a = center(from), b = center(to), s0 = from.width / w;
  Object.assign(el.style, { width: w + 'px', left: b.x - w / 2 + 'px', top: b.y - w * 0.75 + 'px' });
  layer().append(el);
  const dx = a.x - b.x, dy = a.y - b.y, lift = Math.min(90, Math.hypot(dx, dy) * 0.18);
  const anim = el.animate([
    { transform: `translate(${dx}px,${dy}px) scale(${s0}) rotate(${spin}deg)${flip ? ' rotateY(180deg)' : ''}`, opacity: 1 },
    { transform: `translate(${dx * 0.42}px,${dy * 0.42 - lift}px) scale(${(s0 + 1) / 2 + 0.12}) rotate(${(spin + endRot) / 2}deg)`, opacity: 1, offset: 0.55 },
    { transform: `translate(0,0) scale(1) rotate(${endRot}deg)`, opacity: 1 },
  ], { duration: ms, delay, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' });
  return anim.finished.catch(() => {}).then(() => el.remove());
}

export function callout(text, tone = '', sub = '') {
  const el = document.createElement('div');
  el.className = 'callout ' + tone;
  const b = document.createElement('b');
  b.textContent = text;
  el.append(b);
  if (sub) { const i = document.createElement('span'); i.textContent = sub; el.append(i); }
  const box = document.getElementById('callouts');
  while (box.children.length > 1) box.firstChild.remove();
  box.append(el);
  setTimeout(() => el.remove(), 1500);
}

export function floatText(rect, text, tone = '') {
  if (!rect || document.hidden) return;
  const el = document.createElement('div');
  el.className = 'floaty ' + tone;
  el.textContent = text;
  const c = center(rect);
  el.style.left = c.x + 'px';
  el.style.top = Math.max(60, rect.top) + 'px';
  layer().append(el);
  setTimeout(() => el.remove(), 1300);
}

export function shake(el, px = 8) {
  if (calm.matches) return;
  el.animate([0, 1, -1, 0.7, -0.5, 0.2, 0].map(k => ({ transform: `translate(${k * px}px,${k * px * 0.4}px)` })), { duration: 380 });
}
