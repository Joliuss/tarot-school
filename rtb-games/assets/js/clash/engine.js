// กติกาเกมล้วนๆ ไม่แตะ DOM / network — รันใน Node ได้ (ดู tests/)
export const COLORS = ['r', 'y', 'g', 'b'];
export const MAX_PLAYERS = 30;
export const MERCY_LIMIT = 25;

/** จำนวนใบที่การ์ดแต่ละชนิดสั่งให้จั่ว */
export const DRAW = { d2: 2, d4: 4, wd4: 4, wrd4: 4, wd6: 6, wd10: 10 };

const NUMS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

export const DEFAULT_OPTS = { timer: 20, stack: false, hand: 7 };

export function buildDeck(mode, decks, firstId = 1) {
  const out = [];
  let id = firstId;
  const add = (c, k, n) => { for (let i = 0; i < n; i++) out.push({ id: id++, c, k }); };
  for (let d = 0; d < decks; d++) {
    for (const c of COLORS) {
      if (mode === 'nomercy') {
        for (const n of NUMS) add(c, n, 2);
        add(c, 'skip', 3); add(c, 'rev', 3); add(c, 'd2', 3);
        add(c, 'd4', 2); add(c, 'skipall', 2); add(c, 'all', 3);
      } else {
        for (const n of NUMS) add(c, n, n === '0' ? 1 : 2);
        add(c, 'skip', 2); add(c, 'rev', 2); add(c, 'd2', 2);
      }
    }
    if (mode === 'nomercy') { add('w', 'wrd4', 8); add('w', 'wd6', 4); add('w', 'wd10', 4); add('w', 'roul', 8); }
    else { add('w', 'wild', 4); add('w', 'wd4', 4); }
  }
  return out;
}

function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function newGame(players, mode, opts = {}, rng = Math.random) {
  if (players.length < 2 || players.length > MAX_PLAYERS) throw new Error('จำนวนผู้เล่นต้องอยู่ระหว่าง 2–30 คน');
  const o = { ...DEFAULT_OPTS, ...opts };
  if (mode === 'nomercy') o.stack = true;
  const decks = Math.ceil(players.length / (mode === 'nomercy' ? 6 : 8));
  const deck = shuffle(buildDeck(mode, decks), rng);
  const s = {
    mode, opts: o, deck, discard: [], nextId: deck.length + 1,
    players: players.map(p => ({ id: p.id, name: p.name, hand: [], out: false, shouted: false })),
    turn: Math.floor(rng() * players.length), dir: 1, color: 'r',
    pending: null, phase: 'play', drawnId: null, vuln: null, winner: null, seq: 0,
  };
  for (let i = 0; i < o.hand; i++) for (const p of s.players) p.hand.push(deck.pop());
  // ใบแรกต้องเป็นตัวเลขเสมอ
  let i = deck.length - 1;
  while (!NUMS.includes(deck[i].k)) i--;
  const [first] = deck.splice(i, 1);
  s.discard.push(first);
  s.color = first.c;
  return s;
}

export const alive = s => s.players.filter(p => !p.out);
export const current = s => s.players[s.turn];
export const topCard = s => s.discard[s.discard.length - 1];

export function canPlay(s, card) {
  if (s.phase === 'over' || s.phase === 'roulette') return false;
  if (s.phase === 'drawn' && card.id !== s.drawnId) return false;
  if (s.pending) return (DRAW[card.k] || 0) >= s.pending.v;
  return card.c === 'w' || card.c === s.color || card.k === topCard(s).k;
}

function step(s, n = 1) {
  for (let i = 0; i < n; i++) {
    do s.turn = (s.turn + s.dir + s.players.length) % s.players.length;
    while (s.players[s.turn].out);
  }
}

function takeCard(s, rng) {
  if (!s.deck.length) {
    const top = s.discard.pop();
    s.deck = shuffle(s.discard, rng);
    s.discard = [top];
    if (!s.deck.length) { // การ์ดอยู่ในมือคนหมด: เติมสำรับใหม่
      s.deck = shuffle(buildDeck(s.mode, 1, s.nextId), rng);
      s.nextId += s.deck.length;
    }
  }
  return s.deck.pop();
}

/** แจกการ์ดให้ p จนกว่า until(card) จะจริงหรือครบ n ใบ; คืนใบสุดท้าย */
function give(s, p, n, ev, rng, until) {
  let last = null, count = 0;
  while (count < n && !p.out) {
    last = takeCard(s, rng);
    p.hand.push(last);
    count++;
    if (s.mode === 'nomercy' && p.hand.length >= MERCY_LIMIT) {
      p.out = true;
      s.deck = shuffle(s.deck.concat(p.hand), rng);
      p.hand = [];
    }
    if (until && until(last)) break;
  }
  if (p.hand.length !== 1) p.shouted = false;
  if (s.vuln === p.id) s.vuln = null;
  ev.push({ t: 'draw', p: p.id, n: count });
  if (p.out) {
    ev.push({ t: 'out', p: p.id });
    const left = alive(s);
    if (left.length === 1) finish(s, left[0], ev);
  }
  return last;
}

function finish(s, p, ev) {
  s.phase = 'over'; s.winner = p.id; s.pending = null; s.vuln = null;
  ev.push({ t: 'win', p: p.id });
}

function endTurn(s, n = 1) {
  if (s.phase === 'over') return;
  const p = current(s);
  if (p.hand.length !== 1) p.shouted = false;
  s.phase = 'play'; s.drawnId = null;
  step(s, n);
}

/** ทำ action ของผู้เล่น; โยน Error ถ้าผิดกติกา, คืนรายการ event สำหรับแอนิเมชัน */
export function apply(s, pid, a, rng = Math.random) {
  const ev = [];
  const me = s.players.find(p => p.id === pid);
  if (!me || me.out) throw new Error('คุณไม่ได้อยู่ในรอบนี้');
  if (s.phase === 'over') throw new Error('จบรอบแล้ว');

  if (a.type === 'shout') {
    const early = current(s) === me && me.hand.length === 2;
    if (me.shouted || (me.hand.length !== 1 && !early)) throw new Error('ยังตะโกนไม่ได้');
    me.shouted = true;
    if (s.vuln === pid) s.vuln = null;
    return [{ t: 'shout', p: pid }];
  }
  if (a.type === 'catch') {
    if (!s.vuln || s.vuln === pid) throw new Error('ไม่มีใครให้จับ');
    const target = s.players.find(p => p.id === s.vuln);
    ev.push({ t: 'catch', p: pid, target: target.id });
    give(s, target, 2, ev, rng);
    return ev;
  }

  if (current(s) !== me) throw new Error('ยังไม่ถึงตาคุณ');

  if (a.type === 'play') doPlay(s, me, a, ev, rng);
  else if (a.type === 'draw') doDraw(s, me, ev, rng);
  else if (a.type === 'pass') {
    if (s.phase !== 'drawn' || s.mode === 'nomercy') throw new Error('ผ่านไม่ได้');
    s.vuln = null;
    endTurn(s);
  } else if (a.type === 'roulette') {
    if (s.phase !== 'roulette') throw new Error('ยังเลือกสีไม่ได้');
    if (!COLORS.includes(a.color)) throw new Error('เลือกสีก่อน');
    s.vuln = null;
    s.color = a.color;
    ev.push({ t: 'color', p: pid, c: a.color });
    give(s, me, Infinity, ev, rng, c => c.c === a.color);
    endTurn(s);
  } else throw new Error('คำสั่งไม่ถูกต้อง');
  s.seq++;
  return ev;
}

function doDraw(s, me, ev, rng) {
  if (s.phase !== 'play') throw new Error('จั่วไม่ได้ตอนนี้');
  s.vuln = null;
  if (s.pending) {
    const n = s.pending.n;
    s.pending = null;
    give(s, me, n, ev, rng);
    return endTurn(s);
  }
  const last = s.mode === 'nomercy'
    ? give(s, me, Infinity, ev, rng, c => canPlay(s, c))
    : give(s, me, 1, ev, rng);
  if (!me.out && canPlay(s, last)) { s.phase = 'drawn'; s.drawnId = last.id; }
  else endTurn(s);
}

function doPlay(s, me, a, ev, rng) {
  const i = me.hand.findIndex(c => c.id === a.id);
  if (i < 0) throw new Error('ไม่มีการ์ดใบนี้');
  const card = me.hand[i];
  if (!canPlay(s, card)) throw new Error('ลงใบนี้ไม่ได้');
  const wild = card.c === 'w';
  if (wild && card.k !== 'roul' && !COLORS.includes(a.color)) throw new Error('เลือกสีก่อน');
  const isSwap = s.mode === 'nomercy' && card.k === '7' && me.hand.length > 1;
  const target = isSwap && s.players.find(p => p.id === a.target && !p.out && p !== me);
  if (isSwap && !target) throw new Error('เลือกคนที่จะสลับมือ');

  s.vuln = null;
  me.hand.splice(i, 1);
  if (card.k === 'all') {
    const dump = me.hand.filter(c => c.c === card.c);
    me.hand = me.hand.filter(c => c.c !== card.c);
    s.discard.push(...dump);
    ev.push({ t: 'play', p: me.id, card, extra: dump.length });
  } else ev.push({ t: 'play', p: me.id, card });
  s.discard.push(card);
  if (!wild) s.color = card.c;
  else if (card.k !== 'roul') { s.color = a.color; ev.push({ t: 'color', p: me.id, c: a.color }); }

  if (!me.hand.length) return finish(s, me, ev);
  if (me.hand.length === 1 && !me.shouted) s.vuln = me.id;

  const two = alive(s).length === 2;
  if (DRAW[card.k]) {
    if (card.k === 'wrd4') { s.dir *= -1; ev.push({ t: 'rev' }); }
    const n = DRAW[card.k];
    if (s.opts.stack) {
      s.pending = { n: (s.pending?.n || 0) + n, v: n };
      ev.push({ t: 'stack', n: s.pending.n });
      return endTurn(s);
    }
    endTurn(s);
    give(s, current(s), n, ev, rng);
    return endTurn(s);
  }
  switch (card.k) {
    case 'skip': {
      endTurn(s);
      ev.push({ t: 'skip', p: current(s).id });
      return endTurn(s);
    }
    case 'rev':
      s.dir *= -1;
      ev.push({ t: 'rev' });
      return endTurn(s, two ? 2 : 1);
    case 'skipall':
      ev.push({ t: 'skipall', p: me.id });
      s.phase = 'play'; s.drawnId = null;
      return;
    case 'roul':
      endTurn(s);
      s.phase = 'roulette';
      ev.push({ t: 'roulette', p: current(s).id });
      return;
  }
  if (isSwap) {
    [me.hand, target.hand] = [target.hand, me.hand];
    settleHands(s);
    ev.push({ t: 'swap', p: me.id, target: target.id });
  } else if (s.mode === 'nomercy' && card.k === '0') {
    const ring = alive(s);
    const hands = ring.map(p => p.hand);
    ring.forEach((p, k) => { p.hand = hands[(k - s.dir + ring.length) % ring.length]; });
    settleHands(s);
    ev.push({ t: 'rotate' });
  }
  endTurn(s);
}

/** หลังสลับมือ: ใครได้มือ 1 ใบมาถือว่าประกาศแล้ว ไม่โดนจับ */
function settleHands(s) {
  s.vuln = null;
  for (const p of s.players) p.shouted = p.hand.length === 1;
}

/** action อัตโนมัติเมื่อหมดเวลา */
export function autoAction(s) {
  const p = current(s);
  if (s.phase === 'roulette') return { type: 'roulette', color: bestColor(p.hand) };
  if (s.phase === 'drawn') {
    if (s.mode === 'nomercy') return playAction(s, p, p.hand.find(c => c.id === s.drawnId));
    return { type: 'pass' };
  }
  return { type: 'draw' };
}

export function bestColor(hand) {
  const n = { r: 0, y: 0, g: 0, b: 0 };
  for (const c of hand) if (c.c !== 'w') n[c.c]++;
  return COLORS.reduce((a, b) => (n[b] > n[a] ? b : a));
}

function playAction(s, p, card) {
  const a = { type: 'play', id: card.id };
  if (card.c === 'w') a.color = bestColor(p.hand);
  if (s.mode === 'nomercy' && card.k === '7') {
    a.target = alive(s).filter(x => x !== p).reduce((m, x) => (x.hand.length < m.hand.length ? x : m)).id;
  }
  return a;
}

export function botAction(s, rng = Math.random) {
  const p = current(s);
  if (s.phase === 'roulette') return autoAction(s);
  const options = p.hand.filter(c => canPlay(s, c));
  if (!options.length) return { type: 'draw' };
  const next = s.players[(s.turn + s.dir + s.players.length) % s.players.length];
  const score = c => {
    let v = rng() * 2;
    if (c.c === 'w') v -= 4; // เก็บไวลด์ไว้ท้ายๆ
    if (DRAW[c.k]) v += next.hand.length <= 3 ? 8 : 1;
    if (c.k === 'skip' || c.k === 'rev') v += 1.5;
    if (c.k === 'all') v += p.hand.filter(x => x.c === c.c).length;
    if (c.k === 'skipall') v += 3;
    if (s.mode === 'nomercy' && c.k === '7') {
      const min = Math.min(...alive(s).filter(x => x !== p).map(x => x.hand.length));
      v += p.hand.length - 1 - min;
    }
    return v;
  };
  const best = options.map(c => [score(c), c]).sort((a, b) => b[0] - a[0])[0][1];
  return playAction(s, p, best);
}

/** ข้อมูลที่ผู้เล่น pid มีสิทธิ์เห็น (ไม่มีการ์ดของคนอื่น) */
export function viewFor(s, pid) {
  const me = s.players.find(p => p.id === pid);
  const mine = me && !me.out && current(s) === me;
  return {
    mode: s.mode, opts: s.opts, turn: current(s).id, dir: s.dir, color: s.color,
    top: s.discard.slice(-4), deck: s.deck.length, pending: s.pending, phase: s.phase,
    vuln: s.vuln, winner: s.winner, seq: s.seq,
    you: me ? pid : null,
    hand: me ? me.hand : [],
    drawnId: mine ? s.drawnId : null,
    playable: mine ? me.hand.filter(c => canPlay(s, c)).map(c => c.id) : [],
    players: s.players.map(p => ({ id: p.id, name: p.name, n: p.hand.length, out: p.out, shouted: p.shouted })),
  };
}
