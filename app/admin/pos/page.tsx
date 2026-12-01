"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { seoulDateToUTCISOStart, todaySeoulDateKey } from "@/lib/dateUtils";
import {
  CartLine,
  CartTab,
  PAYMENT_LABELS,
  PosCustomer,
  PosProduct,
  cartTotals,
  formatQty,
  lineTotal,
  maskPhone,
  newTab,
  num,
  parseScaleBarcode,
  productPrice,
  won,
} from "@/lib/pos";
import { DISPLAY_CHANNEL, DisplayMessage } from "@/lib/posDisplay";
import { ReceiptData, printReceipt } from "@/lib/posReceipt";
import PaymentModal, { PaymentResult } from "./PaymentModal";
import HistoryModal from "./HistoryModal";
import { DebtModal, EditDiscountModal, NewCustomerModal } from "./CustomerModals";

const TABS_KEY = "megaPosTabs";
const ACTIVE_KEY = "megaPosActiveTab";

type Toast = { text: string; kind: "ok" | "error" };
type LastSale = {
  id: number;
  total: number;
  change: number | null;
  method: string;
  bonusEarned: number;
  customer: string | null;
  receipt: ReceiptData;
  printed: boolean;
};

function beep(ok: boolean) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 1200 : 300;
    g.gain.value = 0.08;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.06 : 0.35));
    o.onended = () => ctx.close();
  } catch {
    /* ovoz shart emas */
  }
}

function isTypingTarget(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
}

export default function PosPage() {
  const router = useRouter();
  const [checkedLogin, setCheckedLogin] = useState(false);

  const [products, setProducts] = useState<PosProduct[]>([]);
  const [customers, setCustomers] = useState<PosCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [todayCount, setTodayCount] = useState(0);
  const [storeName, setStoreName] = useState("Mega supermarket");

  // Savdo tablari localStorage'da saqlanadi - sahifa yangilansa yoki
  // kompyuter o'chib-yonsa ham kutib turgan savdolar yo'qolmaydi.
  const [tabs, setTabs] = useState<CartTab[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = JSON.parse(localStorage.getItem(TABS_KEY) || "[]");
      if (Array.isArray(saved) && saved.length) return saved as CartTab[];
    } catch {
      /* buzilgan bo'lsa yangidan boshlaymiz */
    }
    return [newTab(1)];
  });
  const [activeId, setActiveId] = useState(() => {
    if (typeof window === "undefined") return "";
    return localStorage.getItem(ACTIVE_KEY) || "";
  });
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const [scanValue, setScanValue] = useState("");
  const [productQuery, setProductQuery] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [padTarget, setPadTarget] = useState<"qty" | "customer">("qty");
  const [padBuffer, setPadBuffer] = useState("");
  const [editQuick, setEditQuick] = useState(false);

  const [showPayment, setShowPayment] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [editCustomer, setEditCustomer] = useState<PosCustomer | null>(null);
  const [debtCustomer, setDebtCustomer] = useState<PosCustomer | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [lastSale, setLastSale] = useState<LastSale | null>(null);

  const scanRef = useRef<HTMLInputElement>(null);
  const lastSaleRef = useRef<LastSale | null>(null);
  useEffect(() => {
    lastSaleRef.current = lastSale;
  }, [lastSale]);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // --- Kirish tekshiruvi (boshqa admin sahifalari kabi) ---
  useEffect(() => {
    if (localStorage.getItem("adminLoggedIn") !== "true") router.push("/admin");
    else setCheckedLogin(true);
  }, [router]);

  useEffect(() => {
    if (tabs.length) {
      localStorage.setItem(TABS_KEY, JSON.stringify(tabs));
      localStorage.setItem(ACTIVE_KEY, activeId);
    }
  }, [tabs, activeId]);

  const showToast = useCallback((text: string, kind: Toast["kind"] = "ok") => {
    setToast({ text, kind });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), kind === "error" ? 3500 : 1800);
  }, []);

  const focusScan = useCallback(() => {
    setTimeout(() => scanRef.current?.focus(), 0);
  }, []);

  // --- Ma'lumotlarni yuklash ---
  const loadData = useCallback(async () => {
    try {
      const [prods, custs, countRes, settingsRes] = await Promise.all([
        fetchAllRows<PosProduct>("products", "id", true),
        fetchAllRows<PosCustomer>("profiles", "created_at", false),
        supabase
          .from("pos_sales")
          .select("id", { count: "exact", head: true })
          .neq("status", "cancelled")
          .gte("created_at", seoulDateToUTCISOStart(todaySeoulDateKey())),
        supabase.from("pos_settings").select("store_name").eq("id", 1).maybeSingle(),
      ]);
      if (settingsRes.data?.store_name) setStoreName(settingsRes.data.store_name);
      setProducts(prods);
      setCustomers(custs);
      setTodayCount(countRes.count || 0);
      setLoadError(countRes.error ? "Bazada POS jadvallari topilmadi — supabase_migration_pos.sql ni ishga tushiring." : "");
    } catch (e) {
      console.error(e);
      setLoadError("Ma'lumotlarni yuklab bo'lmadi. Internetni tekshiring.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!checkedLogin) return;
    loadData();
    const t = setInterval(loadData, 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [checkedLogin, loadData]);

  const barcodeMap = useMemo(() => {
    const m = new Map<string, PosProduct>();
    for (const p of products) {
      for (const code of String(p.product_code || "").split(/[,;\s]+/)) {
        if (code) m.set(code, p);
      }
    }
    return m;
  }, [products]);

  const quickProducts = useMemo(
    () =>
      products
        .filter((p) => p.pos_quick)
        .sort((a, b) => (a.pos_quick_order ?? 9999) - (b.pos_quick_order ?? 9999) || a.name.localeCompare(b.name)),
    [products]
  );

  const active = tabs.find((t) => t.id === activeId) || tabs[0];
  const totals = active ? cartTotals(active) : null;

  // --- Mijoz ekrani (ikkinchi monitor) bilan aloqa ---
  const channelRef = useRef<BroadcastChannel | null>(null);
  const displayStateRef = useRef<DisplayMessage | null>(null);
  const displayState: DisplayMessage | null =
    active && totals
      ? {
          type: "state",
          lines: active.lines.map((l) => ({
            key: l.key,
            name: l.name,
            qty: l.qty,
            unitPrice: l.unitPrice,
            total: lineTotal(l),
            discount: Math.round(l.unitPrice * l.qty) - lineTotal(l),
          })),
          subtotal: totals.subtotal,
          discount: totals.itemDiscount + totals.customerDiscount,
          total: totals.total,
          count: totals.count,
          customer: active.customer
            ? {
                name: active.customer.name,
                discountPct: Number(active.customer.discount_percent) || 0,
                bonus: Number(active.customer.bonus_balance) || 0,
              }
            : null,
        }
      : null;
  const displayKey = JSON.stringify(displayState);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel(DISPLAY_CHANNEL);
    channelRef.current = ch;
    ch.onmessage = (e: MessageEvent<DisplayMessage>) => {
      if (e.data?.type === "hello" && displayStateRef.current) ch.postMessage(displayStateRef.current);
    };
    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, []);

  useEffect(() => {
    displayStateRef.current = displayState;
    if (displayState) channelRef.current?.postMessage(displayState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayKey]);

  const openCustomerDisplay = async () => {
    const url = "/admin/pos/ekran";
    let features = "popup,width=1280,height=800";
    // Chrome'da ruxsat berilsa, oynani avtomatik ravishda ikkinchi monitorga qo'yamiz
    try {
      const w = window as unknown as {
        getScreenDetails?: () => Promise<{ screens: { isPrimary: boolean; availLeft: number; availTop: number; availWidth: number; availHeight: number }[] }>;
      };
      if (w.getScreenDetails) {
        const details = await w.getScreenDetails();
        const other = details.screens.find((sc) => !sc.isPrimary);
        if (other) {
          features = `popup,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
        }
      }
    } catch {
      /* ruxsat berilmasa - oddiy oyna ochiladi, qo'lda suriladi */
    }
    window.open(url, "megaPosDisplay", features);
    focusScan();
  };

  const updateActive = useCallback(
    (fn: (t: CartTab) => CartTab) => {
      setTabs((prev) => prev.map((t) => (t.id === (active?.id ?? "") ? fn(t) : t)));
    },
    [active?.id]
  );

  // --- Savatga qo'shish ---
  const addProduct = useCallback(
    (p: PosProduct, qty = 1, priceOverride?: number) => {
      const unitPrice = priceOverride ?? productPrice(p);
      let selected = "";
      updateActive((t) => {
        const existing = priceOverride == null ? t.lines.find((l) => l.productId === p.id && l.unitPrice === unitPrice) : undefined;
        if (existing) {
          selected = existing.key;
          return { ...t, lines: t.lines.map((l) => (l.key === existing.key ? { ...l, qty: l.qty + qty } : l)) };
        }
        const line: CartLine = {
          key: Math.random().toString(36).slice(2),
          productId: p.id,
          name: p.name,
          barcode: p.product_code || null,
          unitPrice,
          qty,
          discountWon: 0,
          discountPct: 0,
        };
        selected = line.key;
        return { ...t, lines: [...t.lines, line] };
      });
      setTimeout(() => setSelectedKey(selected), 0);
      setPadTarget("qty");
      setPadBuffer("");
      setLastSale(null);
      beep(true);
    },
    [updateActive]
  );

  const handleScan = (raw: string) => {
    const code = raw.trim();
    setScanValue("");
    if (!code) return;
    const p = barcodeMap.get(code);
    if (p) return addProduct(p);
    const scale = parseScaleBarcode(code);
    if (scale) {
      const sp = barcodeMap.get(scale.plu);
      if (sp) return addProduct(sp, 1, scale.price);
    }
    beep(false);
    showToast(`Shtrix-kod topilmadi: ${code}`, "error");
  };

  const updateLine = (key: string, patch: Partial<CartLine>) =>
    updateActive((t) => ({ ...t, lines: t.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));

  const removeLine = (key: string) => {
    updateActive((t) => ({ ...t, lines: t.lines.filter((l) => l.key !== key) }));
    if (selectedKey === key) setSelectedKey(null);
    focusScan();
  };

  // --- Klaviatura bilan boshqarish ---
  // ↑/↓ — qator tanlash, son + Enter — tanlangan qator miqdori,
  // Delete — qatorni o'chirish, +/− — miqdorni 1 taga o'zgartirish, Esc — bekor.
  // Skaner juda tez "yozadi" (belgilar orasi ~5–30 ms), odam esa sekin —
  // shu farq bo'yicha shtrix-kod va qo'lda terilgan miqdor ajratiladi.
  const navKeyRef = useRef<(e: KeyboardEvent) => boolean>(() => false);
  const typingStats = useRef<{ first: number; last: number; count: number }>({ first: 0, last: 0, count: 0 });

  const moveSelection = (dir: -1 | 1) => {
    const lines = active?.lines || [];
    if (!lines.length) return;
    const idx = lines.findIndex((l) => l.key === selectedKey);
    const next = idx < 0 ? (dir === 1 ? 0 : lines.length - 1) : Math.min(Math.max(idx + dir, 0), lines.length - 1);
    setSelectedKey(lines[next].key);
    setPadTarget("qty");
    setPadBuffer("");
  };

  const changeSelectedQty = (delta: number) => {
    const line = active?.lines.find((l) => l.key === selectedKey);
    if (!line) return;
    const q = Math.round((line.qty + delta) * 1000) / 1000;
    if (q <= 0) removeSelected();
    else updateLine(line.key, { qty: q });
  };

  const removeSelected = () => {
    const lines = active?.lines || [];
    const idx = lines.findIndex((l) => l.key === selectedKey);
    if (idx < 0) return;
    const next = lines[idx + 1] || lines[idx - 1] || null;
    updateActive((t) => ({ ...t, lines: t.lines.filter((l) => l.key !== lines[idx].key) }));
    setSelectedKey(next ? next.key : null);
  };

  // Shtrix maydonida Enter bosilganda: tez terilgan bo'lsa — shtrix-kod;
  // sekin terilgan kichik son bo'lsa va qator tanlangan bo'lsa — miqdor.
  const submitScanField = () => {
    const raw = scanValue.trim();
    const st = typingStats.current;
    const avg = st.count > 1 ? (st.last - st.first) / (st.count - 1) : 999;
    const fromScanner = st.count >= 4 && avg < 40;
    typingStats.current = { first: 0, last: 0, count: 0 };
    const qtyLike = /^\d{1,3}([.,]\d{1,3})?$/.test(raw);
    if (!fromScanner && qtyLike && selectedKey && active?.lines.some((l) => l.key === selectedKey)) {
      const v = parseFloat(raw.replace(",", "."));
      setScanValue("");
      if (v > 0) updateLine(selectedKey, { qty: v });
      else removeSelected();
      return;
    }
    handleScan(raw);
  };

  // true qaytarsa — tugma ishlatildi
  const handleNavKey = (e: React.KeyboardEvent | KeyboardEvent, fieldEmpty: boolean) => {
    if (e.key === "ArrowDown") moveSelection(1);
    else if (e.key === "ArrowUp") moveSelection(-1);
    else if (e.key === "Delete" && fieldEmpty) removeSelected();
    else if ((e.key === "+" || e.key === "Add") && fieldEmpty && selectedKey) changeSelectedQty(1);
    else if ((e.key === "-" || e.key === "Subtract") && fieldEmpty && selectedKey) changeSelectedQty(-1);
    else if (e.key === "Escape" && fieldEmpty) setSelectedKey(null);
    else return false;
    e.preventDefault();
    return true;
  };

  useEffect(() => {
    navKeyRef.current = (e: KeyboardEvent) => ["ArrowUp", "ArrowDown", "Delete"].includes(e.key) && handleNavKey(e, true);
  });

  // Tanlangan qator ko'rinib tursin (ro'yxat uzun bo'lsa)
  useEffect(() => {
    if (selectedKey) document.getElementById("line-" + selectedKey)?.scrollIntoView({ block: "nearest" });
  }, [selectedKey]);

  // --- Tablar ---
  const addTab = () => {
    const n = Math.max(0, ...tabs.map((t) => t.number)) + 1;
    const t = newTab(n);
    setTabs((prev) => [...prev, t]);
    setActiveId(t.id);
    setSelectedKey(null);
    setLastSale(null);
    focusScan();
  };

  const closeTab = (id: string) => {
    const t = tabs.find((x) => x.id === id);
    if (t && t.lines.length && !confirm(`"Savdo ${t.number}" dagi ${t.lines.length} ta mahsulot o'chirilsinmi?`)) return;
    setTabs((prev) => {
      const rest = prev.filter((x) => x.id !== id);
      const next = rest.length ? rest : [newTab(1)];
      if (id === activeId || !rest.length) setActiveId(next[next.length - 1].id);
      return next;
    });
    focusScan();
  };

  // --- Mijozlar ---
  const customerResults = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return [];
    const digits = q.replace(/\D/g, "");
    const isDigits = digits.length > 0 && digits.length === q.replace(/\s/g, "").length;
    return customers
      .filter((c) => (isDigits ? (c.phone || "").includes(digits) : (c.name || "").toLowerCase().includes(q)))
      .sort((a, b) => {
        if (!isDigits) return a.name.localeCompare(b.name);
        return Number((b.phone || "").endsWith(digits)) - Number((a.phone || "").endsWith(digits));
      })
      .slice(0, 40);
  }, [customers, customerQuery]);

  const setCustomer = (c: PosCustomer | null) => {
    updateActive((t) => ({ ...t, customer: c }));
    setCustomerQuery("");
    setPadTarget("qty");
    focusScan();
  };

  const upsertCustomer = (c: PosCustomer) => {
    setCustomers((prev) => (prev.some((x) => x.id === c.id) ? prev.map((x) => (x.id === c.id ? { ...x, ...c } : x)) : [c, ...prev]));
    setTabs((prev) => prev.map((t) => (t.customer?.id === c.id ? { ...t, customer: { ...t.customer, ...c } } : t)));
  };

  // --- Mahsulot qidiruv ---
  const productResults = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return [];
    const words = q.split(/\s+/);
    return products
      .filter((p) => {
        const hay = `${p.name} ${p.product_code || ""}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 30);
  }, [products, productQuery]);

  const toggleQuick = async (p: PosProduct) => {
    const next = !p.pos_quick;
    const order = next ? Math.max(0, ...quickProducts.map((x) => x.pos_quick_order ?? 0)) + 1 : null;
    const { error } = await supabase.from("products").update({ pos_quick: next, pos_quick_order: order }).eq("id", p.id);
    if (error) return showToast("Saqlanmadi: " + error.message, "error");
    setProducts((prev) => prev.map((x) => (x.id === p.id ? { ...x, pos_quick: next, pos_quick_order: order } : x)));
    showToast(next ? `"${p.name}" tez tugmalarga qo'shildi` : `"${p.name}" tez tugmalardan olindi`);
  };

  // --- Raqamli klaviatura ---
  const selectedLine = active?.lines.find((l) => l.key === selectedKey) || null;

  const pressPad = (k: string) => {
    if (padTarget === "customer") {
      if (k === "C") setCustomerQuery("");
      else if (k === "⌫") setCustomerQuery((q) => q.slice(0, -1));
      else if (k === "✓") {
        if (customerResults[0]) setCustomer(customerResults[0]);
      } else setCustomerQuery((q) => q + k);
      return;
    }
    if (k === "C") return setPadBuffer("");
    if (k === "⌫") return setPadBuffer((b) => b.slice(0, -1));
    if (k === "✓") {
      const v = parseFloat(padBuffer);
      if (selectedLine && v > 0) updateLine(selectedLine.key, { qty: v });
      setPadBuffer("");
      focusScan();
      return;
    }
    if (k === "." && padBuffer.includes(".")) return;
    setPadBuffer((b) => (b + k).slice(0, 8));
  };

  // --- To'lov ---
  const openPayment = useCallback(() => {
    if (!active?.lines.length) return;
    setShowPayment(true);
  }, [active?.lines.length]);

  const handlePaid = async (r: PaymentResult) => {
    if (!active || !totals) return;
    setBusy(true);
    const c = active.customer;
    const p_sale = {
      customer_id: c?.id ?? null,
      customer_name: c?.name ?? null,
      customer_phone: c?.phone ?? null,
      subtotal: totals.subtotal,
      item_discount: totals.itemDiscount,
      customer_discount: totals.customerDiscount,
      bonus_used: r.bonusUsed,
      total: r.total,
      payment_method: r.method,
      cash_received: r.cashReceived,
      change_amount: r.change,
      cashier: "kassa",
    };
    const p_items = active.lines.map((l) => ({
      product_id: l.productId,
      product_name: l.name,
      barcode: l.barcode,
      quantity: l.qty,
      unit_price: l.unitPrice,
      discount: l.unitPrice * l.qty - lineTotal(l),
      line_total: lineTotal(l),
    }));
    const { data, error } = await supabase.rpc("pos_create_sale", { p_sale, p_items });
    setBusy(false);
    if (error) {
      beep(false);
      alert("Savdo saqlanmadi: " + error.message);
      return;
    }
    const res = data as { sale_id: number; bonus_earned: number };
    if (c) {
      upsertCustomer({
        ...c,
        bonus_balance: Math.max(0, (Number(c.bonus_balance) || 0) - r.bonusUsed + (Number(res.bonus_earned) || 0)),
        debt_balance: (Number(c.debt_balance) || 0) + (r.method === "debt" ? r.total : 0),
      });
    }
    const sold = new Map<number, number>();
    for (const l of active.lines) if (l.productId) sold.set(l.productId, (sold.get(l.productId) || 0) + l.qty);
    setProducts((prev) => prev.map((p) => (sold.has(p.id) ? { ...p, stock: Math.max(0, (Number(p.stock) || 0) - (sold.get(p.id) || 0)) } : p)));

    setLastSale({
      id: res.sale_id,
      total: r.total,
      change: r.change,
      method: PAYMENT_LABELS[r.method],
      bonusEarned: Number(res.bonus_earned) || 0,
      customer: c?.name ?? null,
      printed: false,
      receipt: {
        saleId: res.sale_id,
        createdAt: new Date().toISOString(),
        storeName,
        lines: active.lines.map((l) => ({ name: l.name, qty: l.qty, unitPrice: l.unitPrice, total: lineTotal(l) })),
        subtotal: totals.subtotal,
        itemDiscount: totals.itemDiscount,
        customerDiscount: totals.customerDiscount,
        bonusUsed: r.bonusUsed,
        total: r.total,
        method: PAYMENT_LABELS[r.method],
        cashReceived: r.cashReceived,
        change: r.change,
        customerName: c?.name ?? null,
        bonusEarned: Number(res.bonus_earned) || 0,
      },
    });
    channelRef.current?.postMessage({
      type: "paid",
      total: r.total,
      change: r.change,
      bonusEarned: Number(res.bonus_earned) || 0,
      method: PAYMENT_LABELS[r.method],
      customerName: c?.name ?? null,
    } satisfies DisplayMessage);
    setTodayCount((n) => n + 1);
    setShowPayment(false);
    setSelectedKey(null);
    // Yopilgan savdo tabini olib tashlaymiz (boshqa kutib turgan tablar qoladi)
    setTabs((prev) => {
      const rest = prev.filter((t) => t.id !== active.id);
      const next = rest.length ? rest : [newTab(1)];
      setActiveId(next[0].id);
      return next;
    });
    beep(true);
    focusScan();
  };

  // --- Klaviatura: F2 = to'lov, skaner har doim shtrix maydoniga tushsin ---
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showPayment || showHistory || showNewCustomer || editCustomer || debtCustomer) return;
      if (e.key === "F2") {
        e.preventDefault();
        openPayment();
        return;
      }
      if (lastSaleRef.current) setLastSale(null);
      if (!isTypingTarget(document.activeElement) && navKeyRef.current(e)) return;
      if (!isTypingTarget(document.activeElement) && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        scanRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showPayment, showHistory, showNewCustomer, editCustomer, debtCustomer, openPayment]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
  };

  if (!checkedLogin || !active || !totals) {
    return <div className="h-screen flex items-center justify-center text-gray-500">Yuklanmoqda...</div>;
  }

  const customer = active.customer;
  const padKeys = ["1", "2", "3", "⌫", "4", "5", "6", "C", "7", "8", "9", ".", "0", "00", "010", "✓"];

  return (
    <div className="pos-shell h-screen flex flex-col bg-slate-100 text-gray-900 select-none overflow-hidden">
      {/* Yuqori panel */}
      <header className="flex items-center gap-3 px-4 h-16 bg-white border-b border-gray-200 shrink-0">
        <div className="flex items-baseline gap-1 mr-2">
          <span className="text-2xl font-black text-green-700 tracking-tight">MEGA</span>
          <span className="text-sm font-bold text-gray-400">POS</span>
        </div>
        <button onClick={() => setShowNewCustomer(true)} className="h-11 px-4 rounded-xl border bg-white hover:bg-gray-50 font-semibold">
          👤 Yangi mijoz
        </button>
        <button onClick={() => setShowHistory(true)} className="h-11 px-4 rounded-xl border bg-white hover:bg-gray-50 font-semibold">
          🕘 Tarix <span className="ml-1 px-2 rounded-lg bg-blue-100 text-blue-700">{todayCount}</span>
        </button>
        <button
          onClick={() => setEditQuick((v) => !v)}
          className={`h-11 px-4 rounded-xl border font-semibold ${editQuick ? "bg-amber-100 border-amber-400" : "bg-white hover:bg-gray-50"}`}
        >
          📌 Tez tugmalar
        </button>
        <button onClick={openCustomerDisplay} className="h-11 px-4 rounded-xl border bg-white hover:bg-gray-50 font-semibold">
          📺 Mijoz ekrani
        </button>
        <div className="flex-1" />
        {loadError && <span className="text-red-600 text-sm max-w-md truncate">{loadError}</span>}
        <button onClick={loadData} title="Yangilash" className="h-11 w-11 rounded-xl border bg-white">⟳</button>
        <button onClick={toggleFullscreen} title="To'liq ekran" className="h-11 w-11 rounded-xl border bg-white">⛶</button>
        <button onClick={() => router.push("/admin")} className="h-11 px-4 rounded-xl border bg-white text-red-600 font-semibold">
          Chiqish
        </button>
      </header>

      <div className="flex-1 grid grid-cols-[1fr_340px] min-h-0">
        {/* Chap tomon: savdo */}
        <section className="flex flex-col min-h-0 p-3 gap-3">
          {/* Tablar */}
          <div className="flex items-center gap-2 overflow-x-auto shrink-0">
            <button onClick={addTab} className="h-11 px-4 rounded-xl bg-white border-2 border-dashed border-blue-300 text-blue-700 font-semibold whitespace-nowrap">
              + Yangi savdo
            </button>
            {tabs.map((t) => (
              <div
                key={t.id}
                className={`h-11 flex items-center rounded-xl border-2 whitespace-nowrap ${
                  t.id === active.id ? "border-blue-500 bg-blue-50 text-blue-800" : "border-transparent bg-white text-gray-600"
                }`}
              >
                <button
                  onClick={() => {
                    setActiveId(t.id);
                    setSelectedKey(null);
                    setLastSale(null);
                    focusScan();
                  }}
                  className="h-full pl-4 pr-2 font-semibold"
                >
                  Savdo {t.number}
                  {t.lines.length > 0 && <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-blue-600 text-white">{t.lines.length}</span>}
                  {t.customer && <span className="ml-2 text-xs text-gray-500">{t.customer.name}</span>}
                </button>
                <button onClick={() => closeTab(t.id)} className="h-full px-3 text-gray-400 hover:text-red-600">
                  ✕
                </button>
              </div>
            ))}
          </div>

          {/* Qidiruv va skaner */}
          <div className="grid grid-cols-2 gap-3 shrink-0 relative">
            <div className="relative">
              <input
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setProductQuery("");
                  if (e.key === "Enter" && productResults[0] && !editQuick) {
                    addProduct(productResults[0]);
                    setProductQuery("");
                    focusScan();
                  }
                }}
                placeholder="🔍 Mahsulot qidirish (nomi yoki kodi)..."
                className="w-full h-14 rounded-2xl border-2 border-gray-200 focus:border-green-600 outline-none px-4 text-lg bg-white select-text"
              />
              {productResults.length > 0 && (
                <div className="absolute z-30 top-16 left-0 right-0 bg-white rounded-2xl shadow-2xl border max-h-[60vh] overflow-auto">
                  {editQuick && <div className="px-4 py-2 text-sm bg-amber-50 text-amber-800">📌 bosib tez tugmalarga qo&apos;shing yoki olib tashlang</div>}
                  {productResults.map((p) => (
                    <div key={p.id} className="flex items-center border-b border-gray-200 last:border-0">
                      <button
                        onClick={() => {
                          if (editQuick) return toggleQuick(p);
                          addProduct(p);
                          setProductQuery("");
                          focusScan();
                        }}
                        className="flex-1 text-left px-4 py-3 hover:bg-green-50"
                      >
                        <div className="font-semibold">{p.name}</div>
                        <div className="text-sm text-gray-500">
                          {p.product_code || "kodsiz"} · qoldiq: {p.stock ?? "—"}
                        </div>
                      </button>
                      <div className="px-3 font-bold whitespace-nowrap">{won(productPrice(p))}</div>
                      <button onClick={() => toggleQuick(p)} title="Tez tugma" className={`px-4 py-3 text-xl ${p.pos_quick ? "" : "opacity-30"}`}>
                        📌
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <input
              ref={scanRef}
              autoFocus
              value={scanValue}
              onChange={(e) => setScanValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitScanField();
                  return;
                }
                if (handleNavKey(e, scanValue === "")) return;
                if (e.key === "Escape") {
                  setScanValue("");
                  return;
                }
                if (e.key.length === 1) {
                  const now = performance.now();
                  const st = typingStats.current;
                  if (scanValue === "" || now - st.last > 300) typingStats.current = { first: now, last: now, count: 1 };
                  else typingStats.current = { first: st.first, last: now, count: st.count + 1 };
                }
              }}
              placeholder="▥ Shtrix-kodni skanerlang..."
              className="pos-scan w-full h-14 rounded-2xl border-2 border-blue-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-100 outline-none px-4 text-lg bg-white select-text"
            />
          </div>

          {/* Savat jadvali */}
          <div className="flex-1 min-h-0 bg-white rounded-2xl border flex flex-col overflow-hidden">
            <div className="grid grid-cols-[40px_1fr_150px_110px_190px_120px_44px] gap-2 px-4 py-2 text-xs font-semibold text-gray-400 uppercase border-b border-gray-200 shrink-0">
              <span>#</span>
              <span>Nomi</span>
              <span className="text-center">Miqdor</span>
              <span className="text-right">Narx</span>
              <span className="text-center">Chegirma (₩ / %)</span>
              <span className="text-right">Jami</span>
              <span />
            </div>
            <div className="flex-1 overflow-auto">
              {active.lines.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center text-gray-300">
                  <div className="text-6xl mb-2">▥</div>
                  <div className="text-lg">Mahsulotni skanerlang yoki tez tugmani bosing</div>
                </div>
              )}
              {active.lines.map((l, i) => {
                const sel = l.key === selectedKey;
                return (
                  <div
                    key={l.key}
                    id={"line-" + l.key}
                    onClick={() => {
                      setSelectedKey(l.key);
                      setPadTarget("qty");
                      setPadBuffer("");
                    }}
                    className={`grid grid-cols-[40px_1fr_150px_110px_190px_120px_44px] gap-2 items-center px-4 py-2 border-b border-gray-200 cursor-pointer ${
                      sel ? "bg-blue-50 ring-2 ring-inset ring-blue-500" : "hover:bg-gray-50"
                    }`}
                  >
                    <span className="text-gray-400">{i + 1}</span>
                    <span className="font-semibold leading-tight">
                      {l.name}
                      {l.barcode && <span className="block text-xs font-normal text-gray-400">{l.barcode}</span>}
                    </span>
                    <div className="flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => (l.qty > 1 ? updateLine(l.key, { qty: Math.round((l.qty - 1) * 1000) / 1000 }) : removeLine(l.key))}
                        className="w-10 h-10 rounded-xl bg-gray-100 text-xl"
                      >
                        −
                      </button>
                      <input
                        value={formatQty(l.qty)}
                        inputMode="decimal"
                        onChange={(e) => {
                          const v = parseFloat(e.target.value.replace(",", "."));
                          if (v > 0) updateLine(l.key, { qty: v });
                        }}
                        onFocus={() => setSelectedKey(l.key)}
                        className="w-14 h-10 text-center rounded-xl border font-bold select-text"
                      />
                      <button onClick={() => updateLine(l.key, { qty: Math.round((l.qty + 1) * 1000) / 1000 })} className="w-10 h-10 rounded-xl bg-gray-100 text-xl">
                        +
                      </button>
                    </div>
                    <span className="text-right">{won(l.unitPrice)}</span>
                    <div className="flex items-center gap-1 justify-center" onClick={(e) => e.stopPropagation()}>
                      <input
                        value={l.discountWon || ""}
                        placeholder="0 ₩"
                        inputMode="numeric"
                        onChange={(e) => updateLine(l.key, { discountWon: Number(e.target.value.replace(/\D/g, "")) || 0 })}
                        className="w-24 h-10 rounded-xl border px-2 text-right select-text"
                      />
                      <input
                        value={l.discountPct || ""}
                        placeholder="0 %"
                        inputMode="decimal"
                        onChange={(e) => updateLine(l.key, { discountPct: Math.min(100, Number(e.target.value) || 0) })}
                        className="w-16 h-10 rounded-xl border px-2 text-right select-text"
                      />
                    </div>
                    <span className="text-right font-bold">{won(lineTotal(l))}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        removeLine(l.key);
                      }}
                      className="w-10 h-10 rounded-xl text-red-500 hover:bg-red-50"
                    >
                      🗑
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Tez tugmalar */}
          <div className="shrink-0 flex flex-wrap gap-2 max-h-36 overflow-auto">
            {quickProducts.length === 0 && (
              <div className="text-sm text-gray-400 px-1">
                Tez tugmalar yo&apos;q. &quot;📌 Tez tugmalar&quot;ni yoqib, qidiruvdan mahsulotni 📌 bilan qo&apos;shing.
              </div>
            )}
            {quickProducts.map((p) => (
              <button
                key={p.id}
                onClick={() => (editQuick ? toggleQuick(p) : (addProduct(p), focusScan()))}
                className={`h-14 px-4 rounded-2xl border font-semibold shadow-sm active:scale-95 transition ${
                  editQuick ? "bg-amber-50 border-amber-300" : "bg-white hover:bg-green-50"
                }`}
              >
                {editQuick && "✕ "}
                {p.name}
                <span className="block text-xs font-normal text-gray-500">{won(productPrice(p))}</span>
              </button>
            ))}
          </div>

          {/* Jami */}
          <div className="shrink-0 bg-white rounded-2xl border px-5 py-3 flex items-center gap-6">
            <div>
              <div className="text-xs text-gray-400 uppercase">Umumiy summa</div>
              <div className="text-xl font-bold">{won(totals.subtotal)}</div>
            </div>
            <div>
              <div className="text-xs text-gray-400 uppercase">Mahsulot chegirmasi</div>
              <div className="text-xl font-bold text-green-700">−{won(totals.itemDiscount)}</div>
            </div>
            <div>
              <div className="text-xs text-gray-400 uppercase">Mijoz chegirmasi</div>
              <div className="text-xl font-bold text-green-700">−{won(totals.customerDiscount)}</div>
            </div>
            <div className="flex-1">
              <div className="text-xs text-gray-400 uppercase">To&apos;lov summasi · {formatQty(totals.count)} dona</div>
              <div className="text-3xl font-black text-blue-700">{won(totals.total)}</div>
            </div>
            <button
              onClick={openPayment}
              disabled={!active.lines.length}
              className="h-16 px-10 rounded-2xl bg-green-600 disabled:bg-gray-300 text-white text-2xl font-bold shadow-lg active:scale-95 transition"
            >
              💳 To&apos;lov <span className="text-sm font-normal opacity-80">F2</span>
            </button>
          </div>
        </section>

        {/* O'ng tomon: mijoz va klaviatura */}
        <aside className="flex flex-col min-h-0 bg-white border-l border-gray-200 p-3 gap-3">
          {customer ? (
            <div className="rounded-2xl border-2 border-green-500 bg-green-50 p-3 shrink-0">
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-lg font-bold">{customer.name}</div>
                  <div className="text-sm text-gray-500">{maskPhone(customer.phone)}</div>
                </div>
                <button onClick={() => setCustomer(null)} className="w-9 h-9 rounded-lg bg-white text-gray-500">✕</button>
              </div>
              <div className="grid grid-cols-3 gap-2 mt-2 text-center">
                <button onClick={() => setEditCustomer(customer)} className="rounded-xl bg-white p-2">
                  <div className="text-xs text-gray-400">Chegirma</div>
                  <div className="font-bold">{Number(customer.discount_percent) || 0}%</div>
                </button>
                <div className="rounded-xl bg-white p-2">
                  <div className="text-xs text-gray-400">Bonus</div>
                  <div className="font-bold text-green-700">{num(customer.bonus_balance)}</div>
                </div>
                <button onClick={() => setDebtCustomer(customer)} className={`rounded-xl p-2 ${Number(customer.debt_balance) > 0 ? "bg-red-100" : "bg-white"}`}>
                  <div className="text-xs text-gray-400">Qarz</div>
                  <div className={`font-bold ${Number(customer.debt_balance) > 0 ? "text-red-600" : ""}`}>{num(customer.debt_balance)}</div>
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-gray-50 p-3 shrink-0 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center font-bold text-gray-500">M</div>
              <div>
                <div className="font-bold">Mehmon</div>
                <div className="text-xs text-gray-400">Mijoz tanlanmagan · 0%</div>
              </div>
            </div>
          )}

          <input
            value={customerQuery}
            onChange={(e) => setCustomerQuery(e.target.value)}
            onFocus={() => setPadTarget("customer")}
            onKeyDown={(e) => {
              if (e.key === "Enter" && customerResults[0]) setCustomer(customerResults[0]);
              if (e.key === "Escape") setCustomerQuery("");
            }}
            placeholder="🔍 Mijoz: telefon raqami yoki ismi"
            className={`h-12 rounded-xl border-2 px-3 outline-none select-text shrink-0 ${padTarget === "customer" ? "border-green-600" : "border-gray-200"}`}
          />

          <div className="flex-1 min-h-0 overflow-auto space-y-1">
            {customerQuery && customerResults.length === 0 && <div className="text-sm text-gray-400 p-2">Topilmadi. &quot;👤 Yangi mijoz&quot; orqali qo&apos;shing.</div>}
            {customerResults.map((c) => (
              <button
                key={c.id}
                onClick={() => setCustomer(c)}
                className={`w-full flex items-center gap-3 p-2 rounded-xl text-left hover:bg-green-50 ${customer?.id === c.id ? "bg-green-50" : ""}`}
              >
                <div className="w-9 h-9 rounded-full bg-green-100 text-green-700 flex items-center justify-center font-bold shrink-0">
                  {(c.name || "?").charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold truncate">{c.name}</div>
                  <div className="text-xs text-gray-400">{maskPhone(c.phone)}</div>
                </div>
                <div className="text-right text-xs">
                  <div className="px-2 rounded bg-green-100 text-green-700">{Number(c.discount_percent) || 0}%</div>
                  {Number(c.debt_balance) > 0 && <div className="text-red-600 mt-0.5">qarz {num(c.debt_balance)}</div>}
                </div>
              </button>
            ))}
          </div>

          {/* Raqamli klaviatura */}
          <div className="shrink-0">
            <div className="text-xs text-gray-400 mb-1 h-4 truncate">
              {padTarget === "customer"
                ? "Mijoz qidiruvi"
                : selectedLine
                ? `Miqdor: ${selectedLine.name} → ${padBuffer || formatQty(selectedLine.qty)}`
                : "↑↓ qator · son+Enter miqdor · Delete o'chirish"}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {padKeys.map((k) => (
                <button
                  key={k}
                  onClick={() => pressPad(k)}
                  className={`h-14 rounded-xl text-xl font-semibold active:scale-95 transition ${
                    k === "✓" ? "bg-blue-600 text-white" : k === "C" ? "bg-red-50 text-red-600" : k === "⌫" ? "bg-gray-200" : "bg-gray-100"
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {lastSale && !showPayment && (
        <div className="fixed inset-0 z-40 bg-black/40 flex items-center justify-center" onClick={() => { setLastSale(null); focusScan(); }}>
          <div className="bg-white rounded-3xl shadow-2xl px-12 py-8 text-center min-w-[460px]">
            <div className="text-5xl mb-2">✅</div>
            <div className="text-lg text-gray-500">
              Chek #{lastSale.id} · {lastSale.method}
              {lastSale.customer ? ` · ${lastSale.customer}` : ""}
            </div>
            <div className="text-3xl font-bold mt-1">{won(lastSale.total)}</div>
            {lastSale.change != null && lastSale.change > 0 && (
              <div className="mt-4 rounded-3xl bg-green-50 px-10 py-4">
                <div className="text-gray-500">Qaytim</div>
                <div className="text-7xl font-black text-green-700">{won(lastSale.change)}</div>
              </div>
            )}
            {lastSale.bonusEarned > 0 && <div className="mt-3 text-green-700 text-lg">🎁 Bonus yozildi: {won(lastSale.bonusEarned)}</div>}
            <div className="mt-6 flex gap-3 justify-center">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  printReceipt(lastSale.receipt);
                  setLastSale({ ...lastSale, printed: true });
                }}
                className="h-16 px-8 rounded-2xl bg-gray-900 text-white text-xl font-bold shadow active:scale-95"
              >
                🧾 {lastSale.printed ? "Yana chek chiqarish" : "Chek chiqarish"}
              </button>
              <button className="h-16 px-8 rounded-2xl bg-gray-100 text-xl font-semibold">Yopish</button>
            </div>
            <div className="mt-4 text-sm text-gray-400">Chek kerak bo&apos;lmasa — keyingi mahsulotni skanerlayvering. Chekni keyin &quot;Tarix&quot;dan ham chiqarish mumkin.</div>
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`fixed top-20 left-1/2 -translate-x-1/2 z-[60] px-6 py-3 rounded-2xl shadow-xl text-lg font-semibold ${
            toast.kind === "error" ? "bg-red-600 text-white" : "bg-gray-900 text-white"
          }`}
        >
          {toast.text}
        </div>
      )}

      {loading && <div className="fixed bottom-4 left-4 bg-white rounded-xl shadow px-4 py-2 text-sm text-gray-500">Mahsulotlar yuklanmoqda...</div>}

      {showPayment && (
        <PaymentModal
          total={totals.total}
          customer={customer}
          busy={busy}
          onClose={() => {
            setShowPayment(false);
            focusScan();
          }}
          onConfirm={handlePaid}
        />
      )}
      {showHistory && (
        <HistoryModal
          storeName={storeName}
          onClose={() => {
            setShowHistory(false);
            focusScan();
          }}
          onChanged={loadData}
        />
      )}
      {showNewCustomer && (
        <NewCustomerModal
          onClose={() => setShowNewCustomer(false)}
          onCreated={(c) => {
            upsertCustomer(c);
            setCustomer(c);
            setShowNewCustomer(false);
            showToast(`${c.name} tanlandi`);
          }}
        />
      )}
      {editCustomer && (
        <EditDiscountModal
          customer={editCustomer}
          onClose={() => setEditCustomer(null)}
          onSaved={(c) => {
            upsertCustomer(c);
            setEditCustomer(null);
          }}
        />
      )}
      {debtCustomer && (
        <DebtModal
          customer={debtCustomer}
          onClose={() => {
            setDebtCustomer(null);
            focusScan();
          }}
          onChanged={(d) => upsertCustomer({ ...debtCustomer, debt_balance: d })}
        />
      )}
    </div>
  );
}
