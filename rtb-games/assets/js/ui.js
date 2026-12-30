// ตัวช่วย DOM ที่ทุกหน้าจอใช้ร่วมกัน
export const $ = (s, r = document) => r.querySelector(s);
export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const icon = n => `<svg class="ui" aria-hidden="true"><use href="#u-${n}"/></svg>`;

export function show(screen) {
  if (document.body.dataset.screen === screen) return;
  document.body.dataset.screen = screen;
  scrollTo(0, 0);
}

export function toast(text, bad) {
  const box = $('#toasts');
  while (box.children.length > 2) box.firstChild.remove();
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = text;
  box.append(el);
  setTimeout(() => el.remove(), bad ? 4200 : 2600);
}

let modalDone = null;
/** เปิด dialog; ปุ่มที่มี data-v จะปิดและคืนค่านั้น, Esc / แตะนอกกรอบคืน null */
export function modal(html, { cls = '', lock = false } = {}) {
  closeModal();
  const d = $('#modal');
  d.className = cls;
  d.innerHTML = `<div class="sheet">${html}</div>`;
  d.dataset.lock = lock ? '1' : '';
  d.showModal();
  d.focus(); // ไม่ให้เบราว์เซอร์ไปโฟกัสกล่องเลื่อนหรือปุ่มแรกเอง
  return new Promise(ok => { modalDone = ok; });
}
export function closeModal(v = null) {
  const d = $('#modal'), done = modalDone;
  modalDone = null;
  if (d.open) d.close();
  done?.(v);
}
$('#modal').addEventListener('click', e => {
  const b = e.target.closest('[data-v]');
  if (b) closeModal(b.dataset.v);
  else if (e.target === e.currentTarget && !e.currentTarget.dataset.lock) closeModal();
});
$('#modal').addEventListener('cancel', e => {
  e.preventDefault();
  if (!e.currentTarget.dataset.lock) closeModal();
});
