// ลายการ์ด RTB GAMES CARD — วาดด้วย SVG ทั้งหมด (defs อยู่ใน index.html)
export const INK = '#14213a', PAPER = '#fff6e0';
export const SUIT = {
  r: { name: 'แดง', shape: 'เพชร', hex: '#e8432f', dark: '#b22a1b' },
  y: { name: 'เหลือง', shape: 'ตะวัน', hex: '#f2a916', dark: '#b36f00' },
  g: { name: 'เขียว', shape: 'โคลเวอร์', hex: '#149c68', dark: '#0b6b46' },
  b: { name: 'น้ำเงิน', shape: 'เหรียญ', hex: '#2a68dc', dark: '#17439c' },
};
export const KIND = {
  skip: 'ข้าม', rev: 'กลับทิศ', d2: '+2', d4: '+4', skipall: 'ข้ามทุกคน', all: 'ทิ้งทั้งสี',
  wild: 'เปลี่ยนสี', wd4: 'เปลี่ยนสี +4', wrd4: 'กลับทิศ +4', wd6: 'เปลี่ยนสี +6', wd10: 'เปลี่ยนสี +10', roul: 'รูเล็ตสี',
};
export const cardName = c => (c.c === 'w' ? KIND[c.k] : `${SUIT[c.c].name} ${KIND[c.k] || c.k}`);

const NUM = { d2: '+2', d4: '+4', wd4: '+4', wrd4: '+4', wd6: '+6', wd10: '+10' };
const ICON = { skip: 'i-skip', rev: 'i-rev', skipall: 'i-skipall', all: 'i-all', roul: 'i-roul', wrd4: 'i-rev' };

const big = (t, fill, y = 91) => {
  const size = t.length > 2 ? 30 : t.length > 1 ? 39 : 50;
  const yy = y - (50 - size) * 0.36;
  const under = t === '6' || t === '9' ? `<rect x="38" y="${yy + 4}" width="24" height="4" rx="2" fill="${INK}"/>` : '';
  return `<g class="num" font-size="${size}" text-anchor="middle"><text x="52.5" y="${yy + 2.5}" fill="${INK}">${t}</text><text x="50" y="${yy}" fill="${fill}" stroke="${INK}" stroke-width="1.6">${t}</text></g>${under}`;
};
const corner = (c, col) => {
  const t = NUM[c.k] || (c.k.length === 1 ? c.k : '');
  const one = t
    ? `<text class="num" x="11" y="24" font-size="${t.length > 2 ? 11 : 15}" fill="${PAPER}">${t}</text>`
    : `<use href="#${ICON[c.k] || 'i-wild'}" x="10" y="10" width="16" height="16" color="${PAPER}"/>`;
  const s = c.c === 'w' ? '' : `<use href="#s-${c.c}" x="11" y="28" width="11" height="11" color="${PAPER}"/>`;
  return `<g>${one}${s}</g><g transform="rotate(180 50 75)">${one}${s}</g>`;
};

const cache = new Map();
export function cardSVG(c) {
  const key = c.c + c.k;
  if (cache.has(key)) return cache.get(key);
  let body;
  if (c.c === 'w') {
    const icon = c.k === 'wild' || c.k === 'roul';
    body = `<rect x="5" y="5" width="90" height="140" rx="8" fill="${INK}"/>
      <g clip-path="url(#cp)"><use href="#rays" color="#fff" opacity=".07"/></g>
      <use href="#${c.k === 'roul' ? 'wheel8' : 'wheel4'}" x="13" y="38" width="74" height="74"/>
      ${icon ? '' : `<circle cx="50" cy="75" r="24" fill="${PAPER}" stroke="${INK}" stroke-width="3"/>`}
      ${c.k === 'wrd4' ? `<use href="#i-rev" x="37" y="54" width="26" height="15" color="${INK}"/>` : ''}
      ${icon ? '' : big(NUM[c.k], c.k === 'wd10' ? SUIT.r.hex : PAPER, c.k === 'wrd4' ? 96 : 91)}`;
  } else {
    const u = SUIT[c.c], t = NUM[c.k] || (c.k.length === 1 ? c.k : '');
    body = `<rect x="5" y="5" width="90" height="140" rx="8" fill="${u.hex}"/>
      <g clip-path="url(#cp)"><use href="#rays" color="#fff" opacity=".13"/></g>
      <use href="#s-${c.c}" x="10" y="37" width="82" height="82" color="${u.dark}"/>
      <use href="#s-${c.c}" x="9" y="34" width="82" height="82" color="${PAPER}"/>
      ${t ? big(t, u.hex, 92) : `<use href="#${ICON[c.k]}" x="25" y="50" width="50" height="50" color="${INK}"/>`}`;
  }
  const svg = `<svg viewBox="0 0 100 150" aria-hidden="true"><rect width="100" height="150" rx="12" fill="${PAPER}"/>${body}${corner(c)}<text x="50" y="138.5" text-anchor="middle" class="micro">RTB GAMES CARD</text></svg>`;
  cache.set(key, svg);
  return svg;
}

export const BACK = `<svg viewBox="0 0 100 150" aria-hidden="true"><rect width="100" height="150" rx="12" fill="${PAPER}"/><rect x="5" y="5" width="90" height="140" rx="8" fill="${INK}"/><g clip-path="url(#cp)"><use href="#rays" color="#f2a916" opacity=".22"/></g><g transform="rotate(-12 50 75)"><rect x="13" y="51" width="74" height="50" rx="9" fill="#e8432f"/><rect x="13" y="48" width="74" height="50" rx="9" fill="${PAPER}"/><text class="num" x="50" y="76" text-anchor="middle" font-size="24" fill="#e8432f">RTB</text><text class="num" x="50" y="90" text-anchor="middle" font-size="8.4" fill="${INK}">GAMES CARD</text></g><g opacity=".95"><use href="#s-r" x="12" y="12" width="12" height="12" color="#e8432f"/><use href="#s-y" x="76" y="12" width="12" height="12" color="#f2a916"/><use href="#s-g" x="12" y="126" width="12" height="12" color="#149c68"/><use href="#s-b" x="76" y="126" width="12" height="12" color="#2a68dc"/></g></svg>`;
