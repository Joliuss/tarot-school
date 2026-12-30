// localStorage / sessionStorage ที่ไม่ล้มแม้เบราว์เซอร์ปิดกั้น
function safe(get) {
  const mem = new Map();
  let s = null;
  try { s = get(); s.getItem('rtb'); } catch { s = null; }
  return {
    get(k) { try { return s ? s.getItem(k) : mem.get(k) ?? null; } catch { return mem.get(k) ?? null; } },
    set(k, v) { mem.set(k, v); try { s?.setItem(k, v); } catch { /* พื้นที่เต็ม: เก็บในหน่วยความจำแทน */ } },
    del(k) { mem.delete(k); try { s?.removeItem(k); } catch { /* ไม่มีอะไรให้ลบ */ } },
  };
}
export const local = safe(() => window.localStorage);
export const session = safe(() => window.sessionStorage);
