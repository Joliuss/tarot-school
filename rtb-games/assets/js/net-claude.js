// ออนไลน์บนเว็บของ Claude ผ่าน capability `room` (หน้าเว็บที่นั่นใช้ WebRTC ไม่ได้)
//
// ใช้เฉพาะ presence ของห้องกลางที่ทุกคนในหน้านี้อยู่ร่วมกัน: เป็นสถานะล่าสุดที่แพลตฟอร์มส่งซ้ำให้คนมาทีหลัง
// และหลังเน็ตหลุด ผู้ชมทุกระดับตั้งได้ และไม่ต้องพึ่งห้องย่อยซึ่งบางบัญชีเปิดไม่ได้
// ทุกคนอ่าน presence ของกันได้หมด มือของแต่ละคนจึงเข้ารหัสด้วยกุญแจ ECDH ระหว่าง host กับคนนั้น
//   host:    {rm รหัสห้อง, h, k กุญแจ, L ล็อบบี้, m ข้อความล่าสุด, G สถานะเกม, H มือที่เข้ารหัส (เท่าที่ใส่ได้ต่อรอบส่ง)}
//   ผู้เล่น: {rm, n ชื่อ, k กุญแจ, pf หลักฐาน, q คำสั่งล่าสุด, a มือชุดล่าสุดที่ได้รับ}
import { packPublic, packHand, unpackView } from './clash/codec.js';
import { session } from './store.js';

const LIMIT = 3900, GONE_AFTER = 4000, RESEND = 3000, SLOT = 130;
const FIELDS = ['rm', 'h', 'k', 'L', 'm', 'b', 'G', 'H', 'n', 'pf', 'q', 'a'];
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const wait = ms => new Promise(r => setTimeout(r, ms));
const size = o => enc.encode(JSON.stringify(o)).length;
const fail = (type, text) => Object.assign(new Error(text), { type });

export const onClaude = () => typeof window.claude?.use === 'function';

let lobbyP;
function lobbyRoom() {
  lobbyP ||= window.claude.use('room');
  return lobbyP;
}
async function room() {
  const r = await Promise.race([lobbyRoom(), wait(15000)]);
  if (!r) throw fail('room', 'เล่นออนไลน์ไม่ได้ในหน้านี้ ต้องล็อกอิน Claude และได้รับแชร์หน้านี้ก่อน');
  return r;
}
const joinError = e => ({
  not_permitted: fail('room', 'บัญชีนี้ยังไม่มีสิทธิ์เล่นออนไลน์ ให้เจ้าของหน้าเว็บแชร์ให้ก่อน'),
  not_granted: fail('room', 'เล่นออนไลน์ไม่ได้ ต้องล็อกอิน Claude และได้รับแชร์หน้านี้ก่อน'),
  limit_reached: fail('room', 'ระบบห้องเต็มชั่วคราว ลองใหม่อีกครั้ง'),
}[e?.code] || fail('timeout', 'เชื่อมต่อห้องไม่สำเร็จ ลองใหม่อีกครั้ง'));

/** เข้าห้อง code: กรองห้องกลางให้เหลือเฉพาะคนที่ประกาศว่าอยู่ห้องนี้ */
let tenant = null;
async function enter(code) {
  const r = await room(), me = tenant = {}, inside = new Set(), wipe = Object.fromEntries(FIELDS.map(f => [f, null]));
  let off = null;
  try { await r.presence({ ...wipe, rm: code }); } catch (e) { throw joinError(e); }
  return {
    peers: () => r.peers().filter(p => p.sameTab || p.presence.rm === code),
    presence: patch => (tenant === me ? r.presence({ ...patch, rm: code }) : Promise.resolve()),
    onPeers(fn, onError) {
      off = r.onPeers(({ joined, updated, left }) => {
        const J = [], U = [], quit = [], X = left.filter(p => inside.delete(p.peer));
        for (const p of [...joined, ...updated]) {
          if (p.presence.rm === code) { (inside.has(p.peer) ? U : J).push(p); inside.add(p.peer); } else if (inside.delete(p.peer)) { X.push(p); quit.push(p); } // ยังเปิดหน้าอยู่ แต่ออกจากห้องนี้เอง
        }
        if (J.length + U.length + X.length) fn({ joined: J, updated: U, left: X, quit });
      }, onError);
    },
    leave() {
      off?.();
      if (tenant !== me) return;
      tenant = null;
      r.presence(wipe).catch(() => {});
    },
  };
}

// ---------- กุญแจ ----------
let pairP;
const EC = { name: 'ECDH', namedCurve: 'P-256' };
function pair() {
  pairP ||= (async () => {
    if (!globalThis.crypto?.subtle) throw fail('room', 'เบราว์เซอร์นี้เข้ารหัสการ์ดไม่ได้ ลองใช้ Chrome หรือ Safari รุ่นใหม่');
    let jwk = null;
    try { jwk = JSON.parse(session.get('rtb.kp')); } catch { /* สร้างใหม่ */ }
    if (!jwk) {
      const p = await crypto.subtle.generateKey(EC, true, ['deriveKey']);
      jwk = await crypto.subtle.exportKey('jwk', p.privateKey);
      session.set('rtb.kp', JSON.stringify(jwk));
    }
    const priv = await crypto.subtle.importKey('jwk', jwk, EC, false, ['deriveKey']);
    const { x, y, kty, crv } = jwk;
    const pub = await crypto.subtle.importKey('jwk', { x, y, kty, crv }, EC, true, []);
    return { priv, pub: b64(await crypto.subtle.exportKey('raw', pub)) };
  })();
  return pairP;
}
async function sharedKey(theirPub) {
  const { priv } = await pair();
  const pub = await crypto.subtle.importKey('raw', unb64(theirPub), EC, false, []);
  return crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(key, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text)));
  const out = new Uint8Array(12 + body.length);
  out.set(iv); out.set(body, 12);
  return b64(out);
}
async function unseal(key, s) {
  const u = unb64(s);
  return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, key, u.slice(12)));
}

/** ทำงานทีละรอบ และรวบคำขอที่ซ้อนกันเหลือรอบล่าสุดรอบเดียว */
function latest(fn) {
  let running = false, again = false;
  return async function run() {
    if (running) { again = true; return; }
    running = true;
    do { again = false; try { await fn(() => again); } catch (e) { console.warn('rtb room', e?.code || e?.message); await wait(300); } } while (again);
    running = false;
  };
}

// ---------- เจ้าของห้อง ----------
// รุ่นของหน้านี้ เพื่อให้เลขชุดมือหลัง host รีเฟรชไม่ชนกับของเดิม
const epoch = Date.now().toString(36);

export async function hostNet(code, on, resume) {
  const me = await pair(), main = await enter(code);
  if (resume) {
    // หลังรีเฟรช รอให้หน้าเดิมหายไปก่อน; ถ้าไม่หาย แปลว่าห้องนี้เปิดอยู่ในแท็บอื่น
    const twin = () => main.peers().some(p => !p.sameTab && p.presence.h === 1 && p.presence.k === me.pub);
    await wait(1200);
    for (let i = 0; i < 24 && twin(); i++) await wait(250);
    if (twin()) { main.leave(); throw fail('unavailable-id'); }
  }
  const peers = new Map(); // peer -> {key กุญแจร่วม, last คำสั่งล่าสุด, ack มือที่ได้รับแล้ว, box, boxOf, sentAt, gone, bad}
  const hands = new Map(); // pid -> {text, ver}
  let dead = false, says = [], sayId = Date.now(), game = null, batches = [], gameN = Date.now(), handN = 0, members = [], L = null, beat = 0;

  async function meet(p) {
    const { k, n, pf } = p.presence;
    if (typeof k !== 'string' || typeof n !== 'string' || typeof pf !== 'string') return;
    let x = peers.get(p.peer);
    if (!x) {
      // คำสั่งที่ค้างอยู่ก่อนเรารู้จักเครื่องนี้ (เช่น host เพิ่งรีเฟรช) ถือว่าเก่าแล้ว
      const seen = Array.isArray(p.presence.q) ? Math.max(0, ...p.presence.q.map(i => +i?.[0] || 0)) : 0;
      x = { last: seen, sentAt: 0 };
      peers.set(p.peer, x);
      x.ok = sharedKey(k).then(async key => {
        // หลักฐานว่าถือกุญแจส่วนตัวจริง: เข้ารหัสรหัสเครื่องที่แพลตฟอร์มประทับให้
        if (await unseal(key, pf) !== p.peer) throw new Error('proof');
        x.key = key;
      });
      try { await x.ok; } catch { x.bad = true; return; }
      if (dead || peers.get(p.peer) !== x) return;
      on.message(p.peer, { t: 'hello', key: k, name: n });
    } else if (x.bad) return;
    await x.ok;
    clearTimeout(x.gone);
    x.gone = null;
    const now = main.peers().find(o => o.peer === p.peer)?.presence ?? p.presence;
    x.ack = now.a;
    if (!Array.isArray(now.q)) return;
    for (const item of now.q) {
      if (!Array.isArray(item) || !(item[0] > x.last)) continue;
      x.last = item[0];
      if (item[1] && typeof item[1] === 'object') on.message(p.peer, item[1]);
    }
  }

  /** ส่งสถานะทั้งหมด; มือที่ยังไม่มีใครยืนยันว่าได้รับจะทยอยใส่ไปรอบละเท่าที่พื้นที่เหลือ */
  const push = latest(async newer => {
    if (dead || !L) return;
    const g = game, todo = [];
    for (const m of g ? members : []) {
      const x = m.cid && peers.get(m.cid), h = hands.get(m.id);
      if (!x?.key || x.bad || !h || !g.pub.hv[g.ids.indexOf(m.id)] || x.ack === `${epoch}:${h.ver}`) continue;
      if (x.boxOf !== h.ver) { x.box = await seal(x.key, `${h.ver}.${h.text}`); x.boxOf = h.ver; }
      todo.push([m.id, x]);
    }
    todo.sort((a, b) => a[1].sentAt - b[1].sentAt);
    do {
      let E = batches, M = says;
      const H = {}, body = () => ({ h: 1, k: me.pub, L, m: M, b: beat, G: g && { ...g.pub, e: E }, H });
      const want = Math.min(700, todo.reduce((n, [id, x]) => n + id.length + x.box.length + 6, 0));
      while (size(body()) + want > LIMIT) {
        if (E.length > 1) E = E.slice(1); else if (M.length > 1) M = M.slice(1); else if (E.length) E = []; else break;
      }
      let left = LIMIT - size(body());
      while (todo.length && (left -= todo[0][0].length + todo[0][1].box.length + 6) > 0) {
        const [id, x] = todo.shift();
        H[id] = x.box;
        x.sentAt = Date.now();
      }
      await main.presence(body());
      if (!Object.keys(H).length) return;
      if (todo.length) await wait(SLOT);
    } while (todo.length && !dead && !newer());
  });

  main.onPeers(({ joined, updated, left }) => {
    if (dead) return;
    for (const p of [...joined, ...updated]) if (!p.sameTab) meet(p).catch(() => {});
    for (const p of left) {
      const x = peers.get(p.peer);
      if (x?.bad) { peers.delete(p.peer); continue; } // ออกไปแล้ว: กลับเข้ามาใหม่ได้
      // เผื่อเน็ตกระตุกสั้นๆ แล้วกลับมาเอง
      if (x && !x.gone) x.gone = setTimeout(() => { peers.delete(p.peer); if (!dead && !x.bad) on.close(p.peer); }, GONE_AFTER);
    }
  }, () => { if (!dead) on.down?.(); });
  // ส่งสถานะล่าสุดซ้ำเป็นระยะ เผื่อมีข้อความหายระหว่างทาง
  const beatT = setInterval(() => { if ([...peers.values()].some(x => x.key && !x.bad)) { beat = (beat + 1) % 100; push(); } }, RESEND);

  return {
    shared: true,
    say(msg, to = 0) { says = [...says, [++sayId, to, msg]].slice(-6); push(); },
    send(cid, m) { this.say(m, cid); },
    close(cid) { const x = peers.get(cid); if (x) { clearTimeout(x.gone); x.bad = true; } },
    lobby(l, list, g) {
      members = list;
      if (g !== this.g) { this.g = g; game = null; batches = []; }
      const known = new Set(list.map(m => m.id));
      L = {
        c: l.code, m: l.mode === 'nomercy' ? 1 : 0, o: [l.opts.timer, l.opts.stack ? 1 : 0, l.opts.hand], h: l.host, g: l.inGame ? 1 : 0, y: l.playing ? 1 : 0,
        // ช่องสุดท้ายคือช่วงต้นของป้ายเครื่อง ให้แต่ละคนรู้ว่าตัวเองคือใคร
        p: list.map(m => [m.id, m.name, (m.bot ? 1 : 0) + (m.online ? 2 : 0), m.wins, m.cid ? m.cid.slice(0, 8) : 0]),
        x: g ? g.players.filter(p => !known.has(p.id)).map(p => [p.id, p.name]) : [],
      };
      push();
    },
    game(g, events, left, list) {
      members = list;
      gameN++;
      if (events.length) batches = [...batches, [gameN, events]].slice(-4);
      const remote = new Set(list.filter(m => m.cid).map(m => m.id));
      const hv = g.players.map(p => {
        if (!remote.has(p.id)) return 0;
        const text = packHand(g, p.id), h = hands.get(p.id);
        if (h?.text === text) return h.ver;
        hands.set(p.id, { text, ver: ++handN });
        return handN;
      });
      game = { ids: g.players.map(p => p.id), pub: { ...packPublic(g, left), n: gameN, ep: epoch, hv } };
      push();
    },
    destroy() {
      dead = true;
      clearInterval(beatT);
      for (const x of peers.values()) clearTimeout(x.gone);
      main.leave();
    },
  };
}

// ---------- ผู้เล่นที่เข้าร่วม ----------
export async function joinNet(code, on) {
  const me = await pair(), main = await enter(code);
  let ended = false, opened = false, hostKey = session.get('rtb.hk.' + code), key = null, host = null, goneT = null;
  let L = null, lastL = null, lastSay = null, lastN = null, hand = {}, q = [], qn = 0, hello = null, again = 0, stirred = 0;

  let ready, refuse;
  const first = new Promise((ok, no) => { ready = ok; refuse = no; });
  const t = setTimeout(() => end(fail('peer-unavailable', 'ไม่พบห้องนี้')), 12000);
  function end(err) {
    if (ended) return;
    ended = true;
    clearTimeout(t); clearTimeout(goneT); clearInterval(beatT);
    main.leave();
    if (opened) on.close(); else refuse(err);
  }

  const meHere = () => main.peers().find(p => p.sameTab)?.peer;
  const myRow = () => L.p.find(x => x[4] && x[4] === meHere()?.slice(0, 8));
  const send = latest(async () => { if (!ended && hello) await main.presence({ ...hello, q, b: again, a: hand.id ?? null }); });
  const pushMe = () => { stirred = Date.now(); send(); };
  // ส่งซ้ำจนกว่า host จะรับเราเข้าห้อง และอีกครู่หนึ่งหลังทุกคำสั่ง เผื่อมีข้อความหายระหว่างทาง
  const beatT = setInterval(() => { if (hello && (!L || !myRow() || Date.now() - stirred < 5000)) { again = (again + 1) % 100; send(); } }, 1500);

  async function sawHost(p) {
    const { k, L: l, m } = p.presence;
    if (typeof k !== 'string' || !Array.isArray(l?.p)) return;
    if (opened && k !== hostKey) return; // มีคนอื่นอ้างเป็นเจ้าของห้อง
    clearTimeout(goneT); goneT = null;
    if (!key || k !== hostKey) { hostKey = k; session.set('rtb.hk.' + code, k); key = await sharedKey(k); }
    if (host !== p.peer) {
      const back = host !== null;
      host = p.peer;
      if (back && hello) { hello = { ...hello, pf: await seal(key, meHere()) }; pushMe(); } // host รีเฟรช: แนะนำตัวใหม่
    }
    if (ended) return;
    L = l;
    if (!opened) { opened = true; clearTimeout(t); ready(); await 0; }
    if (lastSay === null) lastSay = (m || []).reduce((a, s) => Math.max(a, s[0]), 0);
    const mine = myRow(), news = JSON.stringify(l);
    if (mine && news !== lastL) {
      lastL = news;
      on.message({
        t: 'lobby', code: l.c, online: true, mode: l.m ? 'nomercy' : 'classic', opts: { timer: l.o[0], stack: !!l.o[1], hand: l.o[2] }, host: l.h, inGame: !!l.g, playing: !!l.y, you: mine[0],
        members: l.p.map(([id, name, f, wins]) => ({ id, name: String(name), bot: !!(f & 1), online: !!(f & 2), wins: +wins || 0 })),
      });
    }
    if (mine) deliver();
    for (const s of m || []) if (s[0] > lastSay) { lastSay = s[0]; if (!s[1] || s[1] === meHere()) on.message(s[2]); }
  }

  const deliver = latest(async () => {
    const from = main.peers().find(p => p.peer === host)?.presence, g = from?.G, mine = L && myRow();
    if (ended || !g || !mine || !from.L.g || (lastN !== null && g.n <= lastN)) return;
    const seat = g.p.split(',').indexOf(mine[0]), names = new Map([...from.L.x, ...from.L.p].map(x => [x[0], String(x[1])]));
    if (seat >= 0) {
      const ver = g.hv[seat], id = `${g.ep}:${ver}`;
      if (hand.id !== id) {
        const box = from.H?.[mine[0]];
        if (!ver || !box) return; // รอชุดถัดไปที่มีมือเรา
        let text;
        try { text = await unseal(key, box); } catch { return; }
        if (!text.startsWith(ver + '.')) return;
        hand = { id, text: text.slice(String(ver).length + 1) };
        pushMe();
      }
    }
    if (ended) return;
    const news = (g.e || []).filter(b => (lastN === null ? b[1].some(e => e.t === 'start') : b[0] > lastN)).flatMap(b => b[1]);
    lastN = g.n;
    on.message({ t: 'game', v: unpackView(g, seat >= 0 ? hand.text : null, mine[0], id => names.get(id) || 'ผู้เล่น'), ev: news, left: g.l });
  });

  main.onPeers(({ joined, updated, left, quit }) => {
    if (ended) return;
    if (opened && quit.some(p => p.peer === host)) return on.message({ t: 'bye', why: 'เจ้าของห้องปิดห้องแล้ว' });
    for (const p of [...joined, ...updated]) if (!p.sameTab && p.presence.h === 1) sawHost(p).catch(e => console.warn('rtb room', e?.message));
    if (left.some(p => p.peer === host) && !goneT) goneT = setTimeout(() => end(), 6000);
  }, e => end(joinError(e)));

  await first;
  return {
    managed: true,
    async send(m) {
      if (m.t === 'ping') return;
      if (m.t === 'hello') {
        for (let i = 0; i < 40 && !meHere(); i++) await wait(100);
        hello = { n: m.name, k: me.pub, pf: await seal(key, meHere()) };
        qn = Date.now();
      } else q = [...q, [++qn, m]].slice(-5);
      pushMe();
    },
    destroy() { ended = true; clearTimeout(t); clearTimeout(goneT); clearInterval(beatT); main.leave(); },
  };
}

/** รายชื่อห้องที่เปิดอยู่ตอนนี้ สำหรับหน้าเมนู */
export async function watchRooms(cb) {
  let r, last = '[]';
  try { r = await room(); } catch { return; }
  const tell = list => { const s = JSON.stringify(list); if (s !== last) { last = s; cb(list); } };
  r.onPeers(({ peers }) => {
    const seen = new Map();
    for (const p of peers) {
      const { h, L, rm } = p.presence;
      if (h !== 1 || p.sameTab || typeof rm !== 'string' || !Array.isArray(L?.p)) continue;
      seen.set(rm, { code: rm, name: String(L.p.find(m => m?.[0] === L.h)?.[1] || ''), count: L.p.length, mode: L.m ? 'nomercy' : 'classic', playing: !!L.y });
    }
    tell([...seen.values()]);
  }, () => tell([]));
}
