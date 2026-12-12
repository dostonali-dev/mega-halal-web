// Skaner kodini tozalash.
// Ba'zi skanerlar (ayniqsa COM portli / RS-232) kod oldiga shtrix-kod turini
// bildiruvchi belgi qo'shadi: "F8801166398244" (F = EAN-13), "A..." (UPC),
// yoki AIM standartidagi "]E0…". Shuningdek boshqaruv belgilari (STX/ETX) ham kelishi mumkin.
// Avval kod qanday bo'lsa shunday qidiriladi; topilmasa — shu tozalangan varianti.
export function cleanScan(raw: string): string {
  let c = raw.replace(/[\x00-\x1f\x7f]/g, "").trim();
  c = c.replace(/^\][A-Za-z][0-9A-Za-z]/, ""); // AIM: ]E0, ]C1 ...
  const m = c.match(/^[A-Za-z]{1,2}(\d{6,})$/); // F8801…, A0123…
  if (m) c = m[1];
  return c;
}

// Kodni map ichidan topish: asl ko'rinishi, keyin tozalangani
export function lookupScan<T>(map: Map<string, T>, raw: string): { item: T | undefined; code: string } {
  const code = raw.trim();
  const direct = map.get(code);
  if (direct) return { item: direct, code };
  const clean = cleanScan(code);
  return { item: clean !== code ? map.get(clean) : undefined, code: clean };
}
