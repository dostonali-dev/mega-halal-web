"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { ImportedRow, ScaleItem, downloadClworksFile, fetchScaleData, findScaleItem, parseFormats, parseScaleCode, readClworksFile } from "@/lib/scale";

const won = (v: number) => "₩" + Math.round(Number(v) || 0).toLocaleString("en-US");
const SCALE_HINTS: [RegExp, string][] = [
  [/go.?sht|meat|고기/i, "gosht"],
  [/sabzavot|meva|야채|채소/i, "sabzavot"],
  [/kassa|pos|계산/i, "kassa"],
];

type Preview = {
  scale: string;
  fileName: string;
  rows: ImportedRow[];
  added: ImportedRow[];
  changed: { row: ImportedRow; old: ScaleItem }[];
  removed: ScaleItem[];
  dups: string[];
};

// Tarozi (CAS CL5500) mahsulotlari: PLU ro'yxati, CL-Works Excel'dan yuklash va qaytarish, shtrix-kod formati
export default function ScalePage() {
  const [items, setItems] = useState<ScaleItem[]>([]);
  const [ready, setReady] = useState(true);
  const [formats, setFormats] = useState("");
  const [savedFormats, setSavedFormats] = useState("");
  const [tab, setTab] = useState<string>("");
  const [q, setQ] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState("");
  const [toast, setToast] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const d = await fetchScaleData();
    setItems(d.items);
    setReady(d.ready);
    setFormats(d.formats);
    setSavedFormats(d.formats);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const flash = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(""), 2500);
  };

  const scales = useMemo(() => [...new Set(items.map((i) => i.scale))].sort(), [items]);
  const current = tab || scales[0] || "";

  // Bir xil PLU boshqa tarozida boshqa nom bilan turgan bo'lsa — ogohlantirish
  const conflicts = useMemo(() => {
    const m = new Map<number, ScaleItem[]>();
    items.filter((i) => i.is_active).forEach((i) => m.set(i.plu, [...(m.get(i.plu) || []), i]));
    const out = new Map<number, string>();
    m.forEach((list, plu) => {
      const names = new Set(list.map((x) => x.name.toLowerCase().replace(/\s+/g, " ").trim()));
      if (names.size > 1) out.set(plu, list.map((x) => `${x.scale}: ${x.name}`).join(" · "));
    });
    return out;
  }, [items]);

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = items.filter(
    (i) => i.scale === current && (showInactive || i.is_active) && words.every((w) => `${i.plu} ${i.name} ${i.origin || ""}`.toLowerCase().includes(w))
  );

  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const all = await readClworksFile(f);
      // Faylda bir xil PLU ikki marta bo'lsa — oxirgisi olinadi
      const byPlu = new Map<number, ImportedRow>();
      const dups: string[] = [];
      all.forEach((r) => {
        if (byPlu.has(r.plu)) dups.push(`${r.plu} ${r.name}`);
        byPlu.set(r.plu, r);
      });
      const rows = [...byPlu.values()];
      if (!rows.length) return alert("Faylda tarozi mahsulotlari topilmadi. CL-Works'dan chiqarilgan PLU faylini tanlang.");
      const guess = SCALE_HINTS.find(([re]) => re.test(f.name))?.[1] || current || "kassa";
      setPreview(buildPreview(guess, f.name, rows, dups));
    } catch (e) {
      alert("Faylni o'qib bo'lmadi: " + (e as Error).message);
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const buildPreview = (scale: string, fileName: string, rows: ImportedRow[], dups: string[] = []): Preview => {
    const mine = new Map(items.filter((i) => i.scale === scale).map((i) => [i.plu, i]));
    const inFile = new Set(rows.map((r) => r.plu));
    const added: ImportedRow[] = [];
    const changed: { row: ImportedRow; old: ScaleItem }[] = [];
    rows.forEach((r) => {
      const old = mine.get(r.plu);
      if (!old) added.push(r);
      else if (old.name !== r.name || Number(old.price) !== r.price || (old.origin || null) !== r.origin || !old.is_active) changed.push({ row: r, old });
    });
    const removed = [...mine.values()].filter((i) => i.is_active && !inFile.has(i.plu));
    return { scale, fileName, rows, added, changed, removed, dups };
  };

  const applyImport = async () => {
    if (!preview) return;
    const scale = preview.scale.trim().toLowerCase();
    if (!scale) return;
    setBusy(true);
    const now = new Date().toISOString();
    const upserts = preview.rows.map((r) => ({ scale, plu: r.plu, name: r.name, origin: r.origin, price: r.price, raw: r.raw, is_active: true, updated_at: now }));
    for (let i = 0; i < upserts.length; i += 500) {
      const { error } = await supabase.from("scale_items").upsert(upserts.slice(i, i + 500), { onConflict: "scale,plu" });
      if (error) {
        setBusy(false);
        return alert("Saqlanmadi: " + error.message);
      }
    }
    if (preview.removed.length) {
      await supabase
        .from("scale_items")
        .update({ is_active: false, updated_at: now })
        .in(
          "id",
          preview.removed.map((r) => r.id)
        );
    }
    setBusy(false);
    setPreview(null);
    setTab(scale);
    await load();
    flash(`✓ "${scale}" tarozisi yangilandi`);
  };

  const patch = async (it: ScaleItem, p: Partial<ScaleItem>) => {
    setItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, ...p } : x)));
    const { error } = await supabase
      .from("scale_items")
      .update({ ...p, updated_at: new Date().toISOString() })
      .eq("id", it.id);
    if (error) alert("Saqlanmadi: " + error.message);
  };

  const addItem = async () => {
    const plu = Number(prompt("PLU raqami (tarozidagi raqam):") || "");
    if (!plu) return;
    if (items.some((i) => i.scale === current && i.plu === plu)) return alert(`${plu} raqami bu tarozida allaqachon bor`);
    const name = (prompt("Nomi:") || "").trim();
    if (!name) return;
    const { error } = await supabase.from("scale_items").insert({ scale: current || "kassa", plu, name, price: 0 });
    if (error) return alert(error.message);
    load();
  };

  const saveFormats = async () => {
    const { error } = await supabase.from("pos_settings").update({ scale_formats: formats.trim() || null }).eq("id", 1);
    if (error) return alert("Saqlanmadi: " + error.message);
    setSavedFormats(formats);
    flash("✓ Format saqlandi — kassa sahifasini yangilang (F5)");
  };

  const testResult = useMemo(() => {
    if (!test.trim()) return null;
    const p = parseScaleCode(test, parseFormats(formats));
    if (!p) return { ok: false, text: "Hech bir formatga mos kelmadi" };
    const it = findScaleItem(items, p);
    return {
      ok: !!it,
      text: `PLU ${p.plu}${p.price != null ? ` · narx ${won(p.price)}` : ""}${p.weight != null ? ` · ${p.weight} g` : ""} → ${it ? `${it.name} (${it.scale})` : "ro'yxatda topilmadi"}`,
    };
  }, [test, formats, items]);

  return (
    <div className="pos-shell min-h-screen bg-slate-100 text-gray-900">
      <div className="sticky top-0 z-20 bg-white border-b border-gray-200 px-4 py-3 space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <Link href="/admin/manager" className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center text-lg">
            ‹
          </Link>
          <h1 className="text-xl font-bold">⚖️ Tarozi mahsulotlari</h1>
          <div className="flex-1" />
          <input ref={fileRef} type="file" accept=".xls,.xlsx,.csv" className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
          <button onClick={() => fileRef.current?.click()} disabled={!ready} className="h-10 px-4 rounded-xl bg-green-600 disabled:bg-gray-300 text-white font-semibold">
            ⬆ Tarozi faylini yuklash
          </button>
          {current && (
            <button onClick={() => downloadClworksFile(items.filter((i) => i.scale === current), `tarozi_${current}.xls`)} className="h-10 px-4 rounded-xl bg-white border font-semibold">
              ⬇ Taroziga qaytarish uchun fayl
            </button>
          )}
        </div>
        {scales.length > 0 && (
          <div className="flex gap-2 flex-wrap items-center">
            {scales.map((s) => (
              <button key={s} onClick={() => setTab(s)} className={`h-9 px-4 rounded-lg font-semibold ${current === s ? "bg-gray-900 text-white" : "bg-gray-100"}`}>
                {s} <span className="opacity-60 text-sm">{items.filter((i) => i.scale === s && i.is_active).length}</span>
              </button>
            ))}
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 PLU yoki nomi" className="h-9 flex-1 min-w-[160px] rounded-lg border-2 px-3 select-text" />
            <label className="text-sm text-gray-500 flex items-center gap-1">
              <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> o&apos;chirilganlar
            </label>
            <button onClick={addItem} className="h-9 px-3 rounded-lg bg-gray-100 font-semibold text-sm">
              + Qo&apos;shish
            </button>
          </div>
        )}
      </div>

      <div className="p-4 max-w-6xl mx-auto space-y-4">
        {!ready && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-red-700">
            Tarozi jadvali topilmadi — <b>supabase_migration_scale.sql</b> ishga tushirilishi kerak.
          </div>
        )}
        {ready && !items.length && (
          <div className="rounded-2xl bg-white border p-8 text-center text-gray-500">
            <div className="text-5xl mb-2">⚖️</div>
            Hali tarozi ro&apos;yxati yo&apos;q. CL-Works&apos;dan chiqarilgan PLU faylini (.xls) &quot;⬆ Tarozi faylini yuklash&quot; tugmasi bilan yuklang. Har bir tarozi
            (kassa, sabzavot, go&apos;sht) alohida yuklanadi.
          </div>
        )}

        {items.length > 0 && (
          <div className="bg-white rounded-2xl border overflow-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-amber-50 text-gray-600">
                <tr className="border-b border-gray-200">
                  <th className="px-3 py-2 text-left w-20">PLU</th>
                  <th className="px-3 py-2 text-left">Nomi</th>
                  <th className="px-3 py-2 text-left">Kelib chiqishi (yorliqda)</th>
                  <th className="px-3 py-2 text-right w-32">Narx (tarozida)</th>
                  <th className="px-3 py-2 w-24" />
                </tr>
              </thead>
              <tbody>
                {shown.map((it) => (
                  <tr key={it.id} className={`border-b border-gray-200 ${it.is_active ? "" : "opacity-40"}`}>
                    <td className="px-3 py-1.5 font-bold tabular-nums">{it.plu}</td>
                    <td className="px-3 py-1.5">
                      <input
                        defaultValue={it.name}
                        onBlur={(e) => e.target.value.trim() && e.target.value !== it.name && patch(it, { name: e.target.value.trim() })}
                        className="w-full h-9 border rounded-lg px-2 select-text"
                      />
                      {conflicts.has(it.plu) && (
                        <div className="text-xs text-amber-700 mt-0.5" title="Bir xil raqam turli tarozilarda turli mahsulot — kassada adashish mumkin">
                          ⚠ {conflicts.get(it.plu)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      <input
                        defaultValue={it.origin || ""}
                        onBlur={(e) => e.target.value !== (it.origin || "") && patch(it, { origin: e.target.value || null })}
                        className="w-full h-9 border rounded-lg px-2 text-gray-600 select-text"
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <input
                        defaultValue={String(Math.round(Number(it.price)))}
                        inputMode="numeric"
                        onBlur={(e) => {
                          const v = Number(e.target.value.replace(/\D/g, "")) || 0;
                          if (v !== Number(it.price)) patch(it, { price: v });
                        }}
                        className={`w-full h-9 border rounded-lg px-2 text-right font-semibold select-text ${Number(it.price) ? "" : "text-gray-300"}`}
                      />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <button onClick={() => patch(it, { is_active: !it.is_active })} className="h-8 px-2 rounded-lg bg-gray-100 text-xs">
                        {it.is_active ? "O'chirish" : "Qaytarish"}
                      </button>
                    </td>
                  </tr>
                ))}
                {!shown.length && (
                  <tr>
                    <td colSpan={5} className="p-4 text-gray-400">
                      Topilmadi
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {conflicts.size > 0 && (
          <p className="text-sm text-amber-700">
            ⚠ {conflicts.size} ta PLU raqami turli tarozilarda turli mahsulotga berilgan. Tarozi yorlig&apos;ida faqat raqam bo&apos;lgani uchun kassa ularni
            adashtirib yuborishi mumkin (chekdagi nom noto&apos;g&apos;ri chiqadi, narx esa baribir to&apos;g&apos;ri). Eng yaxshisi — hamma tarozida bir xil raqamlash.
          </p>
        )}

        <div className="rounded-2xl bg-white border p-4 space-y-3">
          <div className="font-bold">🏷 Yorliqdagi shtrix-kod formati</div>
          <p className="text-sm text-gray-500">
            Tarozi yorlig&apos;idagi shtrix-kod ichida mahsulot raqami va narx bor. Har bir raqam o&apos;rniga harf: <b>I</b> — PLU, <b>P</b> — narx, <b>W</b> — og&apos;irlik (g),{" "}
            <b>C</b> — tekshiruv raqami, aniq raqam (masalan <b>2</b>) — prefiks. Bo&apos;sh qolsa, bizning tarozilardagi standart format ishlatiladi: <code className="bg-gray-100 px-1 rounded">2IIIIIPPPPPPC</code>. Tarozilar har
            xil bo&apos;lsa, vergul bilan: <code className="bg-gray-100 px-1 rounded">sabzavot=22IIIIIPPPPPC, gosht=23IIIIIPPPPPC</code>
          </p>
          <div className="flex gap-2 flex-wrap">
            <input value={formats} onChange={(e) => setFormats(e.target.value)} placeholder="standart: 2IIIIIPPPPPPC" className="h-11 flex-1 min-w-[240px] border-2 rounded-xl px-3 font-mono select-text" />
            <button onClick={saveFormats} disabled={formats === savedFormats || !ready} className="h-11 px-5 rounded-xl bg-green-600 disabled:bg-gray-300 text-white font-semibold">
              Saqlash
            </button>
          </div>
          <div className="flex gap-2 flex-wrap items-center">
            <input value={test} onChange={(e) => setTest(e.target.value)} placeholder="Sinash: yorliqni shu yerga skanerlang" className="h-11 flex-1 min-w-[240px] border-2 rounded-xl px-3 font-mono select-text" />
            {testResult && <span className={`text-sm font-semibold ${testResult.ok ? "text-green-700" : "text-red-600"}`}>{testResult.text}</span>}
          </div>
        </div>
      </div>

      {preview && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => !busy && setPreview(null)}>
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-4 border-b border-gray-200">
              <h2 className="text-xl font-bold">Tarozi faylini yuklash</h2>
              <div className="text-sm text-gray-500">
                {preview.fileName} · {preview.rows.length} ta mahsulot
              </div>
            </div>
            <div className="flex-1 overflow-auto p-6 space-y-4">
              <label className="block text-sm">
                Qaysi tarozi?
                <div className="flex gap-2 mt-1 flex-wrap">
                  {[...new Set(["kassa", "sabzavot", "gosht", ...scales])].map((s) => (
                    <button
                      key={s}
                      onClick={() => setPreview(buildPreview(s, preview.fileName, preview.rows, preview.dups))}
                      className={`h-10 px-4 rounded-xl font-semibold ${preview.scale === s ? "bg-gray-900 text-white" : "bg-gray-100"}`}
                    >
                      {s}
                    </button>
                  ))}
                  <input
                    placeholder="boshqa nom"
                    onBlur={(e) => e.target.value.trim() && setPreview(buildPreview(e.target.value.trim().toLowerCase(), preview.fileName, preview.rows, preview.dups))}
                    className="h-10 w-32 border-2 rounded-xl px-2 select-text"
                  />
                </div>
              </label>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-green-50 p-3">
                  <div className="text-2xl font-black text-green-700">{preview.added.length}</div>
                  <div className="text-xs text-gray-500">yangi</div>
                </div>
                <div className="rounded-xl bg-blue-50 p-3">
                  <div className="text-2xl font-black text-blue-700">{preview.changed.length}</div>
                  <div className="text-xs text-gray-500">o&apos;zgargan</div>
                </div>
                <div className="rounded-xl bg-red-50 p-3">
                  <div className="text-2xl font-black text-red-600">{preview.removed.length}</div>
                  <div className="text-xs text-gray-500">fayldan chiqqan</div>
                </div>
              </div>
              {preview.dups.length > 0 && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">
                  Faylda bir xil raqam ikki marta yozilgan: <b>{preview.dups.join(", ")}</b>. Bittasi olindi. Tarozida ham shu raqamni tekshirib qo&apos;ying.
                </div>
              )}
              {preview.changed.length > 0 && (
                <div>
                  <div className="font-semibold text-sm mb-1">O&apos;zgarganlar</div>
                  <div className="text-sm space-y-0.5 max-h-48 overflow-auto">
                    {preview.changed.map(({ row, old }) => (
                      <div key={row.plu}>
                        <b>{row.plu}</b> {old.name !== row.name ? `${old.name} → ${row.name}` : row.name}
                        {Number(old.price) !== row.price && (
                          <span className="text-gray-500">
                            {" "}
                            · {won(old.price)} → <b>{won(row.price)}</b>
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {preview.added.length > 0 && (
                <div>
                  <div className="font-semibold text-sm mb-1">Yangilar</div>
                  <div className="text-sm text-gray-600 max-h-32 overflow-auto">{preview.added.map((r) => `${r.plu} ${r.name}`).join(" · ")}</div>
                </div>
              )}
              {preview.removed.length > 0 && (
                <div className="text-sm text-red-700">
                  Fayldan chiqqanlar o&apos;chirilmaydi, faqat nofaol qilinadi: {preview.removed.map((r) => `${r.plu} ${r.name}`).join(" · ")}
                </div>
              )}
            </div>
            <div className="px-6 py-4 border-t border-gray-200 flex gap-2">
              <button onClick={() => setPreview(null)} disabled={busy} className="flex-1 h-12 rounded-xl bg-gray-100 font-semibold">
                Bekor
              </button>
              <button onClick={applyImport} disabled={busy} className="flex-1 h-12 rounded-xl bg-green-600 disabled:bg-gray-300 text-white font-bold">
                {busy ? "…" : `✓ "${preview.scale}" ga saqlash`}
              </button>
            </div>
          </div>
        </div>
      )}
      {toast && <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] bg-gray-900 text-white px-5 py-2 rounded-xl shadow-lg">{toast}</div>}
    </div>
  );
}
