// ห้องเกมฝั่ง host (ผู้คุมกติกา) และฝั่งผู้เล่นที่เข้าร่วม — ทั้งคู่ให้ interface เดียวกันกับ UI
import { newGame, apply, botAction, autoAction, viewFor, current, MAX_PLAYERS, DEFAULT_OPTS } from './engine.js';
import * as webrtc from '../net.js';
import * as claudeRoom from '../net-claude.js';
import { session } from '../store.js';

const pickNet = () => (claudeRoom.onClaude() ? claudeRoom : webrtc);

const BOT_NAMES = ['มะม่วง', 'ข้าวตู', 'โมจิ', 'ปลาทู', 'ชาเย็น', 'ถั่วแดง', 'บัวลอย', 'ลูกชุบ', 'เฉาก๊วย', 'ทองหยอด',
  'กล้วยทอด', 'ขนมครก', 'ไข่เจียว', 'ส้มโอ', 'แตงไทย', 'มะปราง', 'ต้มยำ', 'กะทิ', 'งาดำ', 'ลอดช่อง', 'สังขยา', 'เต้าฮวย',
  'ฟักทอง', 'น้อยหน่า', 'ลำไย', 'มังคุด', 'ชมพู่', 'กระท้อน', 'ขนุน', 'ละมุด'];
const SAVE_KEY = 'rtb.host';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const DEAD_AFTER = 20000;

const rnd = (a, b) => a + Math.random() * (b - a);
const randomString = n => Array.from(crypto.getRandomValues(new Uint32Array(n)), x => ALPHABET[x % ALPHABET.length]).join('');
export const newCode = () => randomString(5);
export const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
export const cleanName = s => String(s || '').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, '').trim().match(/^.{0,14}/u)[0];

function myKey() {
  let k = session.get('rtb.key');
  if (!k) session.set('rtb.key', k = randomString(20));
  return k;
}

export function savedHost() {
  try {
    const s = JSON.parse(session.get(SAVE_KEY));
    return s && Date.now() - s.at < 15 * 60e3 ? s : null;
  } catch { return null; }
}

export class HostRoom {
  isHost = true;
  members = []; // {id,key,name,bot,online,cid,wins,seen,afk}
  mode = 'classic';
  opts = { ...DEFAULT_OPTS };
  game = null;
  nextPid = 1;
  timer = null;
  sideTimers = new Set();
  deadline = 0;

  constructor(name, on, saved) {
    this.on = on;
    if (saved) {
      Object.assign(this, saved.data);
      for (const m of this.members) if (!m.bot && m.id !== this.meId) Object.assign(m, { online: false, cid: null });
    } else {
      this.code = newCode();
      this.meId = this.addMember({ name, online: true }).id;
    }
  }

  async open(online, resume) {
    this.online = online;
    if (online) {
      this.net = await pickNet().hostNet(this.code, {
        message: (cid, m) => this.receive(cid, m),
        close: cid => this.lost(cid),
        down: () => this.on({ t: 'err', text: 'หลุดจากระบบออนไลน์ รีเฟรชหน้านี้เพื่อเปิดห้องเดิมต่อ' }),
      }, resume);
      if (!this.net.shared) this.beat = setInterval(() => this.heartbeat(), 5000);
    }
    this.sync();
    if (this.game) { this.schedule(); this.pushGame([]); }
  }

  save() {
    const { code, members, mode, opts, game, nextPid, meId, online } = this;
    session.set(SAVE_KEY, JSON.stringify({ at: Date.now(), online, data: { code, members, mode, opts, game, nextPid, meId } }));
  }

  addMember(m) {
    const x = { id: 'p' + this.nextPid++, name: 'ผู้เล่น', bot: false, online: true, cid: null, wins: 0, afk: 0, ...m };
    this.members.push(x);
    return x;
  }

  // ---- ข้อความจากผู้เล่น ----
  receive(cid, m) {
    if (m.t === 'hello') return this.hello(cid, m);
    const who = this.members.find(x => x.cid === cid);
    if (!who) return;
    who.seen = Date.now();
    if (m.t === 'act') this.act(who, m.a);
    else if (m.t === 'emote') this.emoteFrom(who, m.e);
    else if (m.t === 'leave') { this.net.close(cid); this.remove(who); }
  }

  hello(cid, m) {
    const key = String(m.key || '').slice(0, 100), name = cleanName(m.name);
    if (key.length < 10 || !name) return this.net.close(cid);
    let who = this.members.find(x => x.key === key);
    if (who) {
      if (who.cid && who.cid !== cid) { this.net.send(who.cid, { t: 'bye', why: 'เปิดห้องนี้จากแท็บอื่นแล้ว' }); this.net.close(who.cid); }
      Object.assign(who, { cid, online: true, afk: 0 });
    } else {
      if (this.members.length >= MAX_PLAYERS) {
        const bot = !this.playing && this.members.findLast(x => x.bot);
        if (!bot) { this.net.send(cid, { t: 'bye', why: `ห้องเต็มแล้ว (${MAX_PLAYERS} คน)` }); return this.net.close(cid); }
        this.members = this.members.filter(x => x !== bot);
      }
      who = this.addMember({ key, name: this.uniqueName(name), cid });
      if (this.game) this.toast(`${who.name} เข้าห้องแล้ว`);
    }
    who.seen = Date.now();
    this.sync();
    if (this.game) this.pushGame([], who);
    if (this.playing && current(this.game).id === who.id) this.schedule();
  }

  uniqueName(name) {
    const used = new Set(this.members.map(x => x.name));
    let n = name, i = 2;
    while (used.has(n)) n = `${name.slice(0, 11)} ${i++}`;
    return n;
  }

  lost(cid) {
    const who = this.members.find(x => x.cid === cid);
    if (!who) return;
    who.cid = null;
    who.online = false;
    if (!this.playing) {
      // ให้เวลาต่อกลับก่อนเอาออกจากล็อบบี้
      this.later(30000, () => { if (!who.online && !this.playing) this.remove(who); });
    } else this.toast(`${who.name} หลุด บอทเล่นแทนให้ก่อน`);
    this.sync();
    if (this.playing && current(this.game).id === who.id) this.schedule();
  }

  remove(who) {
    if (!this.members.includes(who)) return;
    this.members = this.members.filter(x => x !== who); // ในรอบที่เล่นอยู่ บอทจะเล่นมือนี้ต่อ
    if (this.game) this.toast(`${who.name} ออกจากห้อง`);
    this.sync();
    if (this.playing && current(this.game).id === who.id) this.schedule();
  }

  heartbeat() {
    const now = Date.now();
    for (const m of this.members) if (m.cid) {
      if (now - m.seen > DEAD_AFTER) { const cid = m.cid; this.net.close(cid); this.lost(cid); } else this.net.send(m.cid, { t: 'ping' });
    }
  }

  // ---- ส่งออก ----
  emit(m, msg) {
    if (m.id === this.meId) this.on(msg);
    else if (m.cid) this.net.send(m.cid, msg);
  }
  /** ข้อความเดียวกันถึงทุกคน */
  broadcast(msg) {
    if (!this.net?.shared) { for (const m of this.members) this.emit(m, msg); return; }
    this.on(msg);
    this.net.say(msg);
  }
  toast(text) { this.broadcast({ t: 'toast', text }); }
  sync() {
    const lobby = {
      t: 'lobby', code: this.code, online: this.online, mode: this.mode, opts: this.opts, host: this.meId, playing: this.playing, inGame: !!this.game,
      members: this.members.map(({ id, name, bot, online, wins }) => ({ id, name, bot, online, wins })),
    };
    if (this.net?.shared) {
      this.on({ ...lobby, you: this.meId });
      this.net.lobby(lobby, this.members, this.game);
    } else for (const m of this.members) this.emit(m, { ...lobby, you: m.id });
    this.save();
  }
  pushGame(events, only) {
    const left = Math.max(0, this.deadline - Date.now());
    if (this.net?.shared) {
      if (!only || only.id === this.meId) this.on({ t: 'game', v: viewFor(this.game, this.meId), ev: events, left });
      if (!only || only.id !== this.meId) this.net.game(this.game, events, left, this.members);
      return;
    }
    for (const m of only ? [only] : this.members) this.emit(m, { t: 'game', v: viewFor(this.game, m.id), ev: events, left });
  }

  // ---- วงจรเกม ----
  get playing() { return !!this.game && this.game.phase !== 'over'; }
  isBot(pid) { const m = this.members.find(x => x.id === pid); return !m || m.bot || !m.online; }
  later(ms, fn) { const t = setTimeout(() => { this.sideTimers.delete(t); fn(); }, ms); this.sideTimers.add(t); }

  act(who, a) {
    if (!this.game || !a || typeof a !== 'object') return;
    if (a.s !== undefined && a.s !== this.game.seq && a.type !== 'shout' && a.type !== 'catch') return;
    try {
      const mine = current(this.game).id === who.id;
      this.commit(who.id, a);
      if (mine) who.afk = 0;
    } catch (e) {
      this.emit(who, { t: 'err', text: e.message });
      if (!this.net?.shared || who.id === this.meId) this.pushGame([], who);
    }
  }

  commit(pid, a) {
    const g = this.game, seq = g.seq, vuln = g.vuln;
    const ev = apply(g, pid, a);
    if (g.phase === 'over') {
      clearTimeout(this.timer);
      const w = this.members.find(m => m.id === g.winner);
      if (w) w.wins++;
      this.deadline = 0;
      this.pushGame(ev);
      this.sync();
      return;
    }
    if (g.seq !== seq) this.schedule();
    this.pushGame(ev);
    if (g.vuln && g.vuln !== vuln) this.watchVuln(g);
    this.save();
  }

  watchVuln(g) {
    const pid = g.vuln, still = () => this.game === g && g.vuln === pid && g.phase !== 'over';
    if (this.isBot(pid) && Math.random() < 0.75) return this.later(rnd(500, 1300), () => still() && this.commit(pid, { type: 'shout' }));
    const catcher = g.players.filter(p => !p.out && p.id !== pid && this.isBot(p.id))[0];
    if (catcher && Math.random() < 0.6) this.later(rnd(2200, 2800), () => still() && this.commit(catcher.id, { type: 'catch' }));
  }

  schedule() {
    clearTimeout(this.timer);
    const g = this.game;
    if (!this.playing) return;
    const p = current(g), m = this.members.find(x => x.id === p.id), bot = this.isBot(p.id);
    const wait = bot ? (g.vuln ? rnd(3000, 3600) : rnd(1000, 1700)) : (m.afk >= 2 ? 5 : g.opts.timer) * 1000;
    this.deadline = Date.now() + wait;
    this.timer = setTimeout(() => {
      if (this.game !== g || current(g) !== p || !this.playing) return;
      if (bot && p.hand.length === 2 && !p.shouted && Math.random() < 0.5) this.commit(p.id, { type: 'shout' });
      if (!bot) m.afk++;
      this.commit(p.id, bot ? botAction(g) : autoAction(g));
    }, wait + (bot ? 0 : 400));
  }

  // ---- ปุ่มของเจ้าของห้อง ----
  start() {
    this.members = this.members.filter(m => m.bot || m.online);
    if (this.members.length < 2) return this.on({ t: 'err', text: 'ต้องมีผู้เล่นอย่างน้อย 2 คน เพิ่มบอทหรือชวนเพื่อนก่อน' });
    for (const t of this.sideTimers) clearTimeout(t);
    this.sideTimers.clear();
    for (const m of this.members) m.afk = 0;
    this.game = newGame(this.members, this.mode, this.opts);
    this.schedule();
    this.sync();
    this.pushGame([{ t: 'start' }]);
    this.save();
  }
  toLobby() {
    clearTimeout(this.timer);
    this.game = null;
    this.members = this.members.filter(m => m.bot || m.online);
    this.sync();
  }
  setMode(mode) { this.mode = mode; this.sync(); }
  setOpt(k, v) { this.opts = { ...this.opts, [k]: v }; this.sync(); }
  addBots(n) {
    for (let i = 0; i < n && this.members.length < MAX_PLAYERS; i++) {
      const used = new Set(this.members.map(x => x.name));
      const free = BOT_NAMES.filter(x => !used.has(x));
      this.addMember({ name: free[Math.floor(Math.random() * free.length)], bot: true });
    }
    this.sync();
  }
  kick(id) {
    const m = this.members.find(x => x.id === id);
    if (!m || id === this.meId) return;
    if (m.cid) { this.net.send(m.cid, { t: 'bye', why: 'เจ้าของห้องนำคุณออกจากห้อง' }); this.net.close(m.cid); }
    m.cid = null;
    this.members = this.members.filter(x => x !== m);
    this.sync();
  }

  // ---- interface ร่วมกับ GuestRoom ----
  send(a) { this.act(this.members.find(m => m.id === this.meId), a); }
  emote(e) { this.emoteFrom(this.members.find(m => m.id === this.meId), e); }
  emoteFrom(who, e) {
    const now = Date.now();
    if (!Number.isInteger(e) || now - (who.emoteAt || 0) < 700) return;
    who.emoteAt = now;
    this.broadcast({ t: 'emote', p: who.id, e });
  }
  leave() {
    clearTimeout(this.timer);
    clearInterval(this.beat);
    for (const t of this.sideTimers) clearTimeout(t);
    this.game = null;
    session.del(SAVE_KEY);
    const bye = { t: 'bye', why: 'เจ้าของห้องปิดห้องแล้ว' };
    if (this.net?.shared) this.net.say(bye);
    else for (const m of this.members) if (m.cid) this.net.send(m.cid, bye);
    const net = this.net;
    setTimeout(() => net?.destroy(), 600);
  }
}

export class GuestRoom {
  isHost = false;
  constructor(code, name, on) { this.code = code; this.name = name; this.on = on; }

  async open() {
    await this.connect();
    this.beat = setInterval(() => {
      this.net?.send({ t: 'ping' });
      if (this.net && !this.net.managed && Date.now() - this.seen > DEAD_AFTER) this.dropped();
    }, 5000);
  }
  async connect() {
    const net = await pickNet().joinNet(this.code, {
      message: m => {
        this.seen = Date.now();
        if (m?.t === 'ping') return;
        if (m?.t === 'bye') { this.leave(true); }
        this.on(m);
      },
      close: () => this.dropped(),
    });
    if (this.gone) return net.destroy();
    this.net = net;
    this.seen = Date.now();
    net.send({ t: 'hello', key: myKey(), name: this.name });
  }
  async dropped() {
    if (this.gone || this.retrying) return;
    this.retrying = true;
    this.net?.destroy();
    this.net = null;
    this.on({ t: 'link', ok: false });
    for (let i = 0; i < 20 && !this.gone; i++) {
      try {
        await this.connect();
        this.retrying = false;
        if (!this.gone) this.on({ t: 'link', ok: true });
        return;
      } catch { await new Promise(r => setTimeout(r, 2500)); }
    }
    if (!this.gone) { this.leave(true); this.on({ t: 'bye', why: 'ต่อกลับเข้าห้องไม่ได้ เจ้าของห้องอาจปิดห้องไปแล้ว' }); }
  }
  send(a) { this.net?.send({ t: 'act', a }); }
  emote(e) { this.net?.send({ t: 'emote', e }); }
  leave(silent) {
    this.gone = true;
    clearInterval(this.beat);
    const net = this.net;
    if (!silent) net?.send({ t: 'leave' });
    setTimeout(() => net?.destroy(), 300);
  }
}
