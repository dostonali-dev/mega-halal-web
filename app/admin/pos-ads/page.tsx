"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { compressImage } from "@/lib/imageCompress";
import { PosAd } from "@/lib/posDisplay";

const MAX_VIDEO_MB = 15;

// Kassadagi mijoz ekrani (ikkinchi monitor) uchun reklamalar.
// Fayllar mavjud "banners" Storage bucket'ining "pos-ads/" papkasiga yuklanadi.
export default function PosAdsAdminPage() {
  const router = useRouter();
  const [checkedLogin, setCheckedLogin] = useState(false);
  const [ads, setAds] = useState<PosAd[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState("5");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (localStorage.getItem("adminLoggedIn") !== "true") router.push("/admin");
    else setCheckedLogin(true);
  }, [router]);

  const load = async () => {
    const { data, error } = await supabase.from("pos_ads").select("*").order("sort_order").order("id");
    if (error) alert("Xato: " + error.message + "\n\nsupabase_migration_pos_ads.sql ishga tushirilganmi?");
    else setAds((data as PosAd[]) || []);
  };

  useEffect(() => {
    if (checkedLogin) load();
  }, [checkedLogin]);

  const isVideo = (f: File) => f.type.startsWith("video/");

  const add = async () => {
    if (!file) return alert("Rasm, GIF yoki video tanlang");
    if (isVideo(file) && file.size > MAX_VIDEO_MB * 1024 * 1024) {
      return alert(`Video ${MAX_VIDEO_MB} MB dan katta bo'lmasin (trafik limiti tez tugaydi).`);
    }
    setSaving(true);
    try {
      const upload = isVideo(file) ? file : await compressImage(file, { maxWidth: 1080, maxHeight: 1920, quality: 0.85 });
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `pos-ads/${Date.now()}-${safeName}`;
      // Uzoq muddatli kesh: kassa kompyuteri faylni bir marta yuklab oladi,
      // har aylanishda qayta yuklamaydi (Supabase trafigini tejaydi).
      const { error: upErr } = await supabase.storage.from("banners").upload(path, upload, { cacheControl: "31536000", contentType: upload.type });
      if (upErr) throw new Error("Fayl yuklanmadi: " + upErr.message);
      const { data: urlData } = supabase.storage.from("banners").getPublicUrl(path);
      const nextOrder = Math.max(0, ...ads.map((a) => a.sort_order)) + 1;
      const { error } = await supabase.from("pos_ads").insert({
        media_url: urlData.publicUrl,
        media_type: isVideo(file) ? "video" : "image",
        title: title.trim() || null,
        duration_sec: Math.max(2, Number(duration) || 5),
        sort_order: nextOrder,
      });
      if (error) throw new Error(error.message);
      setFile(null);
      setPreview("");
      setTitle("");
      setDuration("5");
      await load();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
    }
    setSaving(false);
  };

  const update = async (id: number, patch: Partial<PosAd>) => {
    const { error } = await supabase.from("pos_ads").update(patch).eq("id", id);
    if (error) return alert("Xato: " + error.message);
    setAds((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  const move = async (index: number, dir: -1 | 1) => {
    const other = ads[index + dir];
    const cur = ads[index];
    if (!other) return;
    await Promise.all([
      supabase.from("pos_ads").update({ sort_order: other.sort_order }).eq("id", cur.id),
      supabase.from("pos_ads").update({ sort_order: cur.sort_order }).eq("id", other.id),
    ]);
    // Tartib raqamlari bir xil bo'lib qolgan bo'lsa ham to'g'ri almashsin
    const list = [...ads];
    [list[index], list[index + dir]] = [list[index + dir], list[index]];
    const renumbered = list.map((a, i) => ({ ...a, sort_order: i + 1 }));
    setAds(renumbered);
    await Promise.all(renumbered.map((a) => supabase.from("pos_ads").update({ sort_order: a.sort_order }).eq("id", a.id)));
  };

  const remove = async (ad: PosAd) => {
    if (!confirm("Bu reklamani o'chirmoqchimisiz?")) return;
    await supabase.from("pos_ads").delete().eq("id", ad.id);
    const marker = "/banners/";
    const idx = ad.media_url.indexOf(marker);
    if (idx >= 0) await supabase.storage.from("banners").remove([decodeURIComponent(ad.media_url.slice(idx + marker.length))]);
    load();
  };

  if (!checkedLogin) return null;

  return (
    <main className="p-4 md:p-10">
      <div className="flex items-center gap-3">
        <Link href="/admin" aria-label="Menyu" className="inline-flex items-center justify-center w-11 h-11 rounded-full flex-shrink-0" style={{ backgroundColor: "#ffffff", boxShadow: "0 6px 16px rgba(108,92,231,0.15)" }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#6c5ce7" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 className="text-3xl font-bold">Kassa reklamalari</h1>
      </div>
      <p className="mt-2 text-gray-500 text-sm">
        Kassadagi mijozga qaragan ekranning o&apos;ng qismida (40%) aylanib turadi. Tavsiya etilgan o&apos;lcham: <b>vertikal, 1080×1520</b> (taxminan 7:10 nisbat; boshqa o&apos;lchamdagi rasm chetlaridan biroz qirqiladi). GIF, rasm (JPG/PNG) yoki qisqa video (MP4, {MAX_VIDEO_MB} MB gacha).
      </p>

      <div className="max-w-md space-y-4 bg-gray-50 border rounded-xl p-4 mt-6">
        <h2 className="font-bold">Yangi reklama qo&apos;shish</h2>
        <div className="border-2 border-dashed rounded-xl p-4 text-center bg-white">
          <input
            type="file"
            accept="image/*,video/mp4,video/webm"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setFile(f);
              setPreview(URL.createObjectURL(f));
            }}
            className="w-full"
          />
          {preview && file && (isVideo(file) ? (
            <video src={preview} muted autoPlay loop className="mt-3 w-full rounded-xl border" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="preview" className="mt-3 w-full rounded-xl border" />
          ))}
        </div>
        <input type="text" placeholder="Izoh (ixtiyoriy, masalan: Yangi qurutob)" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full border p-3 rounded-xl" />
        {!(file && isVideo(file)) && (
          <label className="block text-sm">
            Necha soniya ko&apos;rinsin
            <input type="number" min={2} value={duration} onChange={(e) => setDuration(e.target.value)} className="w-full border p-3 rounded-xl mt-1" />
          </label>
        )}
        <button onClick={add} disabled={saving} className="w-full bg-blue-600 disabled:opacity-60 text-white py-3 rounded-xl font-bold">
          {saving ? "Yuklanmoqda..." : "Reklama qo'shish"}
        </button>
      </div>

      <div className="mt-8 max-w-2xl space-y-3">
        <h2 className="font-bold text-lg">Reklamalar ({ads.length})</h2>
        {ads.length === 0 && <p className="text-gray-500 text-sm">Hali reklama yo&apos;q — mijoz ekranida Mega logotipi ko&apos;rinib turadi.</p>}
        {ads.map((a, i) => (
          <div key={a.id} className={`bg-white border rounded-xl p-3 ${a.is_active ? "" : "opacity-50"}`}>
            <div className="flex items-start gap-3">
              {a.media_type === "video" ? (
                <video src={a.media_url} muted className="w-16 h-20 object-cover rounded-lg border shrink-0" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.media_url} alt="" className="w-16 h-20 object-cover rounded-lg border shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">{a.title || (a.media_type === "video" ? "Video" : "Rasm")}</p>
                <p className="text-sm text-gray-500">
                  {i + 1}-o&apos;rinda{!a.is_active && " · o'chirilgan"}
                </p>
                {a.media_type === "video" ? (
                  <p className="text-sm text-gray-500 mt-2">Video oxirigacha o&apos;ynaydi</p>
                ) : (
                  <div className="flex items-center gap-2 mt-2">
                    <button
                      onClick={() => update(a.id, { duration_sec: Math.max(2, a.duration_sec - 1) })}
                      className="w-10 h-10 rounded-lg bg-gray-100 text-white text-xl shrink-0"
                    >
                      −
                    </button>
                    <input
                      key={a.duration_sec}
                      type="number"
                      inputMode="numeric"
                      min={2}
                      defaultValue={a.duration_sec}
                      onBlur={(e) => {
                        const v = Math.max(2, Number(e.target.value) || 5);
                        if (v !== a.duration_sec) update(a.id, { duration_sec: v });
                        else e.target.value = String(v);
                      }}
                      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                      className="w-14 h-10 border rounded-lg text-center shrink-0"
                    />
                    <button
                      onClick={() => update(a.id, { duration_sec: a.duration_sec + 1 })}
                      className="w-10 h-10 rounded-lg bg-gray-100 text-white text-xl shrink-0"
                    >
                      +
                    </button>
                    <span className="text-sm text-gray-500">soniya</span>
                  </div>
                )}
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2 mt-3 pt-3 border-t border-gray-200 text-sm">
              <button onClick={() => move(i, -1)} disabled={i === 0} className="h-10 rounded-lg bg-gray-100 text-white disabled:opacity-30">
                ▲ Oldin
              </button>
              <button onClick={() => move(i, 1)} disabled={i === ads.length - 1} className="h-10 rounded-lg bg-gray-100 text-white disabled:opacity-30">
                ▼ Keyin
              </button>
              <button onClick={() => update(a.id, { is_active: !a.is_active })} className="h-10 rounded-lg bg-gray-100 font-bold text-amber-400">
                {a.is_active ? "To'xtatish" : "Yoqish"}
              </button>
              <button onClick={() => remove(a)} className="h-10 rounded-lg bg-gray-100 font-bold text-red-500">
                O&apos;chirish
              </button>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
