// ย่อสถานะเกมให้เล็กพอสำหรับช่องส่งข้อมูลขนาด 4 KB — ไม่แตะ DOM / network
import { COLORS, canPlay } from './engine.js';

const KINDS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'rev', 'd2', 'd4', 'skipall', 'all'];
const FACES = [...COLORS.flatMap(c => KINDS.map(k => ({ c, k }))), ...['wild', 'wd4', 'wrd4', 'wd6', 'wd10', 'roul'].map(k => ({ c: 'w', k }))];
const FACE_AT = new Map(FACES.map((f, i) => [f.c + f.k, i]));

/** การ์ด 1 ใบ = 4 ตัวอักษร: id ฐาน 36 สามหลัก + หน้าการ์ด */
export const packCards = cards => cards.map(c => c.id.toString(36).padStart(3, '0') + String.fromCharCode(40 + FACE_AT.get(c.c + c.k))).join('');
export function unpackCards(s) {
  const out = [];
  for (let i = 0; i + 3 < s.length; i += 4) {
    const f = FACES[s.charCodeAt(i + 3) - 40], id = parseInt(s.slice(i, i + 3), 36);
    if (f && id) out.push({ id, c: f.c, k: f.k });
  }
  return out;
}

const PHASES = ['play', 'drawn', 'roulette', 'over'];

/** ส่วนที่ทุกคนเห็นได้: ไม่มีการ์ดในมือใคร */
export function packPublic(g, left) {
  const at = id => (id ? g.players.findIndex(p => p.id === id) : -1);
  return {
    m: g.mode === 'nomercy' ? 1 : 0, o: [g.opts.timer, g.opts.stack ? 1 : 0, g.opts.hand],
    p: g.players.map(p => p.id).join(), c: g.players.map(p => p.hand.length * 4 + (p.out ? 2 : 0) + (p.shouted ? 1 : 0)),
    t: g.turn, d: g.dir, k: g.color, u: packCards(g.discard.slice(-4)), z: g.deck.length,
    x: g.pending ? [g.pending.n, g.pending.v] : 0, f: PHASES.indexOf(g.phase), v: at(g.vuln), w: at(g.winner), s: g.seq, l: Math.round(left),
  };
}

/** มือของผู้เล่นคนเดียว (ต้องเข้ารหัสก่อนส่ง); สามตัวแรกคือใบที่เพิ่งจั่ว */
export function packHand(g, pid) {
  const p = g.players.find(x => x.id === pid);
  if (!p) return null;
  const drawn = g.players[g.turn] === p && g.drawnId ? g.drawnId.toString(36).padStart(3, '0') : '000';
  return drawn + packCards(p.hand);
}

/** ประกอบกลับเป็น view แบบเดียวกับ engine.viewFor */
export function unpackView(q, hand, you, nameOf) {
  const ids = q.p.split(',');
  const players = ids.map((id, i) => ({ id, name: nameOf(id), n: q.c[i] >> 2, out: !!(q.c[i] & 2), shouted: !!(q.c[i] & 1) }));
  const top = unpackCards(q.u), me = players.find(p => p.id === you);
  const v = {
    mode: q.m ? 'nomercy' : 'classic', opts: { timer: q.o[0], stack: !!q.o[1], hand: q.o[2] },
    turn: ids[q.t], dir: q.d, color: q.k, top, deck: q.z, pending: q.x ? { n: q.x[0], v: q.x[1] } : null, phase: PHASES[q.f],
    vuln: ids[q.v] ?? null, winner: ids[q.w] ?? null, seq: q.s, you: me ? you : null, hand: [], drawnId: null, playable: [], players,
  };
  if (me && hand) {
    v.hand = unpackCards(hand.slice(3));
    if (v.turn === you && !me.out) {
      v.drawnId = parseInt(hand.slice(0, 3), 36) || null;
      const s = { phase: v.phase, drawnId: v.drawnId, pending: v.pending, color: v.color, discard: top };
      v.playable = v.hand.filter(c => canPlay(s, c)).map(c => c.id);
    }
  }
  return v;
}
