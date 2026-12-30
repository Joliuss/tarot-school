// โต๊ะเกม: วาดสถานะจาก view และเล่นแอนิเมชันจาก event
import { $, esc, icon, modal, closeModal, toast } from '../ui.js';
import { cardSVG, cardName, BACK, SUIT, PAPER } from './cards.js';
import { fly, burst, confetti, callout, floatText, shake, center } from '../fx.js';
import { sfx } from '../sound.js';

const ORDER = { r: 0, y: 1, g: 2, b: 3, w: 4 };
const HUES = Object.values(SUIT).map(s => s.hex);
export const EMOTES = ['ฮ่าๆๆ', 'โหดจัด!', 'ใจเย็นนน', 'สู้ๆ', 'แกล้งกันนี่', 'GG'];
const AV = ['#e8432f', '#f2a916', '#149c68', '#2a68dc', '#d65a9b', '#7b5bd6', '#1f9fb5', '#c96a2b'];

// ตัวย่อชื่อ: ข้ามสระหน้าในภาษาไทย (เ แ โ ใ ไ)
const initial = n => [...n.replace(/^[เแโใไ]+/, '')][0] || n[0] || '?';

export class Table {
  v = null;
  seats = new Map();
  cards = new Map();
  picked = null;

  constructor(getRoom) {
    this.room = getRoom;
    $('#deck').innerHTML = BACK + '<span id="deck-n"></span>';
    $('#deck').onclick = () => this.draw();
    $('#hand').addEventListener('click', e => { const b = e.target.closest('.card'); if (b) this.tap(+b.dataset.id, e); });
    $('#me').addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) this.command(b.dataset.a); });
    this.finePointer = matchMedia('(hover: hover) and (pointer: fine)');
    new ResizeObserver(() => this.v && this.layout()).observe($('#felt'));
    new ResizeObserver(() => this.v && this.layoutHand()).observe($('#dock'));
  }

  reset() {
    this.v = null;
    this.picked = null;
    this.seats.clear(); this.cards.clear();
    for (const id of ['seats', 'hand', 'pile', 'me', 'callouts', 'pending']) $('#' + id).innerHTML = '';
    clearTimeout(this.resultT);
  }

  // ---------- ข้อมูลเข้า ----------
  update(v, events, leftMs, members) {
    if (events.some(e => e.t === 'start') || (this.v && this.v.players.length !== v.players.length)) { this.reset(); closeModal(); }
    const prev = this.v;
    const first = !prev;
    const was = this.snapshot();
    const known = new Set(this.cards.keys());
    this.v = v;
    this.members = members;
    document.body.dataset.mode = v.mode;
    document.body.dataset.colour = v.color;
    if (first) this.buildSeats();
    if (!prev || prev.turn !== v.turn || prev.phase !== v.phase || prev.seq !== v.seq) {
      this.picked = null;
      if ($('#modal').open && $('#modal').classList.contains('choice')) closeModal();
    }

    const played = events.find(e => e.t === 'play');
    this.renderSeats();
    this.renderCenter(played);
    this.renderHand(known, was.deck, first);
    this.renderMe(leftMs);
    this.renderTimer(leftMs);
    if (first) { this.layout(); }
    this.play(events, was, prev);

    if (v.phase === 'roulette' && v.turn === v.you && (!prev || prev.phase !== 'roulette')) setTimeout(() => this.askRoulette(), 700);
    if (v.turn === v.you && v.phase !== 'over' && (!prev || prev.turn !== v.turn)) {
      sfx('turn');
      if (document.hidden) document.title = 'ถึงตาคุณแล้ว! · RTB GAMES';
      if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(40);
    }
    if (v.phase === 'over' && !$('#modal').classList.contains('result')) this.resultT = setTimeout(() => this.onOver?.(), first ? 100 : 1700);
  }

  name(id) { return id === this.v.you ? 'คุณ' : this.v.players.find(p => p.id === id)?.name ?? ''; }
  player(id) { return this.v.players.find(p => p.id === id); }
  get mine() { return this.v.turn === this.v.you && this.v.phase !== 'over'; }

  snapshot() {
    const r = { deck: $('#deck').getBoundingClientRect(), cards: new Map(), seats: new Map() };
    for (const [id, el] of this.cards) r.cards.set(id, el.getBoundingClientRect());
    for (const [id, el] of this.seats) r.seats.set(id, el.querySelector('.av').getBoundingClientRect());
    return r;
  }
  seatRect(id) {
    if (id === this.v.you) return $('#hand').getBoundingClientRect();
    return this.seats.get(id)?.querySelector('.av').getBoundingClientRect();
  }
  smallAt(id) { // กรอบเท่าการ์ดจิ๋วกลางที่นั่ง
    const r = this.seatRect(id);
    if (!r) return null;
    const c = center(r), w = id === this.v.you ? 64 : 26;
    return { left: c.x - w / 2, top: c.y - w * 0.75, width: w, height: w * 1.5 };
  }

  // ---------- ที่นั่ง ----------
  buildSeats() {
    const { players, you } = this.v;
    const i = Math.max(0, players.findIndex(p => p.id === you));
    const order = you ? [...players.slice(i + 1), ...players.slice(0, i)] : players;
    const box = $('#seats');
    box.innerHTML = '';
    this.seats.clear();
    for (const p of order) {
      const el = document.createElement('div');
      el.className = 'seat';
      const hue = AV[players.indexOf(p) % AV.length];
      el.innerHTML = `<div class="av" style="--h:${hue}"><span>${esc(initial(p.name))}</span><b class="n"></b></div><div class="nm">${esc(p.name)}</div><i class="tm"><i></i></i>`;
      box.append(el);
      this.seats.set(p.id, el);
    }
  }
  renderSeats() {
    const { v } = this;
    for (const p of v.players) {
      const el = this.seats.get(p.id);
      if (!el) continue;
      const m = this.members?.find(x => x.id === p.id);
      el.classList.toggle('on', v.turn === p.id && v.phase !== 'over');
      el.classList.toggle('out', p.out);
      el.classList.toggle('one', p.n === 1 && !p.out);
      el.classList.toggle('danger', v.mode === 'nomercy' && p.n >= 19);
      el.classList.toggle('away', !m || (!m.bot && !m.online));
      el.querySelector('.n').textContent = p.out ? '×' : p.n;
      el.title = `${p.name} · ${p.out ? 'ตกรอบ' : p.n + ' ใบ'}`;
    }
    const on = this.seats.get(v.turn), box = $('#seats');
    if (on && box.scrollHeight > box.clientHeight + 4) box.scrollTo({ top: on.offsetTop - box.clientHeight / 2, behavior: 'smooth' });
  }
  layout() {
    const felt = $('#felt'), W = felt.clientWidth, H = felt.clientHeight, list = [...this.seats.values()], n = list.length;
    const ring = W >= 860 && H >= 400;
    felt.classList.toggle('ring', ring);
    felt.dataset.crowd = n > 20 ? 'xl' : n > 10 ? 'l' : n > 5 ? 'm' : 's';
    if (!ring) { for (const el of list) el.style.transform = ''; this.layoutHand(); return; }
    // วางตามวงรีด้วยระยะห่างเท่ากันจริง (วัดความยาวเส้นโค้ง)
    const size = n > 20 ? 58 : n > 10 ? 72 : 88;
    const rx = Math.min(W / 2 - size * 0.7, 640), ry = H / 2 - size * 0.62;
    const gap = n <= 3 ? 78 : n <= 8 ? 52 : 30;
    const pts = [];
    let len = 0, px, py;
    for (let d = 90 + gap; d <= 450 - gap; d += 0.5) {
      const a = d * Math.PI / 180, x = rx * Math.cos(a), y = ry * Math.sin(a);
      if (pts.length) len += Math.hypot(x - px, y - py);
      pts.push([x, y, len]); px = x; py = y;
    }
    list.forEach((el, i) => {
      const want = n === 1 ? len / 2 : len * i / (n - 1);
      const [x, y] = pts.find(p => p[2] >= want - 0.01) || pts.at(-1);
      el.style.transform = `translate(${W / 2 + x}px,${H / 2 + y}px) translate(-50%,-50%)`;
    });
    this.layoutHand();
  }

  // ---------- กลางโต๊ะ ----------
  renderCenter(played) {
    const { v } = this, pile = $('#pile'), keep = new Set();
    v.top.forEach((c, i) => {
      keep.add(String(c.id));
      let el = pile.querySelector(`[data-id="${c.id}"]`);
      if (!el) {
        el = document.createElement('div');
        el.dataset.id = c.id;
        el.className = 'pcard';
        el.style.setProperty('--r', ((c.id * 47) % 29) - 14 + 'deg');
        el.innerHTML = cardSVG(c);
        pile.append(el);
      }
      el.style.zIndex = i;
      if (i === v.top.length - 1) { el.setAttribute('role', 'img'); el.setAttribute('aria-label', 'การ์ดกลางโต๊ะ ' + cardName(c)); }
    });
    for (const el of [...pile.children]) if (!keep.has(el.dataset.id)) el.remove();
    $('#center').classList.toggle('ccw', v.dir < 0);
    $('#deck-n').textContent = v.deck;
    $('#deck').disabled = !(this.mine && v.phase === 'play');
    $('#deck').classList.toggle('hint', this.mine && v.phase === 'play' && !v.playable.length);
    const pend = $('#pending');
    if (v.pending) {
      if (pend.textContent !== '+' + v.pending.n) { pend.textContent = '+' + v.pending.n; pend.classList.remove('pop'); void pend.offsetWidth; pend.classList.add('pop'); }
    } else { pend.textContent = ''; pend.classList.remove('pop'); }
    const s = SUIT[v.color];
    $('#colour-tag').innerHTML = `<svg aria-hidden="true"><use href="#s-${v.color}"/></svg>สี${s.name}`;
    $('#status').innerHTML = this.statusText();
    if (played) this.landing = pile.querySelector(`[data-id="${played.card.id}"]`);
  }
  statusText() {
    const { v } = this;
    if (v.phase === 'over') return 'จบรอบแล้ว';
    if (!v.you) return `กำลังชม · ตาของ <b>${esc(this.name(v.turn))}</b> · รอบหน้าได้เล่น`;
    if (this.player(v.you).out) return `คุณตกรอบแล้ว · ตาของ <b>${esc(this.name(v.turn))}</b>`;
    if (!this.mine) return `ตาของ <b>${esc(this.name(v.turn))}</b>`;
    if (v.phase === 'roulette') return '<b>ตาคุณ</b> เลือกสีของรูเล็ต';
    if (v.pending) return v.playable.length ? `<b>ตาคุณ</b> ซ้อนต่อ หรือรับ +${v.pending.n}` : `<b>ตาคุณ</b> ไม่มีใบซ้อน ต้องรับ +${v.pending.n}`;
    if (v.phase === 'drawn') return v.mode === 'nomercy' ? '<b>ตาคุณ</b> ต้องลงใบที่จั่วได้' : '<b>ตาคุณ</b> ลงใบที่จั่วได้ หรือผ่าน';
    return v.playable.length ? '<b>ตาคุณ</b> เลือกการ์ดลงได้เลย' : '<b>ตาคุณ</b> ไม่มีใบที่ลงได้ จั่วการ์ด';
  }

  // ---------- มือของเรา ----------
  renderHand(known, deckRect, first) {
    const { v } = this, box = $('#hand');
    const hand = [...v.hand].sort((a, b) => ORDER[a.c] - ORDER[b.c] || (a.k < b.k ? -1 : a.k > b.k ? 1 : a.id - b.id));
    const ids = new Set(hand.map(c => c.id)), can = new Set(v.playable);
    for (const [id, el] of this.cards) if (!ids.has(id)) { el.remove(); this.cards.delete(id); }
    const fresh = [];
    this.handOrder = hand.map(c => c.id);
    hand.forEach((c, i) => {
      let el = this.cards.get(c.id);
      if (!el) {
        el = document.createElement('button');
        el.className = 'card';
        el.dataset.id = c.id;
        el.innerHTML = `<span>${cardSVG(c)}</span>`;
        this.cards.set(c.id, el);
        fresh.push(el);
      }
      if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
      const ok = can.has(c.id);
      el.classList.toggle('ok', ok);
      el.classList.toggle('no', this.mine && !ok);
      el.classList.toggle('drawn', v.drawnId === c.id);
      el.setAttribute('aria-label', cardName(c) + (ok ? ' ลงได้' : ''));
    });
    this.layoutHand();
    // การ์ดใหม่บินจากกองจั่ว
    if (fresh.length && !document.hidden) {
      fresh.forEach((el, i) => {
        const inner = el.firstChild, to = el.getBoundingClientRect(), from = $('#deck').getBoundingClientRect();
        const dx = center(from).x - center(to).x, dy = center(from).y - center(to).y;
        inner.animate([
          { transform: `translate(${dx}px,${dy}px) rotateY(180deg) scale(.8)`, opacity: 0 },
          { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 40}px) rotateY(90deg)`, opacity: 1, offset: 0.5 },
          { transform: 'none', opacity: 1 },
        ], { duration: 420, delay: Math.min(i * (first ? 70 : 55), 700), easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'backwards' });
      });
    }
  }
  layoutHand() {
    const box = $('#hand'), n = this.handOrder?.length || 0;
    if (!n) { box.style.setProperty('--w', '0px'); return; }
    const W = box.clientWidth, cw = parseFloat(getComputedStyle(box).getPropertyValue('--cw')) || 80;
    const min = this.finePointer.matches ? 24 : 34; // ช่องที่แตะได้ต่อใบ
    const pad = 10;
    const gap = n > 1 ? Math.max(min, Math.min(cw * 0.86, (W - cw - pad * 2) / (n - 1))) : 0;
    const total = cw + gap * (n - 1);
    const scroll = total > W - pad;
    box.classList.toggle('scroll', scroll);
    const x0 = scroll ? pad : (W - total) / 2;
    this.handOrder.forEach((id, i) => {
      const el = this.cards.get(id), k = n > 1 ? i / (n - 1) * 2 - 1 : 0;
      const fan = scroll ? 0 : Math.min(1, n / 7);
      const up = this.picked === id;
      el.classList.toggle('picked', up);
      el.style.zIndex = i;
      el.style.transform = `translate(${x0 + gap * i}px,${k * k * 14 * fan}px) rotate(${k * 6 * fan}deg)`;
    });
    let spacer = box.querySelector('.spacer');
    if (!spacer) { spacer = document.createElement('i'); spacer.className = 'spacer'; box.append(spacer); }
    spacer.style.transform = `translateX(${scroll ? total + pad * 2 - 1 : 0}px)`;
  }

  renderMe() {
    const { v } = this, me = v.you && this.player(v.you);
    const box = $('#me');
    if (!me) { box.innerHTML = '<div class="me-tag">คุณกำลังชมอยู่ รอบหน้าได้ลงเล่น</div>'; return; }
    const act = this.mine && v.phase === 'play', b = [];
    if (act) b.push(`<button class="btn sm ${v.pending ? 'red' : 'paper'}" data-a="draw">${v.pending ? `รับ +${v.pending.n}` : 'จั่วการ์ด'}</button>`);
    if (this.mine && v.phase === 'drawn' && v.mode === 'classic') b.push('<button class="btn sm paper" data-a="pass">ผ่าน</button>');
    if (this.mine && v.phase === 'roulette') b.push('<button class="btn sm gold" data-a="roulette">เลือกสี</button>');
    const need = !me.out && !me.shouted && (me.n === 1 || (me.n === 2 && this.mine));
    if (need) b.push(`<button class="btn sm shout ${v.vuln === v.you ? 'hot' : ''}" data-a="shout">RTB!</button>`);
    if (v.vuln && v.vuln !== v.you && !me.out) b.push(`<button class="btn sm red catch" data-a="catch">จับ ${esc(this.name(v.vuln))}!</button>`);
    const warn = v.mode === 'nomercy' && !me.out ? `<small class="${me.n >= 19 ? 'hot' : ''}">/25</small>` : '';
    const key = b.join('') + me.n + me.out + this.mine;
    if (box.dataset.key === key && box.firstChild) return;
    box.dataset.key = key;
    box.innerHTML = `<div class="me-tag ${this.mine ? 'on' : ''}"><b>${esc(me.name)}</b><span>${me.out ? 'ตกรอบ' : `${me.n}${warn} ใบ`}</span></div><div class="acts">${b.join('')}<button class="icon-btn" data-a="emote" aria-label="ส่งข้อความด่วน">${icon('smile')}</button></div><i class="tm"><i></i></i>`;
  }
  renderTimer(left) {
    document.querySelectorAll('#table .tm i').forEach(i => i.getAnimations().forEach(a => a.cancel()));
    const { v } = this;
    if (!left || v.phase === 'over') return;
    const bar = v.turn === v.you ? $('#me .tm i') : this.seats.get(v.turn)?.querySelector('.tm i');
    const total = Math.max(left, v.turn === v.you ? v.opts.timer * 1000 : 0);
    bar?.animate([{ transform: `scaleX(${left / total})` }, { transform: 'scaleX(0)' }], { duration: left, fill: 'forwards' });
  }

  // ---------- คำสั่ง ----------
  /** แนบเลขตาที่เห็นอยู่ เพื่อให้ host ทิ้งคำสั่งที่มาช้าหรือซ้ำ */
  send(a) { this.room()?.send({ ...a, s: this.v.seq }); }
  async tap(id, e) {
    const { v } = this;
    if (!this.mine) return;
    if (!v.playable.includes(id)) {
      this.cards.get(id)?.firstChild.animate([0, -5, 5, -3, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 220 });
      return;
    }
    // จอสัมผัส: แตะแรกยกการ์ด แตะซ้ำลงการ์ด กันกดผิด
    const touch = e.pointerType ? e.pointerType !== 'mouse' : !this.finePointer.matches;
    if (touch && e.detail !== 0 && this.picked !== id) { this.picked = id; sfx('tap'); this.layoutHand(); return; }
    const card = v.hand.find(c => c.id === id), a = { type: 'play', id }, seq = v.seq;
    if (card.c === 'w' && card.k !== 'roul') { a.color = await this.askColour('เปลี่ยนเป็นสีไหน'); if (!a.color) return; }
    if (v.mode === 'nomercy' && card.k === '7' && v.hand.length > 1) { a.target = await this.askTarget(); if (!a.target) return; }
    if (this.v?.seq === seq) this.send(a);
  }
  draw() { if (this.mine && this.v.phase === 'play') this.send({ type: 'draw' }); }
  async command(a) {
    if (a === 'draw') return this.draw();
    if (a === 'roulette') return this.askRoulette();
    if (a === 'emote') {
      const i = await modal(`<h2>ส่งข้อความด่วน</h2><div class="emotes">${EMOTES.map((t, k) => `<button class="btn paper" data-v="${k}">${t}</button>`).join('')}</div>`);
      if (i != null) this.room()?.emote(+i);
      return;
    }
    this.send({ type: a });
  }
  askColour(title) {
    const mine = {};
    for (const c of this.v.hand) mine[c.c] = (mine[c.c] || 0) + 1;
    return modal(`<h2>${title}</h2><div class="colours">${Object.entries(SUIT).map(([k, s]) => `<button data-v="${k}" style="--c:${s.hex}"><svg aria-hidden="true"><use href="#s-${k}"/></svg><b>${s.name}</b><small>มี ${mine[k] || 0} ใบ</small></button>`).join('')}</div>`, { cls: 'choice' });
  }
  askTarget() {
    const list = this.v.players.filter(p => p.id !== this.v.you && !p.out).sort((a, b) => a.n - b.n);
    return modal(`<h2>สลับมือกับใคร</h2><div class="targets">${list.map(p => `<button data-v="${p.id}"><b>${esc(p.name)}</b><span>${p.n} ใบ</span></button>`).join('')}</div>`, { cls: 'choice' });
  }
  async askRoulette() {
    if (!this.v || !this.mine || this.v.phase !== 'roulette' || $('#modal').open) return;
    const color = await this.askColour('รูเล็ตสี! จั่วจนกว่าจะเจอสีที่เลือก');
    if (color && this.mine && this.v.phase === 'roulette') this.send({ type: 'roulette', color });
  }

  // ---------- แอนิเมชันจาก event ----------
  play(events, was, prev) {
    const { v } = this;
    let wait = 0;
    for (const e of events) {
      const later = fn => setTimeout(() => this.v && fn(), wait);
      const isMe = e.p === v.you;
      if (e.t === 'start') { callout(v.mode === 'nomercy' ? 'NO MERCY' : 'เริ่มเกม', v.mode === 'nomercy' ? 'red' : 'gold', `${v.players.length} คน`); sfx('shout'); } else if (e.t === 'play') {
        const land = this.landing, to = $('#pile').getBoundingClientRect();
        const from = isMe ? was.cards.get(e.card.id) : was.seats.get(e.p);
        const rot = parseFloat(land?.style.getPropertyValue('--r')) || 0;
        if (land) land.style.visibility = 'hidden';
        const small = from && !isMe ? { left: center(from).x - 14, top: center(from).y - 21, width: 28, height: 42 } : from;
        fly(cardSVG(e.card), small, to, { endRot: rot, spin: isMe ? 0 : -70, ms: 340 }).then(() => {
          if (land) land.style.visibility = '';
          sfx('play');
          const c = center(to), hue = e.card.c === 'w' ? HUES : [SUIT[e.card.c].hex, PAPER];
          burst(c.x, c.y, hue, e.card.c === 'w' ? 26 : 12, e.card.c === 'w' ? 380 : 220);
        });
        if (e.extra) setTimeout(() => this.v && callout('ทิ้งทั้งสี', 'gold', `${this.name(e.p)} ทิ้งเพิ่มอีก ${e.extra} ใบ`), 380);
        wait = 340;
      } else if (e.t === 'draw') {
        later(() => {
          sfx('draw');
          if (e.n > 1) sfx('hit');
          if (!isMe) {
            const to = this.smallAt(e.p), from = $('#deck').getBoundingClientRect();
            for (let i = 0; i < Math.min(e.n, 6); i++) fly(BACK, from, to, { delay: i * 60, ms: 360 });
          }
          floatText(isMe ? $('#me').getBoundingClientRect() : this.seatRect(e.p), '+' + e.n, e.n > 1 ? 'red' : '');
          if (e.n >= 4) { shake($('#felt'), Math.min(16, 4 + e.n)); if (isMe) callout('+' + e.n, 'red', 'เข้ามือคุณเต็มๆ'); }
        });
      } else if (e.t === 'stack') later(() => { shake($('#felt'), Math.min(14, 2 + e.n / 2)); sfx('hit'); callout('+' + e.n, 'red', `${this.name(v.turn)} ต้องรับหรือซ้อนต่อ`); });
      else if (e.t === 'skip') later(() => { sfx('skip'); callout('ข้าม!', '', this.name(e.p)); });
      else if (e.t === 'skipall') later(() => { sfx('skip'); callout('ข้ามทุกคน!', 'gold', `${this.name(e.p)} เล่นต่อ`); });
      else if (e.t === 'rev') later(() => { sfx('rev'); callout('กลับทิศ', ''); });
      else if (e.t === 'roulette') later(() => { sfx('rev'); callout('รูเล็ตสี', 'gold', `${this.name(e.p)} เลือกสี`); });
      else if (e.t === 'swap') later(() => {
        sfx('rev');
        callout('สลับมือ', 'gold', `${this.name(e.p)} กับ ${this.name(e.target)}`);
        const a = this.smallAt(e.p), b = this.smallAt(e.target);
        for (let i = 0; i < 3; i++) { fly(BACK, a, b, { delay: i * 60, ms: 480 }); fly(BACK, b, a, { delay: i * 60, ms: 480 }); }
      });
      else if (e.t === 'rotate') later(() => {
        sfx('rev');
        callout('ส่งต่อมือ', 'gold', 'ทุกคนส่งการ์ดให้คนถัดไป');
        const live = v.players.filter(p => !p.out);
        live.forEach((p, i) => fly(BACK, this.smallAt(p.id), this.smallAt(live[(i + v.dir + live.length) % live.length].id), { ms: 520 }));
      });
      else if (e.t === 'shout') { sfx('shout'); callout('RTB!', 'gold', `${this.name(e.p)} เหลือใบเดียว`); const r = this.seatRect(e.p); if (r) burst(center(r).x, center(r).y, HUES, 22); } else if (e.t === 'catch') { callout('จับได้!', 'red', `${this.name(e.target)} ลืมตะโกน RTB โดน +2`); } else if (e.t === 'out') later(() => { sfx('out'); callout('ตกรอบ', 'red', `${this.name(e.p)} ถือครบ 25 ใบ`); const r = this.seatRect(e.p); if (r) burst(center(r).x, center(r).y, ['#111', '#e8432f'], 30, 380); });
      else if (e.t === 'win') later(() => { sfx('win'); confetti(HUES); callout(isMe ? 'คุณชนะ!' : `${this.name(e.p)} ชนะ!`, 'gold'); });
    }
    this.landing = null;
    if (prev && !events.length && prev.vuln !== v.vuln) this.renderMe();
  }

  showEmote(pid, i) {
    if (!this.v || !EMOTES[i]) return;
    const r = pid === this.v.you ? $('#me').getBoundingClientRect() : this.seatRect(pid);
    if (r) floatText(r, EMOTES[i], 'say');
  }
  link(ok) { if (!ok) toast('เน็ตหลุด กำลังต่อกลับเข้าห้อง…', true); else toast('ต่อกลับเข้าห้องแล้ว'); }
}
