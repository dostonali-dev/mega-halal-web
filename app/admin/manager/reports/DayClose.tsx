"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { desktopBridge } from "@/lib/posReceipt";
import { useStaff } from "@/components/StaffGate";
import { METHOD_LABELS, Report, seoulDate, won } from "./types";

type CloseRow = {
  id: number;
  close_date: string;
  opening_cash: number;
  cash_expected: number;
  cash_counted: number | null;
  diff: number | null;
  totals: Record<string, unknown> | null;
  note: string | null;
  staff_name: string | null;
  updated_at: string;
};

const BILLS = [50000, 10000, 5000, 1000, 500, 100];
const OPEN_KEY = "megaOpeningCash";

function Line({ label, value, strong, minus }: { label: string; value: number; strong?: boolean; minus?: boolean }) {
  return (
    <div className={`flex justify-between py-1.5 ${strong ? "font-bold text-lg border-t border-gray-200 mt-1 pt-2" : ""}`}>
      <span className={strong ? "" : "text-gray-600"}>{label}</span>
      <span className="tabular-nums">
        {minus && value ? "−" : ""}
        {won(value)}
      </span>
    </div>
  );
}

// Kun yopish (마감): kun oxirida kassadagi naqd pulni sanab, dastur hisobi bilan solishtirish
export default function DayClose() {
  const { staff } = useStaff();
  const [date, setDate] = useState(seoulDate);
  const [rep, setRep] = useState<Report | null>(null);
  const [saved, setSaved] = useState<CloseRow | null>(null);
  const [history, setHistory] = useState<CloseRow[]>([]);
  const [opening, setOpening] = useState("");
  const [counted, setCounted] = useState("");
  const [bills, setBills] = useState<Record<number, string>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setErr("");
    const [r, c, h] = await Promise.all([
      supabase.rpc("pos_report", { p_from: date, p_to: date }),
      supabase.from("pos_day_close").select("*").eq("close_date", date).maybeSingle(),
      supabase.from("pos_day_close").select("*").order("close_date", { ascending: false }).limit(31),
    ]);
    if (r.error) setErr(r.error.message);
    if (c.error && !r.error) setErr(c.error.message);
    setRep((r.data as Report) || null);
    const row = (c.data as CloseRow) || null;
    setSaved(row);
    setHistory((h.data as CloseRow[]) || []);
    if (row) {
      setOpening(String(row.opening_cash ?? ""));
      setCounted(row.cash_counted != null ? String(row.cash_counted) : "");
      setNote(row.note || "");
    } else {
      let o = "";
      try {
        o = localStorage.getItem(OPEN_KEY) || "";
      } catch {
        /* shart emas */
      }
      setOpening(o);
      setCounted("");
      setNote("");
    }
    setBills({});
  }, [date]);

  useEffect(() => {
    load();
  }, [load]);

  const dr = rep?.drawer;
  const net = (m: string) => Number(dr?.sales[m] || 0) - Number(dr?.refunds[m] || 0) + Number(dr?.debt_paid[m] || 0);
  const cashNet = net("cash");
  const expected = (Number(opening) || 0) + cashNet;
  const billSum = BILLS.reduce((s, b) => s + b * (Number(bills[b]) || 0), 0);
  const countedNum = counted !== "" ? Number(counted) : billSum > 0 ? billSum : null;
  const diff = countedNum != null ? countedNum - expected : null;

  const save = async () => {
    if (!rep) return;
    setBusy(true);
    const totals = {
      revenue: rep.summary.revenue,
      count: rep.summary.count,
      cancelled: rep.cancelled,
      by_method: rep.by_method,
      drawer: rep.drawer,
      bills: billSum > 0 ? bills : undefined,
    };
    const { data, error } = await supabase
      .from("pos_day_close")
      .upsert(
        {
          close_date: date,
          opening_cash: Number(opening) || 0,
          cash_expected: expected,
          cash_counted: countedNum,
          diff,
          totals,
          note: note || null,
          staff_name: staff?.name ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "close_date" }
      )
      .select("*")
      .single();
    setBusy(false);
    if (error) return alert("Saqlanmadi: " + error.message);
    try {
      localStorage.setItem(OPEN_KEY, opening);
    } catch {
      /* shart emas */
    }
    setSaved(data as CloseRow);
    load();
  };

  const print = () => {
    if (!rep) return;
    const row = (l: string, v: string, b = false) => `<tr><td>${l}</td><td style="text-align:right;${b ? "font-weight:700" : ""}">${v}</td></tr>`;
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page { size: 80mm auto; margin: 0; } body { width: 72mm; margin: 0 4mm; font-family: Arial, sans-serif; font-size: 12px; }
h2 { text-align:center; margin: 6px 0 2px; font-size: 16px } table { width: 100%; border-collapse: collapse } td { padding: 2px 0 }
.hr { border-top: 1px dashed #000; margin: 6px 0 } .c { text-align:center }
</style></head><body>
<h2>KUN YOPISH (마감)</h2><div class="c">${date}</div><div class="c">${staff?.name || ""} · ${new Date().toLocaleTimeString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 5)}</div>
<div class="hr"></div><table>
${row("Cheklar", String(rep.summary.count))}${row("Jami savdo", won(rep.summary.revenue), true)}
${["cash", "card", "transfer", "debt"].map((m) => row(METHOD_LABELS[m].replace(/^\S+\s/, ""), won(rep.by_method[m]?.sum || 0))).join("")}
${row("Chegirma", won(rep.summary.discount))}${row("Bonus ishlatildi", won(rep.summary.bonus_used))}
${row("Bekor qilingan", `${rep.cancelled.count} / ${won(rep.cancelled.sum)}`)}
</table><div class="hr"></div><table>
${row("Boshlang'ich naqd", won(Number(opening) || 0))}${row("Naqd savdo", won(Number(dr?.sales.cash || 0)))}
${row("Naqd qaytarildi", "-" + won(Number(dr?.refunds.cash || 0)))}${row("Qarz to'landi (naqd)", won(Number(dr?.debt_paid.cash || 0)))}
${row("Kassada bo'lishi kerak", won(expected), true)}${row("Sanaldi", countedNum != null ? won(countedNum) : "—", true)}
${row("Farq", diff != null ? (diff > 0 ? "+" : "") + won(diff).replace("₩-", "-₩") : "—", true)}
</table>${note ? `<div class="hr"></div><div>${note.replace(/</g, "&lt;")}</div>` : ""}<div class="hr"></div><br/><br/></body></html>`;
    const desk = desktopBridge();
    if (desk) {
      desk.print({ kind: "receipt", html, widthMm: 80 }).then((r) => !r.ok && alert("Chiqmadi: " + (r.error || "printer xatosi")));
      return;
    }
    const iframe = document.createElement("iframe");
    iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    document.body.appendChild(iframe);
    const d = iframe.contentWindow!.document;
    d.open();
    d.write(html);
    d.close();
    setTimeout(() => {
      iframe.contentWindow?.print();
      setTimeout(() => iframe.remove(), 3000);
    }, 300);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-11 rounded-xl border-2 px-3 bg-white select-text" />
        {saved ? (
          <span className="text-sm px-3 py-1.5 rounded-lg bg-green-50 text-green-700 border border-green-200">
            ✅ Yopilgan · {saved.staff_name} · {new Date(saved.updated_at).toLocaleTimeString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 5)}
          </span>
        ) : (
          <span className="text-sm text-gray-500">Bu kun hali yopilmagan</span>
        )}
      </div>
      {err && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-red-700">
          {err}
          <br />
          <span className="text-sm">supabase_migration_reports.sql ishga tushirilganmi?</span>
        </div>
      )}

      {rep && (
        <div className="grid lg:grid-cols-3 gap-4">
          <div className="rounded-2xl bg-white border p-4">
            <div className="font-bold mb-2">Kun savdosi</div>
            <Line label={`Cheklar: ${rep.summary.count}`} value={rep.summary.revenue} strong />
            {["cash", "card", "transfer", "debt"].map((m) => (
              <Line key={m} label={`${METHOD_LABELS[m]} (${rep.by_method[m]?.count || 0})`} value={Number(rep.by_method[m]?.sum || 0)} />
            ))}
            <div className="text-sm text-gray-500 mt-2 space-y-0.5">
              <div>
                Chegirma: {won(rep.summary.discount)} · Bonus: {won(rep.summary.bonus_used)}
              </div>
              <div>
                Bekor qilingan: {rep.cancelled.count} ta / {won(rep.cancelled.sum)}
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-white border p-4">
            <div className="font-bold mb-2">💵 Kassadagi naqd pul</div>
            <label className="flex items-center justify-between gap-2 py-1">
              <span className="text-gray-600">Boshlang&apos;ich naqd (ertalab)</span>
              <input value={opening} onChange={(e) => setOpening(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="0" className="w-32 h-10 border-2 rounded-lg px-2 text-right select-text" />
            </label>
            <Line label="+ Naqd savdo" value={Number(dr?.sales.cash || 0)} />
            <Line label="− Naqd qaytarildi (bekor)" value={Number(dr?.refunds.cash || 0)} minus />
            <Line label="+ Qarz to'landi (naqd)" value={Number(dr?.debt_paid.cash || 0)} />
            <Line label="Kassada bo'lishi kerak" value={expected} strong />
            <div className="text-xs text-gray-500 mt-2">
              Karta: {won(net("card"))} · O&apos;tkazma: {won(net("transfer"))}{" "}(qaytarish va to&apos;langan qarz bilan)
            </div>
          </div>

          <div className="rounded-2xl bg-white border p-4 space-y-3">
            <div className="font-bold">Sanash</div>
            <div className="grid grid-cols-3 gap-2">
              {BILLS.map((b) => (
                <label key={b} className="text-xs text-gray-500">
                  {b.toLocaleString("en-US")} ×
                  <input
                    value={bills[b] || ""}
                    onChange={(e) => {
                      setBills({ ...bills, [b]: e.target.value.replace(/\D/g, "") });
                      setCounted("");
                    }}
                    inputMode="numeric"
                    placeholder="0"
                    className="w-full h-10 border-2 rounded-lg px-2 text-right text-base text-gray-900 select-text"
                  />
                </label>
              ))}
            </div>
            <label className="flex items-center justify-between gap-2">
              <span className="text-gray-600">Sanalgan jami</span>
              <input
                value={counted !== "" ? counted : billSum ? String(billSum) : ""}
                onChange={(e) => setCounted(e.target.value.replace(/\D/g, ""))}
                inputMode="numeric"
                placeholder="0"
                className="w-36 h-11 border-2 rounded-lg px-2 text-right text-lg font-bold select-text"
              />
            </label>
            {diff != null && (
              <div className={`rounded-xl p-3 text-center font-black text-xl ${diff === 0 ? "bg-green-50 text-green-700" : diff > 0 ? "bg-blue-50 text-blue-700" : "bg-red-50 text-red-600"}`}>
                {diff === 0 ? "✓ Teng" : diff > 0 ? `Ortiqcha +${won(diff)}` : `Kam −${won(-diff)}`}
              </div>
            )}
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Izoh (masalan: 50,000 bankka topshirildi)" className="w-full h-10 border-2 rounded-lg px-3 select-text" />
            <div className="grid grid-cols-2 gap-2">
              <button onClick={print} className="h-12 rounded-xl bg-gray-100 font-semibold">
                🧾 Chek
              </button>
              <button onClick={save} disabled={busy} className="h-12 rounded-xl bg-green-600 disabled:bg-gray-300 text-white font-bold">
                {busy ? "…" : saved ? "✓ Qayta saqlash" : "🔒 Kunni yopish"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-2xl bg-white border p-4">
        <div className="font-bold mb-2">Oxirgi yopilgan kunlar</div>
        <div className="overflow-auto">
          <table className="min-w-full text-sm">
            <thead className="text-gray-500">
              <tr className="border-b border-gray-200">
                <th className="py-2 text-left">Sana</th>
                <th className="py-2 text-right">Savdo</th>
                <th className="py-2 text-right">Kerak edi</th>
                <th className="py-2 text-right">Sanaldi</th>
                <th className="py-2 text-right">Farq</th>
                <th className="py-2 text-left pl-4">Kim</th>
                <th className="py-2 text-left">Izoh</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id} onClick={() => setDate(h.close_date)} className="border-b border-gray-200 cursor-pointer hover:bg-yellow-50">
                  <td className="py-2">{h.close_date}</td>
                  <td className="py-2 text-right tabular-nums">{won(Number((h.totals as { revenue?: number } | null)?.revenue || 0))}</td>
                  <td className="py-2 text-right tabular-nums">{won(h.cash_expected)}</td>
                  <td className="py-2 text-right tabular-nums">{h.cash_counted != null ? won(h.cash_counted) : "—"}</td>
                  <td className={`py-2 text-right tabular-nums font-semibold ${!h.diff ? "text-green-700" : h.diff > 0 ? "text-blue-700" : "text-red-600"}`}>
                    {h.diff == null ? "—" : h.diff === 0 ? "0" : (h.diff > 0 ? "+" : "−") + won(Math.abs(h.diff))}
                  </td>
                  <td className="py-2 pl-4 text-gray-500">{h.staff_name}</td>
                  <td className="py-2 text-gray-500">{h.note}</td>
                </tr>
              ))}
              {!history.length && (
                <tr>
                  <td colSpan={7} className="py-3 text-gray-400">
                    Hali yopilgan kun yo&apos;q
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
