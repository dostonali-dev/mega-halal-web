"use client";

import { useEffect, useState } from "react";
import { PAYMENT_LABELS, PaymentMethod, PosCustomer, num, won } from "@/lib/pos";

const BILLS = [1000, 5000, 10000, 50000];
const COINS = [100, 500];

export type PaymentResult = {
  method: PaymentMethod;
  cashReceived: number | null;
  change: number | null;
  bonusUsed: number;
  total: number;
};

type Props = {
  total: number;
  customer: PosCustomer | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (r: PaymentResult) => void;
};

const METHOD_ICONS: Record<PaymentMethod, string> = { cash: "💵", transfer: "🏦", card: "💳", debt: "📒" };

export default function PaymentModal({ total, customer, busy, onClose, onConfirm }: Props) {
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [received, setReceived] = useState(0);
  const [useBonus, setUseBonus] = useState(false);

  const bonusAvailable = Math.floor(Number(customer?.bonus_balance) || 0);
  const bonusUsed = useBonus ? Math.floor(Math.min(bonusAvailable, total) / 10) * 10 : 0;
  const due = total - bonusUsed;
  const change = received - due;
  const debtBlocked = method === "debt" && !customer;
  const cashShort = method === "cash" && received < due;
  const canConfirm = !busy && !debtBlocked && !cashShort && due >= 0;

  const confirm = () => {
    if (!canConfirm) return;
    onConfirm({
      method,
      cashReceived: method === "cash" ? received : null,
      change: method === "cash" ? change : null,
      bonusUsed,
      total: due,
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inInput = (e.target as HTMLElement)?.tagName === "INPUT";
      if (e.key === "Escape") onClose();
      else if (e.key === "Enter") {
        e.preventDefault();
        confirm();
      } else if (inInput) {
        // summa katagiga yozilyapti — raqamlarni input o'zi qabul qiladi
      } else if (method === "cash" && /^[0-9]$/.test(e.key)) {
        setReceived((r) => Math.min(r * 10 + Number(e.key), 100_000_000));
      } else if (method === "cash" && e.key === "Backspace") {
        setReceived((r) => Math.floor(r / 10));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[95vh] overflow-auto text-gray-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <h2 className="text-2xl font-bold">To&apos;lov</h2>
          <button onClick={onClose} className="w-11 h-11 rounded-xl bg-gray-100 text-xl">✕</button>
        </div>

        <div className="grid md:grid-cols-[220px_1fr] gap-4 sm:gap-5 p-4 sm:p-6">
          <div className="grid grid-cols-2 md:grid-cols-1 gap-3 content-start">
            {(Object.keys(PAYMENT_LABELS) as PaymentMethod[]).map((m) => (
              <button
                key={m}
                onClick={() => setMethod(m)}
                className={`h-14 sm:h-16 rounded-2xl text-base sm:text-lg font-semibold border-2 flex items-center gap-2 sm:gap-3 px-3 sm:px-4 ${
                  method === m ? "border-green-600 bg-green-50 text-green-800" : "border-gray-200 bg-white"
                }`}
              >
                <span className="text-2xl">{METHOD_ICONS[m]}</span>
                {PAYMENT_LABELS[m]}
              </button>
            ))}
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl bg-gray-50 p-4 flex items-end justify-between">
              <div>
                <div className="text-sm text-gray-500">To&apos;lov summasi</div>
                <div className="text-3xl sm:text-4xl font-extrabold text-blue-700">{won(due)}</div>
              </div>
              {bonusUsed > 0 && (
                <div className="text-right text-sm text-gray-500">
                  {won(total)}
                  <br />
                  bonus: −{won(bonusUsed)}
                </div>
              )}
            </div>

            {customer && bonusAvailable > 0 && (
              <label className="flex items-center gap-3 rounded-2xl border p-3 cursor-pointer select-none">
                <input type="checkbox" className="w-6 h-6" checked={useBonus} onChange={(e) => setUseBonus(e.target.checked)} />
                <span className="text-lg">
                  Bonusdan ishlatish <b>({won(bonusAvailable)} bor)</b>
                </span>
              </label>
            )}

            {method === "cash" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="rounded-2xl border p-4 block cursor-text">
                    <div className="text-sm text-gray-500">Mijoz berdi</div>
                    <div className="flex items-baseline">
                      <span className="text-2xl sm:text-3xl font-bold">₩</span>
                      <input
                        value={received ? received.toLocaleString("en-US") : ""}
                        onChange={(e) => setReceived(Math.min(Number(e.target.value.replace(/\D/g, "")) || 0, 100_000_000))}
                        inputMode="numeric"
                        placeholder="0"
                        className="w-full min-w-0 bg-transparent outline-none text-2xl sm:text-3xl font-bold select-text"
                      />
                    </div>
                  </label>
                  <div className={`rounded-2xl p-4 ${cashShort ? "bg-red-50" : "bg-green-50"}`}>
                    <div className="text-sm text-gray-500">{cashShort ? "Yetmayapti" : "Qaytim"}</div>
                    <div className={`text-2xl sm:text-4xl font-extrabold ${cashShort ? "text-red-600" : "text-green-700"}`}>
                      {won(Math.abs(change))}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-2 sm:gap-3">
                  {BILLS.map((b) => (
                    <button
                      key={b}
                      onClick={() => setReceived((r) => r + b)}
                      className="h-16 sm:h-20 rounded-2xl bg-emerald-600 active:bg-emerald-700 text-white text-lg sm:text-2xl font-bold shadow"
                    >
                      {num(b)}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-4 gap-2 sm:gap-3">
                  {COINS.map((c) => (
                    <button key={c} onClick={() => setReceived((r) => r + c)} className="h-14 rounded-2xl bg-amber-100 text-amber-900 text-xl font-semibold">
                      +{c}
                    </button>
                  ))}
                  <button onClick={() => setReceived(due)} className="h-14 rounded-2xl bg-blue-100 text-blue-800 text-sm sm:text-lg font-semibold leading-tight">
                    Aniq summa
                  </button>
                  <button onClick={() => setReceived(0)} className="h-14 rounded-2xl bg-gray-100 text-sm sm:text-lg font-semibold">
                    Tozalash
                  </button>
                </div>
                <p className="hidden sm:block text-sm text-gray-400">Kupyura tugmasini necha marta bossangiz, shuncha qo&apos;shiladi. Summani klaviaturadan yoki &quot;Mijoz berdi&quot; katagini bosib yozsa ham bo&apos;ladi.</p>
              </>
            )}

            {method === "card" && (
              <div className="rounded-2xl bg-blue-50 p-4 text-lg">
                💳 Kartani koreys POS terminalida <b>{won(due)}</b> ga o&apos;tkazing, keyin &quot;Tasdiqlash&quot;ni bosing.
              </div>
            )}
            {method === "transfer" && (
              <div className="rounded-2xl bg-blue-50 p-4 text-lg">🏦 Mijoz <b>{won(due)}</b> o&apos;tkazganini tekshirib, &quot;Tasdiqlash&quot;ni bosing.</div>
            )}
            {method === "debt" &&
              (customer ? (
                <div className="rounded-2xl bg-amber-50 p-4 text-lg">
                  📒 <b>{customer.name}</b> qarziga <b>{won(due)}</b> yoziladi. Hozirgi qarzi: {won(customer.debt_balance)} → yangi:{" "}
                  <b>{won((Number(customer.debt_balance) || 0) + due)}</b>
                </div>
              ) : (
                <div className="rounded-2xl bg-red-50 p-4 text-lg text-red-700">Qarzga berish uchun avval o&apos;ngdagi ro&apos;yxatdan mijozni tanlang.</div>
              ))}

            <button
              onClick={confirm}
              disabled={!canConfirm}
              className="w-full h-16 sm:h-20 rounded-2xl bg-green-600 disabled:bg-gray-300 text-white text-2xl font-bold shadow-lg"
            >
              {busy ? "Saqlanmoqda..." : "✓ Tasdiqlash (Enter)"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
