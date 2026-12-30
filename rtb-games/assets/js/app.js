import { $, esc, icon, show, toast, modal, closeModal } from './ui.js';
import { cardSVG, BACK } from './clash/cards.js';
import { Table } from './clash/table.js';
import { HostRoom, GuestRoom, savedHost, cleanCode, cleanName } from './clash/room.js';
import { MAX_PLAYERS } from './clash/engine.js';
import { netError } from './net.js';
import { onClaude, watchRooms } from './net-claude.js';
import { local, session } from './store.js';
import { sfx, isMuted, toggleMute } from './sound.js';

// เพิ่มเกมใหม่: ใส่รายการที่นี่ แล้วชี้ open ไปหน้าจอของเกมนั้น
const GAMES = [
  { id: 'clash', name: 'RTB Clash', text: 'การ์ดจับคู่สีและตัวเลข ใครหมดมือก่อนชนะ', meta: '2–30 คน', cards: [{ c: 'b', k: '7' }, { c: 'w', k: 'wd4' }, { c: 'r', k: 'skip' }], open: () => show('menu') },
];
const MODES = {
  classic: { name: 'Classic', text: 'กติกาต้นตำรับ เล่นง่าย จบไว', points: ['ลงสีหรือเลขเดียวกัน', 'จั่วทีละใบ', 'หมดมือก่อนชนะ'], cards: [{ c: 'y', k: '5' }, { c: 'g', k: 'rev' }, { c: 'w', k: 'wild' }] },
  nomercy: { name: 'No Mercy', text: 'โหดสุดทาง ไม่มีคำว่าปรานี', points: ['ซ้อน +2 ถึง +10 ได้ไม่จำกัด', 'จั่วจนกว่าจะลงได้', 'ถือครบ 25 ใบ ตกรอบ'], cards: [{ c: 'r', k: 'd4' }, { c: 'w', k: 'wd10' }, { c: 'b', k: 'all' }] },
};

let room = null, lobby = null, mode = local.get('rtb.mode') === 'nomercy' ? 'nomercy' : 'classic';
const table = new Table(() => room);
const nameInput = $('#name');
nameInput.value = local.get('rtb.name') || '';

// ---------- หน้าแรก ----------
$('#hero-cards').innerHTML = [{ c: 'g', k: '3' }, { c: 'y', k: 'skip' }, { c: 'w', k: 'wd10' }, { c: 'r', k: '8' }, { c: 'b', k: 'd2' }]
  .map((c, i) => `<div style="--i:${i - 2}">${cardSVG(c)}</div>`).join('');
$('#games').innerHTML = GAMES.map(g => `<button class="game" data-game="${g.id}">
  <span class="mini">${g.cards.map((c, i) => `<i style="--i:${i - 1}">${cardSVG(c)}</i>`).join('')}</span>
  <span class="game-t"><b>${g.name}</b><span>${g.text}</span><small>${g.meta}</small></span></button>`).join('')
  + `<div class="game soon"><span class="mini"><i style="--i:0">${BACK}</i></span><span class="game-t"><b>เกมต่อไป</b><span>กำลังออกแบบอยู่</span></span></div>`;

function needName() {
  const n = cleanName(nameInput.value);
  if (n) { local.set('rtb.name', n); nameInput.value = n; $('#name-err').textContent = ''; return n; }
  show('home');
  $('#name-err').textContent = 'ใส่ชื่อก่อนเข้าเล่น';
  nameInput.focus();
  return null;
}
nameInput.addEventListener('input', () => { $('#name-err').textContent = ''; local.set('rtb.name', nameInput.value); });
nameInput.addEventListener('keydown', e => { if (e.key === 'Enter' && needName()) { nameInput.blur(); enter(); } });

/** หลังใส่ชื่อ: ถ้ามาจากลิงก์ชวนให้เข้าห้องเลย */
function enter() {
  const code = codeFromURL();
  if (code) join(code); else GAMES[0].open();
}
const codeFromURL = () => cleanCode(location.hash.match(/^#r-(\w{5})$/)?.[1]);
const setURL = code => { if (codeFromURL() !== code) location.replace(code ? '#r-' + code : '#'); };

// ---------- โหมด ----------
function modeCards(sel, disabled) {
  return Object.entries(MODES).map(([k, m]) => `<button class="mode ${k}" role="radio" aria-checked="${k === sel}" data-mode-pick="${k}" ${disabled ? 'disabled' : ''}>
    <span class="mini">${m.cards.map((c, i) => `<i style="--i:${i - 1}">${cardSVG(c)}</i>`).join('')}</span>
    <span class="mode-t"><b>${m.name}</b><span>${m.text}</span><span class="pts">${m.points.map(p => `<span>${p}</span>`).join('')}</span></span></button>`).join('');
}
function pickMode(m) {
  sfx('tap');
  if (document.body.dataset.screen === 'lobby') { if (room?.isHost) room.setMode(m); return; }
  mode = m;
  local.set('rtb.mode', m);
  document.body.dataset.mode = m;
  $('#menu-modes').innerHTML = modeCards(m);
  $(`#menu-modes [data-mode-pick="${m}"]`).focus({ preventScroll: true });
}
$('#menu-modes').innerHTML = modeCards(mode);
document.body.dataset.mode = mode;

// ---------- เข้า / สร้างห้อง ----------
let busy = false;
async function connect(make, text) {
  if (busy) return;
  busy = true;
  modal(`<div class="loading"><div class="spin">${BACK}</div><h2>${text}</h2></div>`, { lock: true });
  let r;
  try {
    r = make();
    room = r;
    await r.open(true);
    closeModal();
  } catch (e) {
    closeModal();
    r?.leave(true);
    room = null;
    toast(netError(e), true);
    show('menu');
    return false;
  } finally { busy = false; }
  return true;
}
function create() {
  const n = needName();
  if (!n) return;
  connect(() => { const r = new HostRoom(n, onMsg); r.mode = mode; return r; }, 'กำลังเปิดห้อง…');
}
async function solo() {
  const n = needName();
  if (!n) return;
  room = new HostRoom(n, onMsg);
  room.mode = mode;
  await room.open(false);
  room.addBots(3);
}
function join(code) {
  code = cleanCode(code);
  if (code.length !== 5) { toast('รหัสห้องมี 5 ตัว', true); $('#code').focus(); return; }
  const n = needName();
  if (!n) { setURL(code); toast(`ใส่ชื่อแล้วกด Enter หรือเลือกเกมเพื่อเข้าห้อง ${code}`); return; }
  session.set('rtb.joined', code);
  connect(() => new GuestRoom(code, n, onMsg), `กำลังเข้าห้อง ${code}…`);
}
function leaveNow() {
  room?.leave();
  room = lobby = null;
  session.del('rtb.joined');
  setURL('');
  table.reset();
  closeModal();
  document.body.dataset.mode = mode;
  delete document.body.dataset.colour;
  show('menu');
}
async function leave() {
  const warn = room?.isHost && room.online ? 'คุณเป็นเจ้าของห้อง ถ้าออก ห้องจะปิดและทุกคนจะหลุด' : 'ถ้าอยู่กลางรอบ บอทจะเล่นมือของคุณต่อ';
  const v = await modal(`<h2>ออกจากห้องไหม</h2><p>${warn}</p><div class="row"><button class="btn paper" data-v="">อยู่ต่อ</button><button class="btn red" data-v="1">ออกจากห้อง</button></div>`);
  if (v) leaveNow();
}

// ---------- ข้อความจากห้อง ----------
function onMsg(m) {
  switch (m.t) {
    case 'lobby':
      lobby = m;
      if (m.online) setURL(m.code);
      if (!m.inGame) {
        if (document.body.dataset.screen === 'table') { table.reset(); closeModal(); }
        show('lobby');
      }
      renderLobby();
      if (table.v) { table.members = m.members; table.renderSeats(); }
      break;
    case 'game':
      show('table');
      table.update(m.v, m.ev, m.left, lobby?.members);
      break;
    case 'emote': table.showEmote(m.p, m.e); break;
    case 'toast': toast(m.text); break;
    case 'err': toast(m.text, true); break;
    case 'link': table.link(m.ok); break;
    case 'bye': room = null; leaveNow(); toast(m.why, true); break;
  }
}

// ---------- ล็อบบี้ ----------
const inviteURL = () => (onClaude() && window.RTB_SHARE_URL || location.origin + location.pathname) + '#r-' + lobby.code;
function renderLobby() {
  const { members, host, you, opts } = lobby, isHost = room?.isHost;
  if (document.body.dataset.screen === 'lobby') document.body.dataset.mode = lobby.mode;
  $('#ticket').innerHTML = lobby.online
    ? `<small>รหัสห้อง</small><strong>${esc(lobby.code)}</strong><button class="btn gold sm" data-do="invite">${icon('link')}${onClaude() ? 'คัดลอกลิงก์ชวน' : 'ส่งลิงก์ชวนเพื่อน'}</button>${onClaude() ? '<span class="hint">เพื่อนต้องได้รับแชร์หน้านี้ก่อน กดปุ่มแชร์ที่มุมบน</span>' : ''}`
    : '<small>ห้องส่วนตัว</small><strong class="th">เล่นกับบอท</strong><span>เล่นคนเดียวได้แม้ไม่มีเน็ต</span>';
  $('#lobby-modes').innerHTML = modeCards(lobby.mode, !isHost);
  const seg = (k, label, list, dis) => `<div class="opt"><span>${label}</span><div class="seg" role="group" aria-label="${label}">${list.map(([v, t]) => `<button data-opt="${k}" data-val="${v}" aria-pressed="${opts[k] === v}" ${!isHost || dis ? 'disabled' : ''}>${t}</button>`).join('')}</div></div>`;
  $('#lobby-opts').innerHTML = seg('timer', 'เวลาต่อตา', [[10, '10 วิ'], [20, '20 วิ'], [40, '40 วิ']])
    + seg('hand', 'การ์ดเริ่มต้น', [[5, '5 ใบ'], [7, '7 ใบ'], [10, '10 ใบ']])
    + (lobby.mode === 'classic' ? seg('stack', 'ซ้อน +2 / +4', [[false, 'ปิด'], [true, 'เปิด']]) : '');
  $('#count').textContent = `${members.length}/${MAX_PLAYERS}`;
  $('#bot-btns').innerHTML = isHost ? `<button class="btn paper sm" data-bots="1" ${members.length >= MAX_PLAYERS ? 'disabled' : ''}>เพิ่มบอท</button><button class="btn paper sm" data-bots="5" ${members.length >= MAX_PLAYERS ? 'disabled' : ''}>เพิ่ม 5</button>` : '';
  const ul = $('#people'), old = new Set([...ul.children].map(x => x.dataset.id));
  ul.innerHTML = members.map(m => `<li data-id="${m.id}" class="${old.has(m.id) ? '' : 'new'} ${m.online || m.bot ? '' : 'away'}">
    <span class="who">${m.id === host ? icon('crown') : m.bot ? icon('bot') : ''}<b>${esc(m.name)}</b>${m.id === you ? '<em>คุณ</em>' : ''}</span>
    ${m.wins ? `<small>ชนะ ${m.wins}</small>` : ''}
    ${isHost && m.id !== you ? `<button class="x" data-kick="${m.id}" aria-label="นำ ${esc(m.name)} ออก">${icon('x')}</button>` : ''}</li>`).join('');
  $('#lobby-cta').innerHTML = isHost
    ? `<button class="btn gold big" data-do="start" ${members.length < 2 ? 'disabled' : ''}>${members.length < 2 ? 'รอผู้เล่นอีก 1 คน' : `เริ่มเกม ${members.length} คน`}</button>`
    : `<p>${lobby.playing ? 'รอบนี้เริ่มไปแล้ว รอรอบถัดไป' : 'รอเจ้าของห้องกดเริ่มเกม'}</p>`;
}
async function invite() {
  const url = inviteURL(), text = `มาเล่น RTB Clash กัน รหัสห้อง ${lobby.code}`;
  if (!onClaude() && navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'RTB GAMES', text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(onClaude() ? `${text}\n${url}` : url); toast('คัดลอกลิงก์แล้ว ส่งให้เพื่อนได้เลย'); } catch { modal(`<h2>ลิงก์ชวนเพื่อน</h2><p class="url">${esc(url)}</p><div class="row"><button class="btn paper" data-v="1">ปิด</button></div>`); }
}

// ---------- จบรอบ ----------
table.onOver = async () => {
  const { v } = table;
  if (!v || v.phase !== 'over') return;
  const rank = [...v.players].sort((a, b) => (b.id === v.winner) - (a.id === v.winner) || a.out - b.out || a.n - b.n);
  const wins = id => lobby?.members.find(m => m.id === id)?.wins || 0;
  const me = v.winner === v.you;
  const html = `<div class="win-card">${cardSVG(v.top.at(-1))}</div><h2>${me ? 'คุณชนะรอบนี้!' : `${esc(rank[0].name)} ชนะรอบนี้`}</h2>
    <ol class="rank">${rank.map(p => `<li class="${p.id === v.you ? 'you' : ''}"><b>${esc(p.name)}</b><span>${p.id === v.winner ? 'ชนะ' : p.out ? 'ตกรอบ' : `เหลือ ${p.n} ใบ`}</span><small>รวม ${wins(p.id)}</small></li>`).join('')}</ol>
    ${room?.isHost ? '<div class="row"><button class="btn paper" data-v="lobby">กลับล็อบบี้</button><button class="btn gold" data-v="again">เล่นอีกรอบ</button></div>' : '<p>รอเจ้าของห้องเริ่มรอบใหม่</p><div class="row"><button class="btn paper" data-do="leave">ออกจากห้อง</button></div>'}`;
  const a = await modal(html, { cls: 'result', lock: true });
  if (a === 'again') room?.start();
  else if (a === 'lobby') room?.toLobby();
};

function rules() {
  const li = a => a.map(([c, t]) => `<li><span>${cardSVG(c)}</span><p>${t}</p></li>`).join('');
  modal(`<h2>กติกา</h2><div class="rules">
    <p>ผลัดกันลงการ์ดที่ <b>สีเดียวกัน</b> หรือ <b>เลข/สัญลักษณ์เดียวกัน</b> กับใบกลางโต๊ะ ไม่มีก็จั่ว ใครหมดมือก่อนชนะ</p>
    <p>ก่อนเหลือใบเดียวต้องกด <b>RTB!</b> ถ้าลืม เพื่อนกด <b>จับ!</b> ได้ก่อนคนถัดไปเล่น คุณจะโดน +2</p>
    <h3>การ์ดพิเศษ</h3><ul>${li([
    [{ c: 'r', k: 'skip' }, 'ข้ามคนถัดไป'], [{ c: 'y', k: 'rev' }, 'กลับทิศการเล่น ถ้าเหลือ 2 คนได้เล่นต่อ'],
    [{ c: 'g', k: 'd2' }, 'คนถัดไปจั่ว 2 ใบและเสียตา'], [{ c: 'w', k: 'wild' }, 'ลงได้เสมอ แล้วเลือกสีใหม่'], [{ c: 'w', k: 'wd4' }, 'เลือกสี และคนถัดไปจั่ว 4 ใบ']])}</ul>
    <h3>เพิ่มใน No Mercy</h3><p>โดนการ์ดบวก ซ้อนต่อได้ด้วยใบที่บวก<b>เท่ากันหรือมากกว่า</b> คนที่ซ้อนไม่ได้รับไปทั้งหมด ไม่มีใบลงต้องจั่วจนกว่าจะลงได้ และถือครบ <b>25 ใบ</b> ตกรอบทันที</p><ul>${li([
    [{ c: 'b', k: 'all' }, 'ทิ้งการ์ดสีนี้ทั้งหมดในมือ'], [{ c: 'r', k: 'skipall' }, 'ข้ามทุกคน คุณได้เล่นอีกตา'], [{ c: 'y', k: '7' }, 'เลข 7 สลับมือกับใครก็ได้'], [{ c: 'g', k: '0' }, 'เลข 0 ทุกคนส่งมือให้คนถัดไป'],
    [{ c: 'w', k: 'wrd4' }, 'กลับทิศ แล้วคนถัดไปโดน +4'], [{ c: 'w', k: 'wd6' }, 'เลือกสี และ +6'], [{ c: 'w', k: 'wd10' }, 'เลือกสี และ +10'], [{ c: 'w', k: 'roul' }, 'คนถัดไปเลือกสี แล้วจั่วจนกว่าจะเจอสีนั้น']])}</ul></div>
    <div class="row"><button class="btn gold" data-v="1">เข้าใจแล้ว</button></div>`, { cls: 'wide' });
}

// ---------- ปุ่มทั้งหมด ----------
const DO = {
  home: () => show('home'), create, solo, leave, invite, rules,
  start: () => { closeModal(); room.start(); },
  mute: () => { paintMute(toggleMute()); },
};
function paintMute(m = isMuted()) { document.querySelectorAll('[data-do=mute] use').forEach(u => u.setAttribute('href', m ? '#u-mute' : '#u-sound')); }
paintMute();
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (b.classList.contains('btn')) sfx('tap');
  if (d.do) DO[d.do]();
  else if (d.game) { if (needName()) { if (codeFromURL() && !room) join(codeFromURL()); else GAMES.find(g => g.id === d.game).open(); } } else if (d.modePick) pickMode(d.modePick);
  else if (d.opt) room.setOpt(d.opt, JSON.parse(d.val));
  else if (d.bots) room.addBots(+d.bots);
  else if (d.kick) room.kick(d.kick);
  else if (d.join) join(d.join);
});
$('#join-form').addEventListener('submit', e => { e.preventDefault(); join($('#code').value); });
$('#code').addEventListener('input', e => { e.target.value = cleanCode(e.target.value); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) document.title = 'RTB GAMES'; });
addEventListener('beforeunload', e => { if (room?.online && lobby?.playing) e.preventDefault(); });

// ---------- ห้องที่เปิดอยู่ (เฉพาะบนเว็บ Claude) ----------
if (onClaude()) {
  watchRooms(list => {
    $('#open-rooms').hidden = !list.length;
    $('#open-list').innerHTML = list.map(r => `<li><button data-join="${esc(cleanCode(r.code))}"><b>ห้องของ ${esc(cleanName(r.name) || 'เพื่อน')}</b><span>${MODES[r.mode].name} · ${Math.min(MAX_PLAYERS, r.count)} คน${r.playing ? ' · กำลังเล่น' : ''}</span></button></li>`).join('');
  });
}

// ---------- กลับเข้าห้องหลังรีเฟรช ----------
(async function boot() {
  const saved = savedHost(), code = codeFromURL();
  if (saved && (!code || code === saved.data.code)) {
    if (!saved.online) { room = new HostRoom('', onMsg, saved); await room.open(false); return; }
    // รหัสเดิมอาจยังค้างที่ broker สักครู่หลังรีเฟรช
    modal(`<div class="loading"><div class="spin">${BACK}</div><h2>กำลังเปิดห้องเดิม…</h2></div>`, { lock: true });
    for (let i = 0; i < 8; i++) {
      const r = new HostRoom('', onMsg, saved);
      room = r;
      try { await r.open(true, true); if (lobby?.playing || $('#modal .loading')) closeModal(); return; } catch (e) {
        if (e.type !== 'unavailable-id') break;
        await new Promise(ok => setTimeout(ok, 2500));
      }
    }
    room?.leave(); room = null;
    closeModal();
    toast('เปิดห้องเดิมไม่สำเร็จ สร้างห้องใหม่ได้เลย', true);
    setURL('');
    return;
  }
  if (code) {
    $('#code').value = code;
    if (nameInput.value && session.get('rtb.joined') === code) join(code);
    else { nameInput.focus(); toast(`เพื่อนชวนเข้าห้อง ${code} ใส่ชื่อแล้วกดเลือกเกม`); }
  }
})();
