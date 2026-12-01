"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { formatSeoulTime, seoulDateToUTCISOStart, todaySeoulDateKey } from "@/lib/dateUtils";
import { PAYMENT_LABELS, PaymentMethod, formatQty, won } from "@/lib/pos";

type Sale = {
  id: number;
  customer_name: string | null;
  total: number;
  payment_method: PaymentMethod;
  change_amount: number | null;
  bonus_earned: number;
  created_at: string;
};
type Item = { sale_id: number; product_name: string; quantity: number; line_total: number };

export default function HistoryModal({ onClose }: { onClose: () => void }) {
  const [sales, setSales] = useState<Sale[]>([]);
  const [items, setItems] = useState<Record<number, Item[]>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("pos_sales")
        .select("id, customer_name, total, payment_method, change_amount, bonus_earned, created_at")
        .gte("created_at", seoulDateToUTCISOStart(todaySeoulDateKey()))
        .order("created_at", { ascending: false });
      const list = (data as Sale[]) || [];
      setSales(list);
      if (list.length) {
        const { data: its } = await supabase
          .from("pos_sale_items")
          .select("sale_id, product_name, quantity, line_total")
          .in("sale_id", list.map((s) => s.id));
        const map: Record<number, Item[]> = {};
        for (const it of (its as Item[]) || []) (map[it.sale_id] ||= []).push(it);
        setItems(map);
      }
      setLoading(false);
    })();
  }, []);

  const byMethod = sales.reduce<Record<string, number>>((acc, s) => {
    acc[s.payment_method] = (acc[s.payment_method] || 0) + Number(s.total);
    return acc;
  }, {});
  const sum = sales.reduce((s, x) => s + Number(x.total), 0);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white text-gray-900 rounded-3xl shadow-2xl w-full max-w-3xl max-h-[92vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 sticky top-0 bg-white">
          <h2 className="text-xl font-bold">Bugungi savdolar</h2>
          <button onClick={onClose} className="w-10 h-10 rounded-xl bg-gray-100">✕</button>
        </div>
        <div className="p-6">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
            <div className="rounded-2xl bg-blue-50 p-3 col-span-2 md:col-span-1">
              <div className="text-xs text-gray-500">Jami ({sales.length} chek)</div>
              <div className="text-xl font-bold text-blue-700">{won(sum)}</div>
            </div>
            {(Object.keys(PAYMENT_LABELS) as PaymentMethod[]).map((m) => (
              <div key={m} className="rounded-2xl bg-gray-50 p-3">
                <div className="text-xs text-gray-500">{PAYMENT_LABELS[m]}</div>
                <div className="text-lg font-semibold">{won(byMethod[m] || 0)}</div>
              </div>
            ))}
          </div>
          {loading ? (
            <div className="text-gray-400">Yuklanmoqda...</div>
          ) : sales.length === 0 ? (
            <div className="text-gray-400">Bugun hali savdo yo&apos;q</div>
          ) : (
            <div className="space-y-2">
              {sales.map((s) => (
                <div key={s.id} className="rounded-xl border">
                  <button onClick={() => setOpen(open === s.id ? null : s.id)} className="w-full flex items-center justify-between p-3 text-left">
                    <span>
                      <b>#{s.id}</b> <span className="text-gray-500">{formatSeoulTime(s.created_at)}</span> · {s.customer_name || "Mehmon"}
                    </span>
                    <span>
                      <span className="text-sm text-gray-500 mr-3">{PAYMENT_LABELS[s.payment_method]}</span>
                      <b>{won(s.total)}</b>
                    </span>
                  </button>
                  {open === s.id && (
                    <ul className="px-4 pb-3 text-sm text-gray-700 space-y-1">
                      {(items[s.id] || []).map((it, i) => (
                        <li key={i} className="flex justify-between">
                          <span>
                            {it.product_name} × {formatQty(Number(it.quantity))}
                          </span>
                          <span>{won(it.line_total)}</span>
                        </li>
                      ))}
                      {s.bonus_earned > 0 && <li className="text-green-700">Bonus yozildi: {won(s.bonus_earned)}</li>}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
