"use client";

import { staffFetch } from "@/lib/supabaseStaff";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { formatSeoulDateTime } from "@/lib/dateUtils";
import { PAYMENT_LABELS, PaymentMethod, PosCustomer, maskPhone, won } from "@/lib/pos";

function Shell({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className={`bg-white text-gray-900 rounded-3xl shadow-2xl w-full ${wide ? "max-w-2xl" : "max-w-md"} max-h-[92vh] overflow-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 sticky top-0 bg-white">
          <h2 className="text-xl font-bold">{title}</h2>
          <button onClick={onClose} className="w-10 h-10 rounded-xl bg-gray-100">✕</button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

const inputCls = "w-full h-14 border-2 border-gray-200 focus:border-green-600 outline-none rounded-2xl px-4 text-lg bg-gray-50";

export function NewCustomerModal({ onClose, onCreated }: { onClose: () => void; onCreated: (c: PosCustomer) => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("010");
  const [discount, setDiscount] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await staffFetch("/api/pos/customer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          phone,
          discountPercent: Number(discount) || 0,
        }),
      });
      const json = await res.json();
      if (res.status === 409 && json.customer) {
        onCreated(json.customer);
        return;
      }
      if (!res.ok) throw new Error(json.error || "Xatolik");
      onCreated(json.customer);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title="Yangi mijoz" onClose={onClose}>
      <div className="space-y-4">
        <label className="block">
          <span className="text-sm text-gray-500">Ism</span>
          <input autoFocus className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block">
          <span className="text-sm text-gray-500">Telefon raqami</span>
          <input className={inputCls} inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} />
        </label>
        <label className="block">
          <span className="text-sm text-gray-500">Shaxsiy chegirma (%)</span>
          <input className={inputCls} inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
        </label>
        <p className="text-sm text-gray-400">
          Mijoz Mega ilovasidagi umumiy ro&apos;yxatga qo&apos;shiladi. Ilovaga shu raqam bilan &quot;Parolni tiklash&quot; orqali kirib, bonuslarini ko&apos;ra oladi.
        </p>
        {error && <div className="text-red-600">{error}</div>}
        <button
          onClick={save}
          disabled={busy || !name.trim() || phone.length < 10}
          className="w-full h-14 rounded-2xl bg-green-600 disabled:bg-gray-300 text-white text-lg font-bold"
        >
          {busy ? "Saqlanmoqda..." : "Saqlash"}
        </button>
      </div>
    </Shell>
  );
}

// Mijozning chegirmasi va bonusi.
// Chegirma — xariddan DARHOL ayiriladi (masalan doimiy ulgurji mijoz).
// Bonus — xariddan mijoz hisobiga TO'PLANADI, keyin to'lovda ishlatadi.
export function EditDiscountModal({
  customer,
  globalBonusPct = 0.5,
  onClose,
  onSaved,
}: {
  customer: PosCustomer;
  globalBonusPct?: number;
  onClose: () => void;
  onSaved: (c: PosCustomer) => void;
}) {
  const [discount, setDiscount] = useState(String(customer.discount_percent ?? 0));
  const [bonus, setBonus] = useState(customer.bonus_percent != null ? String(customer.bonus_percent) : "");
  const [busy, setBusy] = useState(false);

  const clamp = (v: string) => Math.min(Math.max(Number(v.replace(",", ".")) || 0, 0), 100);
  const discountV = clamp(discount);
  const bonusV = bonus.trim() === "" ? null : clamp(bonus);
  const effBonus = bonusV ?? globalBonusPct;
  const ex = 10000;

  const save = async () => {
    setBusy(true);
    const { error } = await supabase.from("profiles").update({ discount_percent: discountV, bonus_percent: bonusV }).eq("id", customer.id);
    setBusy(false);
    if (error)
      return alert(
        "Xato: " + error.message + (error.message.includes("bonus_percent") ? "\n\nAvval Supabase'da supabase_migration_customer_bonus.sql ni ishga tushiring." : "")
      );
    onSaved({ ...customer, discount_percent: discountV, bonus_percent: bonusV });
  };

  return (
    <Shell title={`${customer.name} — chegirma va bonus`} onClose={onClose}>
      <div className="space-y-5">
        <div className="rounded-2xl border-2 border-green-200 bg-green-50 p-4 space-y-3">
          <div>
            <div className="font-bold text-green-800">🎁 Bonus — hisobiga to&apos;planadi</div>
            <div className="text-xs text-green-700">Xarid narxi o&apos;zgarmaydi. Bonus mijozning hisobiga yig&apos;iladi, keyingi xaridlarda pul o&apos;rnida ishlatadi.</div>
          </div>
          <div className="flex gap-2 flex-wrap">
            <button
              onClick={() => setBonus("")}
              className={`h-11 px-3 rounded-xl text-sm font-semibold ${bonus.trim() === "" ? "bg-green-600 text-white" : "bg-white"}`}
            >
              Umumiy ({globalBonusPct}%)
            </button>
            {[0.5, 1, 2, 3, 5].map((p) => (
              <button key={p} onClick={() => setBonus(String(p))} className={`h-11 px-3 rounded-xl text-lg ${bonusV === p ? "bg-green-600 text-white" : "bg-white"}`}>
                {p}%
              </button>
            ))}
          </div>
          <input className={inputCls} inputMode="decimal" placeholder={`Umumiy: ${globalBonusPct}%`} value={bonus} onChange={(e) => setBonus(e.target.value)} />
        </div>

        <div className="rounded-2xl border-2 border-gray-200 p-4 space-y-3">
          <div>
            <div className="font-bold">🏷 Chegirma — darhol ayiriladi</div>
            <div className="text-xs text-gray-500">Har bir xariddan shu foiz darhol kamaytiriladi. Odatda 0% qoladi.</div>
          </div>
          <div className="flex gap-2 flex-wrap">
            {[0, 1, 2, 3, 5, 10].map((p) => (
              <button key={p} onClick={() => setDiscount(String(p))} className={`h-11 px-3 rounded-xl text-lg ${discountV === p ? "bg-gray-900 text-white" : "bg-gray-100"}`}>
                {p}%
              </button>
            ))}
          </div>
          <input className={inputCls} inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
        </div>

        <div className="rounded-xl bg-slate-50 p-3 text-sm">
          Masalan {ex.toLocaleString("en-US")}₩ lik xarid: mijoz to&apos;laydi <b>{Math.round(ex * (1 - discountV / 100)).toLocaleString("en-US")}₩</b>, hisobiga
          tushadi <b className="text-green-700">+{Math.floor((ex * (1 - discountV / 100) * effBonus) / 100).toLocaleString("en-US")}₩ bonus</b>
        </div>

        <button onClick={save} disabled={busy} className="w-full h-14 rounded-2xl bg-green-600 disabled:bg-gray-300 text-white text-lg font-bold">
          Saqlash
        </button>
      </div>
    </Shell>
  );
}

type DebtRow = { id: number; sale_id: number | null; amount: number; payment_method: string | null; comment: string | null; created_at: string };
type SaleItemRow = { sale_id: number; product_name: string; quantity: number; line_total: number };

export function DebtModal({
  customer,
  onClose,
  onChanged,
}: {
  customer: PosCustomer;
  onClose: () => void;
  onChanged: (newDebt: number) => void;
}) {
  const [rows, setRows] = useState<DebtRow[]>([]);
  const [items, setItems] = useState<Record<number, SaleItemRow[]>>({});
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [busy, setBusy] = useState(false);
  const [debt, setDebt] = useState(Number(customer.debt_balance) || 0);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from("customer_debts")
      .select("id, sale_id, amount, payment_method, comment, created_at")
      .eq("customer_id", customer.id)
      .order("created_at", { ascending: false })
      .limit(200);
    const list = (data as DebtRow[]) || [];
    setRows(list);
    const saleIds = list.map((r) => r.sale_id).filter((x): x is number => !!x);
    if (saleIds.length) {
      const { data: its } = await supabase
        .from("pos_sale_items")
        .select("sale_id, product_name, quantity, line_total")
        .in("sale_id", saleIds);
      const map: Record<number, SaleItemRow[]> = {};
      for (const it of (its as SaleItemRow[]) || []) (map[it.sale_id] ||= []).push(it);
      setItems(map);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer.id]);

  const pay = async () => {
    const value = Math.round(Number(amount) || 0);
    if (value <= 0) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("pos_pay_debt", {
      p_customer: customer.id,
      p_amount: value,
      p_method: method,
      p_comment: `Qarz to'landi (${PAYMENT_LABELS[method]})`,
    });
    setBusy(false);
    if (error) return alert("Xato: " + error.message);
    const newDebt = Number(data) || 0;
    setDebt(newDebt);
    setAmount("");
    onChanged(newDebt);
    load();
  };

  return (
    <Shell title={`${customer.name} (${maskPhone(customer.phone)}) — qarz daftari`} onClose={onClose} wide>
      <div className={`rounded-2xl p-4 mb-4 ${debt > 0 ? "bg-red-50" : "bg-green-50"}`}>
        <div className="text-sm text-gray-500">Joriy qarz</div>
        <div className={`text-4xl font-extrabold ${debt > 0 ? "text-red-600" : "text-green-700"}`}>{won(debt)}</div>
      </div>

      {debt > 0 && (
        <div className="rounded-2xl border p-4 mb-5 space-y-3">
          <div className="font-semibold">Qarzni to&apos;lash</div>
          <div className="flex gap-2">
            <input className={inputCls} inputMode="numeric" placeholder="Summa" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
            <button onClick={() => setAmount(String(debt))} className="px-4 rounded-2xl bg-gray-100 whitespace-nowrap">Hammasi</button>
          </div>
          <div className="flex gap-2">
            {(["cash", "transfer", "card"] as PaymentMethod[]).map((m) => (
              <button key={m} onClick={() => setMethod(m)} className={`flex-1 h-12 rounded-xl ${method === m ? "bg-green-600 text-white" : "bg-gray-100"}`}>
                {PAYMENT_LABELS[m]}
              </button>
            ))}
          </div>
          <button onClick={pay} disabled={busy || !Number(amount)} className="w-full h-14 rounded-2xl bg-green-600 disabled:bg-gray-300 text-white text-lg font-bold">
            {busy ? "..." : "To'lovni yozish"}
          </button>
        </div>
      )}

      <div className="font-semibold mb-2">Tarix</div>
      {loading ? (
        <div className="text-gray-400">Yuklanmoqda...</div>
      ) : rows.length === 0 ? (
        <div className="text-gray-400">Qarz tarixi yo&apos;q</div>
      ) : (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.id} className="rounded-xl border p-3">
              <div className="flex justify-between">
                <span className="text-gray-500 text-sm">{formatSeoulDateTime(r.created_at)}</span>
                <span className={`font-bold ${r.amount > 0 ? "text-red-600" : "text-green-700"}`}>
                  {r.amount > 0 ? "+" : "−"}
                  {won(Math.abs(r.amount))}
                </span>
              </div>
              <div className="text-sm">{r.comment}</div>
              {r.sale_id && items[r.sale_id] && (
                <ul className="text-sm text-gray-600 mt-1 list-disc pl-5">
                  {items[r.sale_id].map((it, i) => (
                    <li key={i}>
                      {it.product_name} × {it.quantity} — {won(it.line_total)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}
