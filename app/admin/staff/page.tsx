"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { staffFetch } from "@/lib/supabaseStaff";
import { PERMISSIONS, Staff } from "@/lib/staff";
import { useStaff } from "@/components/StaffGate";

type Form = { id?: string; name: string; title: string; username: string; password: string; permissions: string[]; is_active: boolean };
const emptyForm: Form = { name: "", title: "", username: "", password: "", permissions: ["pos"], is_active: true };
const TITLES = ["Boshliq", "Developer", "Menejer", "Kassir", "Omborchi", "Kuryer"];
const inputCls = "w-full border p-3 rounded-xl";

// Xodimlar: login, parol va huquqlarni boshqarish (faqat ega uchun)
export default function StaffAdminPage() {
  const { staff: me } = useStaff();
  const [list, setList] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    const res = await staffFetch("/api/staff");
    const j = await res.json();
    if (res.ok) setList(j.staff || []);
    else alert(j.error || "Xatolik");
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setError("");
    const isNew = !form.id;
    const body = isNew
      ? { name: form.name, title: form.title, username: form.username, password: form.password, permissions: form.permissions }
      : {
          id: form.id,
          name: form.name,
          title: form.title,
          permissions: form.permissions,
          is_active: form.is_active,
          ...(form.password ? { password: form.password } : {}),
        };
    const res = await staffFetch("/api/staff", {
      method: isNew ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = await res.json();
    setBusy(false);
    if (!res.ok) return setError(j.error || "Xatolik");
    setForm(null);
    load();
  };

  const togglePerm = (key: string) =>
    setForm((f) => (f ? { ...f, permissions: f.permissions.includes(key) ? f.permissions.filter((p) => p !== key) : [...f.permissions, key] } : f));

  const allOn = form ? PERMISSIONS.every((p) => form.permissions.includes(p.key)) : false;

  return (
    <main className="p-6 md:p-10 max-w-3xl">
      <div className="flex items-center gap-3">
        <Link href="/admin" aria-label="Menyu" className="inline-flex items-center justify-center w-11 h-11 rounded-full flex-shrink-0" style={{ backgroundColor: "#ffffff", boxShadow: "0 6px 16px rgba(108,92,231,0.15)" }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#6c5ce7" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 className="text-3xl font-bold">Xodimlar</h1>
      </div>
      <p className="mt-2 text-gray-500 text-sm">Har bir xodimning o&apos;z logini bo&apos;ladi. Huquqlarni belgilab, kim nimaga kira olishini o&apos;zingiz hal qilasiz.</p>

      <button
        onClick={() => {
          setError("");
          setForm({ ...emptyForm });
        }}
        className="mt-6 px-5 py-3 rounded-xl bg-green-600 text-white font-bold"
      >
        + Yangi xodim
      </button>

      <div className="mt-6 space-y-3">
        {loading && <p className="text-gray-500">Yuklanmoqda...</p>}
        {list.map((s) => (
          <div key={s.id} className={`bg-white border rounded-xl p-4 ${s.is_active ? "" : "opacity-50"}`}>
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="font-bold text-lg">
                  {s.name} {s.id === me?.id && <span className="text-sm text-gray-500">(siz)</span>}
                  {s.title && <span className="ml-2 text-xs font-bold px-2 py-0.5 rounded-full align-middle" style={{ background: "#efecff", color: "#5a49d6" }}>{s.title}</span>}
                </p>
                <p className="text-gray-500 text-sm">
                  login: <b>{s.username}</b>
                  {!s.is_active && " · o'chirilgan"}
                </p>
                <div className="flex flex-wrap gap-1 mt-2">
                  {s.is_owner ? (
                    <span className="text-xs px-2 py-1 rounded-lg bg-amber-500 text-black font-bold">Ega — hamma huquq</span>
                  ) : s.permissions.length === 0 ? (
                    <span className="text-xs text-gray-500">Huquq berilmagan</span>
                  ) : (
                    PERMISSIONS.filter((p) => s.permissions.includes(p.key)).map((p) => (
                      <span key={p.key} className="text-xs px-2 py-1 rounded-lg bg-green-700 text-white">
                        {p.label}
                      </span>
                    ))
                  )}
                </div>
              </div>
              <button
                onClick={() => {
                  setError("");
                  setForm({ id: s.id, name: s.name, title: s.title || "", username: s.username, password: "", permissions: s.permissions, is_active: s.is_active });
                }}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold"
              >
                Tahrirlash
              </button>
            </div>
          </div>
        ))}
      </div>

      {form && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setForm(null)}>
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[92vh] overflow-auto p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-xl font-bold">{form.id ? `${form.name} — tahrirlash` : "Yangi xodim"}</h2>
            <label className="block text-sm">
              Ism
              <input className={inputCls + " mt-1"} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <div className="block text-sm">
              Lavozim (bosh sahifada ismingiz yonida chiqadi)
              <input className={inputCls + " mt-1"} value={form.title} maxLength={30} placeholder="Masalan: Boshliq" onChange={(e) => setForm({ ...form, title: e.target.value })} />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {TITLES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setForm({ ...form, title: t })}
                    className="px-3 py-1.5 rounded-full text-xs font-bold"
                    style={form.title === t ? { background: "#6c5ce7", color: "#fff" } : { background: "#efecff", color: "#5a49d6" }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <label className="block text-sm">
              Login (lotin harflar/raqamlar, masalan: kassa1)
              <input
                className={inputCls + " mt-1"}
                value={form.username}
                disabled={!!form.id}
                autoCapitalize="none"
                onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase().replace(/\s/g, "") })}
              />
            </label>
            <label className="block text-sm">
              {form.id ? "Yangi parol (o'zgartirmasangiz bo'sh qoldiring)" : "Parol (kamida 6 belgi)"}
              <input className={inputCls + " mt-1"} type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </label>

            {list.find((s) => s.id === form.id)?.is_owner ? (
              <p className="text-sm text-amber-400">Bu ega hisobi — hamma huquq doim ochiq.</p>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Huquqlar</span>
                  <button
                    onClick={() => setForm({ ...form, permissions: allOn ? [] : PERMISSIONS.map((p) => p.key) })}
                    className="text-sm underline text-amber-400"
                  >
                    {allOn ? "Hammasini olib tashlash" : "Hamma huquqni berish"}
                  </button>
                </div>
                <div className="space-y-2">
                  {PERMISSIONS.map((p) => (
                    <label key={p.key} className="flex items-start gap-3 p-3 rounded-xl border cursor-pointer">
                      <input type="checkbox" className="w-5 h-5 mt-0.5" checked={form.permissions.includes(p.key)} onChange={() => togglePerm(p.key)} />
                      <span>
                        <span className="font-semibold block">{p.label}</span>
                        <span className="text-xs text-gray-500">{p.desc}</span>
                      </span>
                    </label>
                  ))}
                </div>
                {form.id && (
                  <label className="flex items-center gap-3 p-3 rounded-xl border cursor-pointer">
                    <input type="checkbox" className="w-5 h-5" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                    <span>
                      <span className="font-semibold block">Faol</span>
                      <span className="text-xs text-gray-500">Belgini olib tashlasangiz, xodim umuman kira olmaydi</span>
                    </span>
                  </label>
                )}
              </>
            )}

            {error && <p className="text-red-500 text-sm">{error}</p>}
            <div className="flex gap-2">
              <button onClick={() => setForm(null)} className="flex-1 py-3 rounded-xl bg-gray-100 text-white font-semibold">
                Bekor
              </button>
              <button onClick={save} disabled={busy} className="flex-1 py-3 rounded-xl bg-green-600 disabled:opacity-60 text-white font-bold">
                {busy ? "..." : "Saqlash"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
