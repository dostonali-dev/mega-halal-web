"use client";

import { useEffect, useState } from "react";
import { BILLS, PosShift, closeShift, dateTime, fetchLastLeft, hhmm, openShift } from "@/lib/posShift";

const won = (v: number) => "₩" + Math.round(Number(v) || 0).toLocaleString("en-US");
const digits = (s: string) => s.replace(/\D/g, "");

function Backdrop({ children }: { children: React.ReactNode }) {
  return <div className="fixed inset-0 z-[70] bg-slate-900/70 flex items-center justify-center p-3">{children}</div>;
}

// Smena ochilmaguncha kassa ishlamaydi
export function OpenShiftModal({
  staffId,
  staffName,
  onOpened,
  onLogout,
}: {
  staffId: string | null;
  staffName: string | null;
  onOpened: (s: PosShift) => void;
  onLogout: () => void;
}) {
  const [prevLeft, setPrevLeft] = useState<number | null>(null);
  const [opening, setOpening] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchLastLeft().then((v) => {
      setPrevLeft(v);
      if (v != null) setOpening(String(v));
    });
  }, []);

  const submit = async () => {
    setBusy(true);
    try {
      onOpened(await openShift(staffId, staffName, Number(opening) || 0));
    } catch (e) {
      alert("Smena ochilmadi: " + (e as Error).message);
    }
    setBusy(false);
  };

  return (
    <Backdrop>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4">
        <div>
          <div className="text-sm text-gray-500">Salom, {staffName}!</div>
          <h2 className="text-2xl font-black">▶ Smenani ochish</h2>
        </div>
        <label className="block">
          <span className="text-sm text-gray-600">Kassadagi boshlang&apos;ich naqd pul</span>
          <input
            autoFocus
            value={opening ? Number(opening).toLocaleString("en-US") : ""}
            onChange={(e) => setOpening(digits(e.target.value))}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            inputMode="numeric"
            placeholder="0"
            className="w-full h-14 border-2 rounded-xl px-4 text-right text-2xl font-bold mt-1 select-text"
          />
        </label>
        <p className="text-sm text-gray-500">
          {prevLeft != null ? (
            <>
              Oldingi smena kassada <b>{won(prevLeft)}</b>{" "}qoldirgan. Pulni sanab tekshiring — boshqacha bo&apos;lsa, haqiqiy summani yozing.
            </>
          ) : (
            "Kassadagi pulni sanab yozing."
          )}
        </p>
        <button onClick={submit} disabled={busy} className="w-full h-14 rounded-2xl bg-green-600 disabled:bg-gray-300 text-white text-lg font-bold">
          {busy ? "…" : "▶ Smenani ochish"}
        </button>
        <button onClick={onLogout} className="w-full h-11 rounded-xl bg-gray-100 font-semibold text-gray-600">
          Boshqa xodim kiradi (chiqish)
        </button>
      </div>
    </Backdrop>
  );
}

// Boshqa xodimning smenasi ochiq qolgan
export function ForeignShiftModal({
  shift,
  isOwner,
  onCloseIt,
  onContinue,
  onLogout,
}: {
  shift: PosShift;
  isOwner: boolean;
  onCloseIt: () => void;
  onContinue: () => void;
  onLogout: () => void;
}) {
  return (
    <Backdrop>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4">
        <h2 className="text-2xl font-black">⚠️ Smena ochiq</h2>
        <p className="text-gray-600">
          <b>{shift.staff_name}</b> ning smenasi ({dateTime(shift.opened_at)} dan) hali yopilmagan. Yangi smena ochish uchun avval shu smenani yopish kerak: kassadagi pul
          sanaladi.
        </p>
        <button onClick={onCloseIt} className="w-full h-14 rounded-2xl bg-gray-900 text-white text-lg font-bold">
          🔒 {shift.staff_name} smenasini yopish
        </button>
        {isOwner && (
          <button onClick={onContinue} className="w-full h-12 rounded-xl bg-amber-50 text-amber-800 font-semibold">
            Shu smenada davom etish (faqat ega)
          </button>
        )}
        <button onClick={onLogout} className="w-full h-11 rounded-xl bg-gray-100 font-semibold text-gray-600">
          Chiqish
        </button>
      </div>
    </Backdrop>
  );
}

// Smenani yopish — "ko'r sanash": kassir kutilgan summani ko'rmaydi
export function CloseShiftModal({
  shift,
  closedBy,
  openItems,
  onCancel,
  onClosed,
}: {
  shift: PosShift;
  closedBy: string | null;
  openItems: number;
  onCancel?: () => void;
  onClosed: (s: PosShift) => void;
}) {
  const [bills, setBills] = useState<Record<number, string>>({});
  const [manual, setManual] = useState("");
  const [left, setLeft] = useState(String(Math.round(Number(shift.opening_cash) || 0)));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const billSum = BILLS.reduce((s, b) => s + b * (Number(bills[b]) || 0), 0);
  const counted = manual !== "" ? Number(manual) : billSum;
  const leftNum = Math.min(Number(left) || 0, counted);

  const submit = async () => {
    if (manual === "" && billSum === 0 && !confirm("Kassada pul yo'qmi (0 won)?")) return;
    if (!confirm(`Sanaldi: ${won(counted)}\nKassada qoladi: ${won(leftNum)}\nOlib ketiladi: ${won(counted - leftNum)}\n\nSmena yopilsinmi?`)) return;
    setBusy(true);
    try {
      const b: Record<string, number> = {};
      BILLS.forEach((x) => Number(bills[x]) && (b[x] = Number(bills[x])));
      onClosed(await closeShift(shift.id, counted, leftNum, b, note, closedBy));
    } catch (e) {
      alert("Smena yopilmadi: " + (e as Error).message);
    }
    setBusy(false);
  };

  return (
    <Backdrop>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[94vh] overflow-auto p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-black">🔒 Smenani yopish</h2>
            <div className="text-sm text-gray-500">
              {shift.staff_name} · {hhmm(shift.opened_at)} dan · Smena #{shift.id}
            </div>
          </div>
          {onCancel && (
            <button onClick={onCancel} className="w-10 h-10 rounded-xl bg-gray-100 shrink-0">
              ✕
            </button>
          )}
        </div>
        {openItems > 0 && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">
            Ochiq savdolarda {openItems} ta mahsulot turibdi. Ular to&apos;lanmagan — keyingi kassirga o&apos;tadi.
          </div>
        )}
        <div>
          <div className="text-sm text-gray-600 mb-2">Kassadagi pulni sanang:</div>
          <div className="grid grid-cols-3 gap-2">
            {BILLS.map((b) => (
              <label key={b} className="text-xs text-gray-500">
                {b.toLocaleString("en-US")} ×
                <input
                  value={bills[b] || ""}
                  onChange={(e) => {
                    setBills({ ...bills, [b]: digits(e.target.value) });
                    setManual("");
                  }}
                  inputMode="numeric"
                  placeholder="0"
                  className="w-full h-12 border-2 rounded-xl px-3 text-right text-lg text-gray-900 select-text"
                />
              </label>
            ))}
          </div>
        </div>
        <label className="flex items-center justify-between gap-3">
          <span className="font-semibold">Sanalgan jami</span>
          <input
            value={(manual !== "" ? Number(manual) : billSum) ? (manual !== "" ? Number(manual) : billSum).toLocaleString("en-US") : ""}
            onChange={(e) => setManual(digits(e.target.value))}
            inputMode="numeric"
            placeholder="0"
            className="w-44 h-14 border-2 rounded-xl px-3 text-right text-2xl font-black select-text"
          />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span className="text-gray-600">Kassada qoldiriladi (keyingi smenaga)</span>
          <input
            value={left ? Number(left).toLocaleString("en-US") : ""}
            onChange={(e) => setLeft(digits(e.target.value))}
            inputMode="numeric"
            placeholder="0"
            className="w-44 h-12 border-2 rounded-xl px-3 text-right text-lg font-bold select-text"
          />
        </label>
        <div className="flex justify-between text-lg">
          <span className="text-gray-600">Olib ketiladi</span>
          <b className="tabular-nums">{won(counted - leftNum)}</b>
        </div>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Izoh (ixtiyoriy)" className="w-full h-11 border-2 rounded-xl px-3 select-text" />
        <button onClick={submit} disabled={busy} className="w-full h-14 rounded-2xl bg-gray-900 disabled:bg-gray-300 text-white text-lg font-bold">
          {busy ? "…" : "🔒 Smenani yopish"}
        </button>
        <p className="text-xs text-gray-400 text-center">Kutilgan summa va farqni faqat rahbar hisobotda ko&apos;radi.</p>
      </div>
    </Backdrop>
  );
}

// Smena yopildi — chek va chiqish
export function ShiftClosedModal({ shift, showDiff, onPrint, onFinish }: { shift: PosShift; showDiff: boolean; onPrint: () => void; onFinish: () => void }) {
  const t = shift.totals;
  const counted = Number(shift.cash_counted || 0);
  const left = Number(shift.cash_left || 0);
  const diff = Number(shift.diff || 0);
  return (
    <Backdrop>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4 text-center">
        <div className="text-5xl">✅</div>
        <h2 className="text-2xl font-black">Smena yopildi</h2>
        <div className="text-gray-500">
          {shift.staff_name} · {hhmm(shift.opened_at)}–{hhmm(shift.closed_at)} · {t?.count || 0} ta chek
        </div>
        <div className="rounded-2xl bg-gray-50 p-4 text-left space-y-1.5">
          <div className="flex justify-between">
            <span className="text-gray-600">Sanaldi</span>
            <b>{won(counted)}</b>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-600">Kassada qoldi</span>
            <b>{won(left)}</b>
          </div>
          <div className="flex justify-between text-lg">
            <span className="text-gray-600">Olib ketiladi</span>
            <b>{won(counted - left)}</b>
          </div>
          {showDiff && (
            <div className={`flex justify-between pt-2 border-t border-gray-200 font-bold ${diff === 0 ? "text-green-700" : diff > 0 ? "text-blue-700" : "text-red-600"}`}>
              <span>Farq (kerak edi {won(Number(shift.cash_expected || 0))})</span>
              <span>{diff === 0 ? "✓ 0" : (diff > 0 ? "+" : "−") + won(Math.abs(diff))}</span>
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={onPrint} className="h-14 rounded-2xl bg-gray-100 font-bold">
            🧾 Chek chiqarish
          </button>
          <button onClick={onFinish} className="h-14 rounded-2xl bg-green-600 text-white font-bold">
            ✓ Tugatish
          </button>
        </div>
        <p className="text-xs text-gray-400">&quot;Tugatish&quot; bosilsa — tizimdan chiqiladi, keyingi kassir o&apos;z logini bilan kiradi.</p>
      </div>
    </Backdrop>
  );
}
