"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { MProduct, fetchAllProducts, fmt, storePrice } from "@/lib/manager";

// Onlayn narx ustamasi: sayt va ilovadagi narx = magazin narxi + N%.
// Kategoriya bo'yicha alohida foiz va yaxlitlash qadami ham bor.
// Saqlanganda bazadagi apply_online_markup() hamma mahsulotga qo'llaydi;
// keyin magazin narxi o'zgarsa (kirim, tahrirlash) — onlayn narx o'zi qayta hisoblanadi.

type Cfg = { pct: number; round: number; categories: Record<string, number> };
const DEF: Cfg = { pct: 0, round: 10, categories: {} };
const PRESETS = [0, 3, 5, 7, 10, 15];
const ROUNDS = [
  { v: 10, label: "10₩" },
  { v: 100, label: "100₩" },
  { v: 1000, label: "1,000₩" },
];

function onlinePriceFor(store: number, category: string | null, cfg: Cfg) {
  const pct = category != null && cfg.categories[category] != null ? cfg.categories[category] : cfg.pct;
  if (!pct) return store;
  const step = Math.max(1, cfg.round || 10);
  // -1e-9: 10000 × 1.05 = 10500.000000000002 kabi kasr xatosi yuqoriga yaxlitlanmasin
  return Math.ceil((store * (1 + pct / 100)) / step - 1e-9) * step;
}

export default function OnlinePricePage() {
  const [cfg, setCfg] = useState<Cfg>(DEF);
  const [saved, setSaved] = useState<Cfg>(DEF);
  const [products, setProducts] = useState<MProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [showCustom, setShowCustom] = useState(false);
  const [catQ, setCatQ] = useState("");

  const load = async () => {
    setLoading(true);
    const [s, list] = await Promise.all([supabase.from("pos_settings").select("online_markup").eq("id", 1).maybeSingle(), fetchAllProducts().catch(() => [] as MProduct[])]);
    if (s.error) setMissing(true);
    else {
      const c = { ...DEF, ...((s.data?.online_markup as Cfg) || {}) };
      c.categories = c.categories || {};
      setCfg(c);
      setSaved(c);
    }
    setProducts(list);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const cats = useMemo(() => {
    const m = new Map<string, number>();
    products.forEach((p) => p.category && m.set(p.category, (m.get(p.category) || 0) + 1));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "uz"));
  }, [products]);

  const custom = products.filter((p) => p.online_price_custom);

  // Qaysi mahsulotlarning sayt narxi o'zgaradi
  const preview = useMemo(() => {
    const rows = products
      .filter((p) => !p.online_price_custom && storePrice(p) > 0)
      .map((p) => {
        const store = storePrice(p);
        const next = onlinePriceFor(store, p.category, cfg);
        return { p, store, now: Number(p.price) || 0, next };
      });
    const changed = rows.filter((r) => r.next !== r.now);
    const up = changed.reduce((s, r) => s + (r.next - r.now), 0);
    return { rows, changed, up };
  }, [products, cfg]);

  const dirty = JSON.stringify(cfg) !== JSON.stringify(saved);

  const save = async () => {
    setBusy(true);
    setMsg("");
    const { error } = await supabase.from("pos_settings").update({ online_markup: cfg }).eq("id", 1);
    if (error) {
      setBusy(false);
      return setMsg("❌ " + error.message);
    }
    const r = await supabase.rpc("apply_online_markup");
    setBusy(false);
    if (r.error) return setMsg("❌ " + r.error.message);
    setMsg(`✅ Saqlandi. ${r.data} ta mahsulotning sayt narxi yangilandi.`);
    load();
  };

  const resetCustom = async () => {
    if (!confirm(`${custom.length} ta mahsulotning qo'lda qo'yilgan onlayn narxi bekor qilinib, umumiy qoidaga o'tkazilsinmi?`)) return;
    setBusy(true);
    const r = await supabase.rpc("reset_online_custom", { p_ids: null });
    setBusy(false);
    setMsg(r.error ? "❌ " + r.error.message : `✅ ${r.data} ta mahsulot umumiy qoidaga qaytarildi.`);
    load();
  };

  const setCat = (c: string, v: number | null) => {
    const next = { ...cfg.categories };
    if (v == null) delete next[c];
    else next[c] = v;
    setCfg({ ...cfg, categories: next });
  };

  const example = onlinePriceFor(10000, null, cfg);

  return (
    <div className="pos-shell min-h-screen bg-slate-100 text-gray-900 p-4 md:p-8 pb-32">
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="flex items-center gap-3">
          <Link href="/admin/manager" className="w-10 h-10 rounded-xl bg-white border flex items-center justify-center text-lg">
            ‹
          </Link>
          <div>
            <h1 className="text-2xl font-bold">🌐 Onlayn narx</h1>
            <p className="text-sm text-gray-500">Sayt va ilovadagi narx — magazin narxidan necha foiz yuqori bo&apos;lsin</p>
          </div>
        </div>

        {missing && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-amber-800 text-sm">
            Avval Supabase&apos;da <b>supabase_migration_online_markup.sql</b> ni ishga tushiring — keyin bu sahifa ishlaydi.
          </div>
        )}

        {/* Umumiy foiz */}
        <section className="bg-white rounded-2xl border p-5">
          <div className="font-bold mb-3">Umumiy ustama</div>
          <div className="flex flex-wrap gap-2 items-center">
            {PRESETS.map((v) => (
              <button
                key={v}
                onClick={() => setCfg({ ...cfg, pct: v })}
                className={`h-12 min-w-16 px-4 rounded-xl text-lg font-bold border-2 transition ${cfg.pct === v ? "bg-gray-900 text-white border-gray-900" : "bg-white border-gray-200"}`}
              >
                {v === 0 ? "0%" : `+${v}%`}
              </button>
            ))}
            <label className="flex items-center gap-1 h-12 px-3 rounded-xl border-2 border-gray-200 bg-white">
              <input
                type="number"
                step="0.5"
                min="0"
                max="100"
                value={PRESETS.includes(cfg.pct) ? "" : cfg.pct}
                placeholder="boshqa"
                onChange={(e) => setCfg({ ...cfg, pct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
                className="w-20 text-lg font-bold outline-none text-right"
              />
              <span className="font-bold text-gray-500">%</span>
            </label>
          </div>

          <div className="mt-4 rounded-xl bg-slate-50 p-4 flex items-center gap-3 flex-wrap">
            <div>
              <div className="text-xs text-gray-500">Magazinda (kassa)</div>
              <div className="text-xl font-bold tabular-nums">10,000₩</div>
            </div>
            <div className="text-2xl text-gray-400">→</div>
            <div>
              <div className="text-xs text-gray-500">Sayt va ilovada</div>
              <div className="text-xl font-black tabular-nums text-blue-700">{fmt(example)}₩</div>
            </div>
            <div className="text-sm text-gray-500 ml-auto">{cfg.pct === 0 ? "Narxlar bir xil" : `+${fmt(example - 10000)}₩`}</div>
          </div>

          <div className="mt-4">
            <div className="text-sm font-semibold mb-2">Yaxlitlash (yuqoriga)</div>
            <div className="flex gap-2">
              {ROUNDS.map((r) => (
                <button
                  key={r.v}
                  onClick={() => setCfg({ ...cfg, round: r.v })}
                  className={`h-10 px-4 rounded-xl font-semibold border-2 ${cfg.round === r.v ? "bg-gray-900 text-white border-gray-900" : "bg-white border-gray-200"}`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-gray-500 mt-2">Masalan 1,990₩ + 5% = 2,089.5₩ → {ROUNDS.map((r) => `${r.label}: ${fmt(Math.ceil(2089.5 / r.v) * r.v)}₩`).join(" · ")}</p>
          </div>
        </section>

        {/* Kategoriya bo'yicha */}
        <section className="bg-white rounded-2xl border p-5">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-1">
            <div className="font-bold">Kategoriya bo&apos;yicha alohida</div>
            {Object.keys(cfg.categories).length > 0 && <span className="text-xs font-semibold px-2 py-1 rounded-full bg-blue-50 text-blue-700">{Object.keys(cfg.categories).length} ta alohida</span>}
          </div>
          <p className="text-sm text-gray-500 mb-3">Masalan go&apos;shtga 0%, ichimliklarga +10%. Bo&apos;sh qolsa — umumiy foiz ({cfg.pct}%) ishlaydi.</p>
          {cats.length > 8 && <input value={catQ} onChange={(e) => setCatQ(e.target.value)} placeholder="🔍 Kategoriya" className="w-full h-10 rounded-xl border-2 px-3 mb-2" />}
          <div className="divide-y divide-gray-100 max-h-[420px] overflow-auto">
            {cats
              .filter(([c]) => !catQ || c.toLowerCase().includes(catQ.toLowerCase()))
              .map(([c, n]) => {
                const own = cfg.categories[c];
                return (
                  <div key={c} className="flex items-center gap-3 py-2">
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate">{c}</div>
                      <div className="text-xs text-gray-400">{n} ta mahsulot</div>
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="100"
                        value={own ?? ""}
                        placeholder={`${cfg.pct}`}
                        onChange={(e) => setCat(c, e.target.value === "" ? null : Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                        className={`w-20 h-10 rounded-lg border-2 px-2 text-right font-bold ${own != null ? "border-blue-400 bg-blue-50" : "border-gray-200"}`}
                      />
                      <span className="text-gray-500 font-bold">%</span>
                      {own != null && (
                        <button onClick={() => setCat(c, null)} className="w-8 h-8 rounded-lg text-gray-400 hover:bg-gray-100" title="Umumiy foizga qaytarish">
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            {!cats.length && <div className="text-sm text-gray-400 py-3">{loading ? "Yuklanmoqda…" : "Kategoriya yo'q"}</div>}
          </div>
        </section>

        {/* Natija oldindan */}
        <section className="bg-white rounded-2xl border p-5">
          <div className="font-bold mb-3">Saqlasangiz nima o&apos;zgaradi</div>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <Stat label="Narxi o'zgaradi" value={`${preview.changed.length} ta`} />
            <Stat label="Hammasi" value={`${preview.rows.length} ta`} />
            <Stat label="Qo'lda qo'yilgan" value={`${custom.length} ta`} />
          </div>
          {preview.changed.length > 0 ? (
            <div className="overflow-auto rounded-xl border">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 text-gray-500">
                  <tr>
                    <th className="text-left px-3 py-2">Mahsulot</th>
                    <th className="text-right px-3 py-2">Magazin</th>
                    <th className="text-right px-3 py-2">Sayt hozir</th>
                    <th className="text-right px-3 py-2">Sayt yangi</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.changed.slice(0, 12).map((r) => (
                    <tr key={r.p.id} className="border-t border-gray-100">
                      <td className="px-3 py-2">
                        <div className="truncate max-w-[220px]">{r.p.name}</div>
                        {r.p.category && <div className="text-xs text-gray-400">{r.p.category}</div>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmt(r.store)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-400">{fmt(r.now)}</td>
                      <td className={`px-3 py-2 text-right tabular-nums font-bold ${r.next > r.now ? "text-red-600" : "text-green-700"}`}>{fmt(r.next)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.changed.length > 12 && <div className="text-xs text-gray-400 px-3 py-2 border-t border-gray-100">… va yana {preview.changed.length - 12} ta</div>}
            </div>
          ) : (
            <p className="text-sm text-gray-500">{loading ? "Yuklanmoqda…" : "Hech narsa o'zgarmaydi — sayt narxlari shu sozlamaga mos."}</p>
          )}
        </section>

        {/* Qo'lda qo'yilganlar */}
        {custom.length > 0 && (
          <section className="bg-white rounded-2xl border p-5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <div className="font-bold">✋ Qo&apos;lda qo&apos;yilgan onlayn narxlar</div>
                <p className="text-sm text-gray-500">Bular ustamadan chetda qoladi (mahsulot sahifasida &quot;Onlayn narxi boshqacha&quot; belgilangan).</p>
              </div>
              <div className="flex gap-2">
                <button onClick={() => setShowCustom((v) => !v)} className="h-10 px-3 rounded-xl border font-semibold text-sm">
                  {showCustom ? "Yashirish" : `Ko'rish (${custom.length})`}
                </button>
                <button onClick={resetCustom} disabled={busy} className="h-10 px-3 rounded-xl bg-amber-500 text-white font-semibold text-sm disabled:opacity-50">
                  Hammasini umumiy qoidaga
                </button>
              </div>
            </div>
            {showCustom && (
              <div className="mt-3 divide-y divide-gray-100 max-h-80 overflow-auto">
                {custom.map((p) => (
                  <Link key={p.id} href={`/admin/products/${p.id}`} className="flex items-center gap-3 py-2 hover:bg-gray-50 px-1 rounded">
                    <span className="flex-1 truncate">{p.name}</span>
                    <span className="text-sm tabular-nums text-gray-500">magazin {fmt(storePrice(p))}</span>
                    <span className="text-sm tabular-nums font-bold">sayt {fmt(p.price)}</span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        <p className="text-xs text-gray-500 px-1">
          💡 Saqlagandan keyin: magazin narxi o&apos;zgarsa (kirim, mahsulot tahrirlash, menejer jadvali) — sayt narxi shu qoida bo&apos;yicha o&apos;zi qayta hisoblanadi. Kassa va narx yorlig&apos;i doim magazin narxida qoladi. Chegirma narxi
          (aksiya) ikkala joyda bir xil.
        </p>
      </div>

      {/* Pastda saqlash */}
      <div className="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur border-t p-3" style={{ paddingBottom: "calc(12px + env(safe-area-inset-bottom, 0px))" }}>
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <div className="flex-1 text-sm min-w-0">{msg ? <span className="font-semibold">{msg}</span> : dirty ? <span className="text-amber-700 font-semibold">Saqlanmagan o&apos;zgarish bor</span> : <span className="text-gray-500">Hozirgi sozlama: +{saved.pct}%</span>}</div>
          {dirty && (
            <button onClick={() => setCfg(saved)} className="h-12 px-4 rounded-xl border font-semibold">
              Bekor
            </button>
          )}
          <button onClick={save} disabled={busy || missing || (!dirty && preview.changed.length === 0)} className="h-12 px-6 rounded-xl bg-blue-600 text-white font-bold disabled:opacity-40">
            {busy ? "Saqlanmoqda…" : "💾 Saqlash va qo'llash"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2">
      <div className="text-xs text-gray-500">{label}</div>
      <div className="text-lg font-bold tabular-nums">{value}</div>
    </div>
  );
}
