// เสียงสังเคราะห์จาก WebAudio — ไม่ต้องโหลดไฟล์เสียง
import { local } from './store.js';

let ac, muted = local.get('rtb.mute') === '1';
export const isMuted = () => muted;
export function toggleMute() { muted = !muted; local.set('rtb.mute', muted ? '1' : '0'); return muted; }
addEventListener('pointerdown', () => {
  try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch { /* ไม่มีเสียงก็เล่นได้ */ }
});

function tone(f, at, len, { type = 'triangle', vol = 0.14, to } = {}) {
  const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + len);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + len);
}
let noiseBuf;
function swish(at, len, vol = 0.12, freq = 2400) {
  if (!noiseBuf) {
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.4, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ac.currentTime + at, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  s.connect(f).connect(g).connect(ac.destination);
  s.start(t); s.stop(t + len);
}
const S = {
  play() { swish(0, 0.1, 0.25, 1800); tone(190, 0.05, 0.09, { vol: 0.2, to: 90 }); },
  draw() { swish(0, 0.13, 0.16, 3200); },
  turn() { tone(660, 0, 0.12); tone(990, 0.1, 0.2); },
  shout() { [523, 659, 784].forEach((f, i) => tone(f, i * 0.07, 0.18, { type: 'square', vol: 0.06 })); },
  skip() { tone(420, 0, 0.18, { to: 180 }); },
  rev() { tone(300, 0, 0.16, { to: 600 }); tone(600, 0.14, 0.16, { to: 300 }); },
  hit() { tone(130, 0, 0.35, { type: 'sawtooth', vol: 0.16, to: 45 }); swish(0, 0.25, 0.25, 500); },
  out() { [330, 262, 196, 131].forEach((f, i) => tone(f, i * 0.13, 0.25, { type: 'sawtooth', vol: 0.09 })); },
  win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.3)); },
  tap() { tone(520, 0, 0.05, { vol: 0.06 }); },
};
export function sfx(name) {
  if (muted || !ac || ac.state !== 'running' || document.hidden) return;
  try { S[name](); } catch { /* เสียงล้มเหลวไม่ควรหยุดเกม */ }
}
