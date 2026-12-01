"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { METHOD_NAMES, PosShift, ShiftTotals, dateTime, hhmm, printHtml80, shiftReceiptHtml } from "@/lib/posShift";
import { addDays, won } from "./types";

const signed = (v: number) => (v === 0 ? "0" : (v > 0 ? "+" : "−") + won(Math.abs(v)));
const diffCls = (v: number | null) => (v == null ? "text-gray-300" : v === 0 ? "text-green-700" : v > 0 ? "text-blue-700" : "text-red-600");

// Smenalar hisoboti: kim, qachon, qancha savdo, kassada qancha bo'lishi kerak edi va qancha sanaldi
export default function ShiftsReport({ from, to }: { from: string; to: string }) {
  const [list, setList] = useState<PosShift[]>([]);
  const [live, setLive] = useState<ShiftTotals | null>(null);
  const [open, setOpen] = useState<PosShift | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setErr("");
    const { data, error } = await supabase
      .from("pos_shifts")
      .select("*")
      .gte("opened_at", new Date(from + "T00:00:00+09:00").toISOString())
      .lt("opened_at", new Date(addDays(to, 1) + "T00:00:00+09:00").toISOString())
      .order("opened_at", { ascending: false });
    if (error) return setErr(error.message);
    const rows = (data as PosShift[]) || [];
    setList(rows);
    const o = rows.find((r) => r.status === "open");
    if (o) {
      const { data: t } = await supabase.rpc("pos_shift_totals", { p_id: o.id });
      setLive((t as ShiftTotals) || null);
    } else setLive(null);
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const closed = list.filter((s) => s.status === "closed");
  const sumDiff = closed.reduce((a, s) => a + Number(s.diff || 0), 0);
  const sumRevenue = list.reduce((a, s) => a + Number((s.status === "open" ? live?.revenue : s.totals?.revenue) || 0), 0);

  if (err)
    return (
      <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-red-700">
        {err}
        <br />
        <span className="text-sm">supabase_migration_shifts.sql ishga tushirilganmi?</span>
      </div>
    );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white border p-4">
          <div className="text-xs text-gray-500">Smenalar</div>
          <div className="text-2xl font-black">{list.length}</div>
        </div>
        <div className="rounded-2xl bg-white border p-4">
          <div className="text-xs text-gray-500">Savdo (smenalar bo&apos;yicha)</div>
          <div className="text-2xl font-black tabular-nums">{won(sumRevenue)}</div>
        </div>
        <div className="rounded-2xl bg-white border p-4">
          <div className="text-xs text-gray-500">Naqd farqi (jami)</div>
          <div className={`text-2xl font-black tabular-nums ${diffCls(closed.length ? sumDiff : null)}`}>{closed.length ? signed(sumDiff) : "—"}</div>
        </div>
        <div className="rounded-2xl bg-white border p-4">
          <div className="text-xs text-gray-500">Farq bilan yopilgan</div>
          <div className="text-2xl font-black">
            {closed.filter((s) => Number(s.diff) !== 0).length} / {closed.length}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border overflow-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-amber-50 text-gray-600">
            <tr className="border-b border-gray-200">
              <th className="px-3 py-2 text-left">#</th>
              <th className="px-3 py-2 text-left">Kassir</th>
              <th className="px-3 py-2 text-left">Vaqt</th>
              <th className="px-3 py-2 text-right">Cheklar</th>
              <th className="px-3 py-2 text-right">Savdo</th>
              <th className="px-3 py-2 text-right">Boshida</th>
              <th className="px-3 py-2 text-right">Kerak edi</th>
              <th className="px-3 py-2 text-right">Sanaldi</th>
              <th className="px-3 py-2 text-right">Farq</th>
              <th className="px-3 py-2 text-right">Olindi</th>
            </tr>
          </thead>
          <tbody>
            {list.map((s) => {
              const isOpen = s.status === "open";
              const t = isOpen ? live : s.totals;
              const openMismatch = s.opening_expected != null && Number(s.opening_expected) !== Number(s.opening_cash);
              return (
                <tr key={s.id} onClick={() => setOpen(s)} className="border-b border-gray-200 cursor-pointer hover:bg-yellow-50">
                  <td className="px-3 py-2 text-gray-400">{s.id}</td>
                  <td className="px-3 py-2 font-semibold">
                    {s.staff_name}
                    {s.closed_by && s.closed_by !== s.staff_name && <div className="text-xs text-gray-400 font-normal">yopdi: {s.closed_by}</div>}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {dateTime(s.opened_at)} — {isOpen ? <span className="px-2 py-0.5 rounded bg-green-600 text-white text-xs">ochiq</span> : hhmm(s.closed_at)}
                  </td>
                  <td className="px-3 py-2 text-right">{t?.count ?? "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold">{t ? won(t.revenue) : "—"}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${openMismatch ? "text-red-600 font-semibold" : ""}`} title={openMismatch ? `Oldingi smena ${won(Number(s.opening_expected))} qoldirgan edi` : ""}>
                    {won(s.opening_cash)}
                    {openMismatch && " ⚠"}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{isOpen ? (live ? won(live.cash_expected) : "—") : won(Number(s.cash_expected || 0))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.cash_counted != null ? won(s.cash_counted) : "—"}</td>
                  <td className={`px-3 py-2 text-right tabular-nums font-bold ${diffCls(s.diff)}`}>{s.diff != null ? signed(Number(s.diff)) : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.cash_counted != null ? won(Number(s.cash_counted) - Number(s.cash_left || 0)) : "—"}</td>
                </tr>
              );
            })}
            {!list.length && (
              <tr>
                <td colSpan={10} className="p-4 text-gray-400">
                  Bu kunlarda smena yo&apos;q
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-400">
        Kerak edi = boshidagi naqd + naqd savdo − naqd qaytarilgan + naqd to&apos;langan qarz. ⚠ — smena boshidagi pul oldingi smena qoldirgan puldan farq qiladi. Kassir smenani
        yopishda &quot;kerak edi&quot; va farqni ko&apos;rmaydi.
      </p>

      {open && <ShiftDetail shift={open} live={open.status === "open" ? live : null} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Row({ l, v, b }: { l: string; v: string; b?: boolean }) {
  return (
    <div className={`flex justify-between py-1 ${b ? "font-bold" : ""}`}>
      <span className="text-gray-600">{l}</span>
      <span className="tabular-nums">{v}</span>
    </div>
  );
}

function ShiftDetail({ shift, live, onClose }: { shift: PosShift; live: ShiftTotals | null; onClose: () => void }) {
  const t = shift.status === "open" ? live : shift.totals;
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-auto p-6 space-y-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-xl font-bold">
              Smena #{shift.id} · {shift.staff_name}
            </h2>
            <div className="text-sm text-gray-500">
              {dateTime(shift.opened_at)} — {shift.closed_at ? dateTime(shift.closed_at) : "ochiq"}
            </div>
          </div>
          <button onClick={onClose} className="w-10 h-10 rounded-xl bg-gray-100">
            ✕
          </button>
        </div>
        {t && (
          <div className="rounded-2xl border p-4">
            <Row l={`Cheklar: ${t.count}`} v={won(t.revenue)} b />
            {["cash", "card", "transfer", "debt"].map((m) => (
              <Row key={m} l={`${METHOD_NAMES[m]} (${t.by_method[m]?.count || 0})`} v={won(t.by_method[m]?.sum || 0)} />
            ))}
            <Row l="Chegirma / bonus" v={`${won(t.discount)} / ${won(t.bonus_used)}`} />
            {Object.entries(t.refunds).map(([m, v]) => (
              <Row key={m} l={`Qaytarildi: ${METHOD_NAMES[m] || m} (${v.count})`} v={"−" + won(v.sum)} />
            ))}
            {Object.entries(t.debt_paid).map(([m, v]) => (
              <Row key={m} l={`Qarz to'landi: ${METHOD_NAMES[m] || m}`} v={won(v)} />
            ))}
          </div>
        )}
        <div className="rounded-2xl border p-4">
          <Row l="Boshidagi naqd" v={won(shift.opening_cash)} />
          {shift.opening_expected != null && Number(shift.opening_expected) !== Number(shift.opening_cash) && (
            <Row l="⚠ Oldingi smena qoldirgan edi" v={won(Number(shift.opening_expected))} />
          )}
          {t && <Row l="+ Naqd savdo" v={won(t.cash_sales)} />}
          {t && <Row l="− Naqd qaytarildi" v={won(t.cash_refunds)} />}
          {t && <Row l="+ Naqd qarz to'lovi" v={won(t.cash_debt_paid)} />}
          <Row l="Kassada bo'lishi kerak" v={won(shift.status === "open" ? Number(t?.cash_expected || 0) : Number(shift.cash_expected || 0))} b />
          {shift.status === "closed" && (
            <>
              <Row l="Sanaldi" v={won(Number(shift.cash_counted || 0))} b />
              <div className={`flex justify-between py-1 font-black text-lg ${diffCls(shift.diff)}`}>
                <span>Farq</span>
                <span>{signed(Number(shift.diff || 0))}</span>
              </div>
              <Row l="Kassada qoldi / olindi" v={`${won(Number(shift.cash_left || 0))} / ${won(Number(shift.cash_counted || 0) - Number(shift.cash_left || 0))}`} />
              {shift.bills && Object.keys(shift.bills).length > 0 && (
                <div className="text-xs text-gray-500 pt-1">
                  {Object.entries(shift.bills)
                    .sort((a, b) => Number(b[0]) - Number(a[0]))
                    .map(([k, v]) => `${Number(k).toLocaleString("en-US")}×${v}`)
                    .join(" · ")}
                </div>
              )}
            </>
          )}
        </div>
        {shift.note && <div className="text-sm text-gray-600">📝 {shift.note}</div>}
        {shift.status === "closed" && (
          <button onClick={() => printHtml80(shiftReceiptHtml(shift, "Mega supermarket", true))} className="w-full h-12 rounded-xl bg-gray-100 font-semibold">
            🧾 Chek (farq bilan)
          </button>
        )}
      </div>
    </div>
  );
}
