// WebRTC ผ่าน PeerJS: เครื่องเจ้าของห้องเป็นศูนย์กลาง ผู้เล่นทุกคนต่อเข้าหา host โดยตรง
const PREFIX = 'rtbgames-clash-';

function loadPeer() {
  if (window.Peer) return Promise.resolve();
  return new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/peerjs.min.js', import.meta.url);
    s.onload = ok;
    s.onerror = () => fail(new Error('โหลดระบบออนไลน์ไม่สำเร็จ'));
    document.head.append(s);
  });
}

// ค่าเริ่มต้นใช้ broker สาธารณะของ PeerJS; ตั้งของตัวเองได้ใน window.RTB_PEER (index.html)
const peerOptions = () => ({ debug: 0, ...(window.RTB_PEER || {}) });

function openPeer(id) {
  return new Promise((ok, fail) => {
    const peer = id ? new window.Peer(id, peerOptions()) : new window.Peer(peerOptions());
    const t = setTimeout(() => { peer.destroy(); fail(Object.assign(new Error('เซิร์ฟเวอร์จับคู่ห้องไม่ตอบสนอง'), { type: 'timeout' })); }, 12000);
    peer.once('open', () => { clearTimeout(t); ok(peer); });
    peer.once('error', e => { clearTimeout(t); peer.destroy(); fail(e); });
  });
}

export async function hostNet(code, on) {
  await loadPeer();
  const peer = await openPeer(PREFIX + code);
  const conns = new Map();
  let seq = 0, dead = false;
  peer.on('error', () => {}); // error ของแต่ละสายจัดการที่ close
  peer.on('disconnected', () => { if (!dead) setTimeout(() => { if (!dead && !peer.destroyed) peer.reconnect(); }, 2000); });
  peer.on('connection', conn => {
    const cid = ++seq;
    conns.set(cid, conn);
    const drop = () => { if (conns.delete(cid)) on.close(cid); };
    conn.on('data', m => { if (conns.has(cid) && m && typeof m === 'object') on.message(cid, m); });
    conn.on('close', drop);
    conn.on('error', drop);
  });
  return {
    send(cid, m) { const c = conns.get(cid); if (c?.open) c.send(m); },
    close(cid) { const c = conns.get(cid); conns.delete(cid); setTimeout(() => c?.close(), 300); },
    destroy() { dead = true; peer.destroy(); },
  };
}

export async function joinNet(code, on) {
  await loadPeer();
  const peer = await openPeer();
  return new Promise((ok, fail) => {
    const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    let opened = false, ended = false;
    const end = err => {
      if (ended) return;
      ended = true;
      clearTimeout(t);
      peer.destroy();
      opened ? on.close() : fail(err);
    };
    const t = setTimeout(() => end(Object.assign(new Error('เชื่อมต่อห้องไม่สำเร็จ ลองเปลี่ยน Wi‑Fi หรือเน็ตมือถือ'), { type: 'timeout' })), 15000);
    peer.on('error', e => { if (!opened || e.type === 'webrtc') end(e); });
    conn.on('open', () => {
      opened = true;
      clearTimeout(t);
      ok({ send: m => { if (conn.open) conn.send(m); }, destroy: () => { ended = true; peer.destroy(); } });
    });
    conn.on('data', m => on.message(m));
    conn.on('close', () => end(new Error('ห้องปิดการเชื่อมต่อ')));
    conn.on('error', end);
  });
}

export function netError(e) {
  return {
    'peer-unavailable': 'ไม่พบห้องนี้ ตรวจรหัสห้องอีกครั้ง หรือห้องอาจปิดไปแล้ว',
    'unavailable-id': 'รหัสห้องนี้ถูกใช้อยู่ ลองสร้างใหม่อีกครั้ง',
    'browser-incompatible': 'เบราว์เซอร์นี้ไม่รองรับการเล่นออนไลน์ ลองใช้ Chrome หรือ Safari รุ่นใหม่',
    network: 'ต่อเซิร์ฟเวอร์จับคู่ห้องไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่',
    'server-error': 'เซิร์ฟเวอร์จับคู่ห้องมีปัญหา ลองใหม่อีกครั้ง',
  }[e?.type] || e?.message || 'เชื่อมต่อไม่สำเร็จ';
}
