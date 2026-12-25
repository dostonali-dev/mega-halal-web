"use client";

import BarcodeField from "@/components/BarcodeField";
import { ProductMoves, ProductSales } from "@/components/admin/ProductInsights";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { compressImage } from "@/lib/imageCompress";
import ParentProductPicker from "@/components/ParentProductPicker";

type Product = {
  id: number;
  name: string;
  price: number;
  category: string;
  image?: string | null;
  description?: string | null;
  stock?: number | null;
  in_stock?: boolean | null;
  supplier?: string | null;
  discount_price?: number | null;
  is_hot?: boolean | null;
  hidden?: boolean | null;
  product_code?: string | null;
  manufacturer?: string | null;
  cost_price?: number | null;
  store_price?: number | null;
  online_price_custom?: boolean | null;
  keywords?: string | null;
  parent_product_id?: number | null;
  variant_name?: string | null;
  gram?: number | null;
  weight_unit?: string | null;
  expiry_date?: string | null;
};

type Category = { id: number; name: string; icon: string | null };
type ProductOption = { id: number; name: string };

// Kelgan narx asosida ustama foizini hisoblaydi (masalan kelgan narx 8000,
// sotish narxi 9490 bo'lsa -> "18.6" qaytaradi). Kelgan narx bo'sh/0 bo'lsa
// yoki narx raqam bo'lmasa, bo'sh qator qaytaradi (foiz ko'rsatilmaydi).
function calcMarginPercent(cost: string, price: string): string {
  const c = Number(cost);
  const p = Number(price);
  if (!c || c <= 0 || !Number.isFinite(p)) return "";
  const pct = ((p - c) / c) * 100;
  if (!Number.isFinite(pct)) return "";
  return String(Math.round(pct * 10) / 10);
}

export default function AdminEditProductPage() {
  const router = useRouter();
  const params = useParams();
  const productId = Number(params.id);

  const [checkedLogin, setCheckedLogin] = useState(false);
  const [loading, setLoading] = useState(true);
  // Bo'limlar: ma'lumot (tahrirlash) / sotuv tarixi / ombor harakati
  const [tab, setTab] = useState<"info" | "sales" | "moves">(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("tab") === "sales" ? "sales" : "info"
  );
  const [notFound, setNotFound] = useState(false);
  const [categoriesList, setCategoriesList] = useState<Category[]>([]);
  const [productOptions, setProductOptions] = useState<ProductOption[]>([]);

  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [costPrice, setCostPrice] = useState("");
  const [onlineSeparate, setOnlineSeparate] = useState(false);
  const [onlinePrice, setOnlinePrice] = useState("");
  const [marginPercent, setMarginPercent] = useState("");
  const [weightUnit, setWeightUnit] = useState("");
  const [manufacturer, setManufacturer] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [keywords, setKeywords] = useState("");
  const [supplier, setSupplier] = useState("");
  const [stock, setStock] = useState("");
  const [discountPrice, setDiscountPrice] = useState("");
  const [productCode, setProductCode] = useState("");
  const [isHot, setIsHot] = useState(false);
  const [parentProductId, setParentProductId] = useState("");
  const [variantName, setVariantName] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  const [existingImage, setExistingImage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const isLoggedIn = localStorage.getItem("adminLoggedIn");
    if (isLoggedIn !== "true") router.push("/admin");
    else setCheckedLogin(true);
  }, [router]);

  useEffect(() => {
    if (!checkedLogin || !productId) return;
    (async () => {
      setLoading(true);
      const [{ data: product, error }, { data: cats }, { data: allProducts }] = await Promise.all([
        supabase.from("products").select("*").eq("id", productId).single(),
        supabase.from("categories").select("*").order("name"),
        supabase.from("products").select("id, name").order("name"),
      ]);
      setCategoriesList(cats || []);
      // "Bosh mahsulot" tanlovida o'zini ko'rsatmaslik kerak (o'z-o'ziga
      // variant bo'lib qolmasligi uchun).
      setProductOptions((allProducts || []).filter((p) => p.id !== productId));
      if (error || !product) {
        setNotFound(true);
        setLoading(false);
        return;
      }
      const p = product as Product;
      setName(p.name);
      // "price" — sayt/ilova narxi, "store_price" — magazin (kassa) narxi
      const storeP = p.store_price != null ? Number(p.store_price) : Number(p.price);
      setPrice(String(storeP));
      setOnlinePrice(String(p.price));
      setOnlineSeparate(!!p.online_price_custom && Number(p.price) !== storeP);
      setCostPrice(p.cost_price != null ? String(p.cost_price) : "");
      setMarginPercent(calcMarginPercent(p.cost_price != null ? String(p.cost_price) : "", String(storeP)));
      setWeightUnit([p.gram != null ? String(p.gram) : null, p.weight_unit || null].filter(Boolean).join(" "));
      setManufacturer(p.manufacturer || "");
      setExpiryDate(p.expiry_date || "");
      setCategory(p.category);
      setDescription(p.description || "");
      setKeywords(p.keywords || "");
      setSupplier(p.supplier || "");
      setStock(p.stock != null ? String(p.stock) : "");
      setDiscountPrice(p.discount_price != null ? String(p.discount_price) : "");
      setProductCode(p.product_code || "");
      setIsHot(p.is_hot === true);
      setParentProductId(p.parent_product_id != null ? String(p.parent_product_id) : "");
      setVariantName(p.variant_name || "");
      setExistingImage(p.image || "");
      setLoading(false);
    })();
  }, [checkedLogin, productId]);

  // Narx, kelgan narx va foiz - uchalasi bir-biriga bog'liq: qaysi
  // birini o'zgartirsangiz, qolganlari mos ravishda yangilanadi.
  const handlePriceChange = (val: string) => {
    setPrice(val);
    setMarginPercent(calcMarginPercent(costPrice, val));
  };
  const handleCostPriceChange = (val: string) => {
    setCostPrice(val);
    setMarginPercent(calcMarginPercent(val, price));
  };
  const handleMarginChange = (val: string) => {
    setMarginPercent(val);
    const cost = Number(costPrice);
    const pct = Number(val);
    if (cost > 0 && Number.isFinite(pct)) {
      setPrice(String(Math.round(cost * (1 + pct / 100))));
    }
  };

  const handleSaveProduct = async () => {
    if (!name.trim() || !price || !category.trim()) {
      alert("Nomi, narxi va kategoriyani to'ldiring!");
      return;
    }
    setSaving(true);
    try {
      let imageUrl = existingImage;
      if (imageFile) {
        const fileName = `${Date.now()}-${imageFile.name}`;
        const compressedFile = await compressImage(imageFile, { maxWidth: 1200, maxHeight: 1200, quality: 0.82 });
        const { error: uploadError } = await supabase.storage.from("products").upload(fileName, compressedFile);
        if (uploadError) { alert("Rasm yuklanmadi: " + uploadError.message); setSaving(false); return; }
        const { data: urlData } = supabase.storage.from("products").getPublicUrl(fileName);
        imageUrl = urlData.publicUrl;
      }
      const payload = {
        name,
        store_price: Number(price),
        price: onlineSeparate && Number(onlinePrice) > 0 ? Number(onlinePrice) : Number(price),
        online_price_custom: onlineSeparate && Number(onlinePrice) > 0 && Number(onlinePrice) !== Number(price),
        cost_price: costPrice ? Number(costPrice) : null, gram: null, weight_unit: weightUnit.trim() || null, manufacturer: manufacturer.trim() || null, expiry_date: expiryDate || null, category, image: imageUrl || null,
        description: description || null, keywords: keywords.trim() || null, supplier: supplier || null,
        // Bo'sh qoldirilsa -> null (soni kuzatilmayapti, cheklovsiz sotiladi).
        // Aniq son (0 ham) kiritilsa -> shu son qat'iy chegara bo'ladi.
        stock: stock.trim() !== "" ? Number(stock) : null,
        discount_price: discountPrice ? Number(discountPrice) : null,
        product_code: productCode.trim() || null,
        is_hot: isHot,
        parent_product_id: parentProductId ? Number(parentProductId) : null,
        variant_name: variantName.trim() || null,
      };
      const { error } = await supabase.from("products").update(payload).eq("id", productId);
      if (error) {
        alert(
          "Xato: " + error.message +
          (error.message.includes("keywords")
            ? "\n\nEslatma: bazangizda \"keywords\" ustuni bo'lmasa, avval Supabase SQL Editor'da quyidagini ishga tushiring:\nALTER TABLE products ADD COLUMN IF NOT EXISTS keywords text;"
            : "")
        );
        setSaving(false);
        return;
      }
      alert("Mahsulot yangilandi ✅");
      // "/admin/products"ga router.push qilsak, filtrlar/chiplar tiklanган
      // yangi sahifa ochiladi (filtr holati yo'qoladi). router.back() esa
      // admin filtrlab kirgan sahifaga, o'sha holatida (filtrlari bilan)
      // qaytaradi.
      router.back();
    } catch (e) {
      console.error(e);
      alert("Xatolik yuz berdi.");
      setSaving(false);
    }
  };

  if (!checkedLogin) return null;

  if (loading) {
    return (
      <main className="p-6 md:p-10">
        <p className="text-gray-500">Yuklanmoqda...</p>
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="p-6 md:p-10">
        <Link href="/admin/products" aria-label="Mahsulotlar" className="inline-flex items-center justify-center w-11 h-11 rounded-full flex-shrink-0" style={{ backgroundColor: "#ffffff", boxShadow: "0 6px 16px rgba(108,92,231,0.15)" }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#6c5ce7" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <p className="mt-4 text-red-600 font-bold">Mahsulot topilmadi.</p>
      </main>
    );
  }

  return (
    <main className="p-6 md:p-10">
      <button onClick={() => router.back()} aria-label="Orqaga" className="inline-flex items-center justify-center w-11 h-11 rounded-full flex-shrink-0" style={{ backgroundColor: "#ffffff", boxShadow: "0 6px 16px rgba(108,92,231,0.15)" }}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#6c5ce7" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M15 18l-6-6 6-6" />
        </svg>
      </button>
      <h1 className="text-2xl font-bold mt-3">{name || "Mahsulot"}</h1>
      <p className="text-sm text-gray-500 mb-4 tabular-nums">{productCode || "shtrix-kodsiz"}</p>

      <div className="flex gap-1 mb-5 max-w-md rounded-2xl p-1" style={{ background: "#e9e7fb" }}>
        {(
          [
            ["info", "✏️ Ma'lumot"],
            ["sales", "📈 Sotuv"],
            ["moves", "📦 Harakat"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className="flex-1 h-11 rounded-xl text-sm font-bold transition"
            style={tab === k ? { background: "#fff", color: "#5a49d6", boxShadow: "0 4px 12px rgba(108,92,231,0.15)" } : { color: "#8a87b5" }}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === "sales" && <ProductSales productId={productId} stock={stock !== "" ? Number(stock) : null} storePrice={Number(price) || 0} costPrice={costPrice ? Number(costPrice) : null} />}
      {tab === "moves" && <ProductMoves productId={productId} />}

      <div style={{ display: tab === "info" ? undefined : "none" }}>

      <div className="max-w-md space-y-4 bg-gray-50 border rounded-xl p-4">
        <div>
          <label className="text-xs font-bold text-gray-500 px-1 mb-1 block">Mahsulot nomi</label>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full border p-3 rounded-xl bg-white text-black" />
        </div>
        <div>
          <label className="text-xs font-bold text-gray-500 px-1 mb-1 block">Ishlab chiqaruvchi (ixtiyoriy)</label>
          <input type="text" value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} className="w-full border p-3 rounded-xl bg-white text-black" />
          <p className="text-xs text-gray-400 mt-1 px-1">Mijozga mahsulot kartasida ko'rinadi. Bo'sh qoldirilsa, hech narsa ko'rsatilmaydi.</p>
        </div>

        <div className="flex gap-2">
          <div className="flex-1">
            <label className="text-xs font-bold text-gray-500 px-1 mb-1 block">Magazin narxi</label>
            <div className="relative">
              <input type="number" value={price} onChange={(e) => handlePriceChange(e.target.value)} className="w-full border p-3 pr-8 rounded-xl bg-white text-black" />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold pointer-events-none text-sm">₩</span>
            </div>
          </div>
          <div style={{ width: "140px" }}>
            <label className="text-xs font-bold text-gray-500 px-1 mb-1 block truncate">Hajmi</label>
            <input
              type="text"
              value={weightUnit}
              onChange={(e) => setWeightUnit(e.target.value)}
              placeholder="masalan: 1 kg"
              maxLength={20}
              className="w-full border p-3 rounded-xl bg-white text-black"
            />
          </div>
        </div>

        {/* Onlayn narx: odatda magazin narxi bilan bir xil, kerak bo'lsa alohida */}
        <div className="border rounded-xl p-3">
          <label className="flex items-center gap-2 text-sm font-bold text-gray-500 cursor-pointer">
            <input
              type="checkbox"
              checked={onlineSeparate}
              onChange={(e) => {
                setOnlineSeparate(e.target.checked);
                if (e.target.checked && !onlinePrice) setOnlinePrice(price);
              }}
              className="w-5 h-5"
            />
            Onlayn (sayt va ilova) narxi boshqacha
          </label>
          {onlineSeparate ? (
            <div className="relative mt-2">
              <input
                type="number"
                value={onlinePrice}
                onChange={(e) => setOnlinePrice(e.target.value)}
                placeholder="Onlayn narxi"
                className="w-full border p-3 pr-8 rounded-xl bg-white text-black"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold pointer-events-none text-sm">₩</span>
            </div>
          ) : (
            <p className="text-xs text-gray-400 mt-1 px-1">Saytdagi narx magazin narxidan hisoblanadi (Menejer → 🌐 Onlayn narx: ustama foizi).</p>
          )}
        </div>

        <div>
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="text-xs font-bold text-gray-500 px-1 mb-1 block">Kelgan narxi (ixtiyoriy)</label>
              <div className="relative">
                <input type="number" value={costPrice} onChange={(e) => handleCostPriceChange(e.target.value)} className="w-full border p-3 pr-10 rounded-xl bg-yellow-50 text-black" />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 font-bold pointer-events-none">₩</span>
              </div>
            </div>
            <div style={{ width: "88px" }}>
              <label className="text-xs font-bold text-gray-500 px-1 mb-1 block">Foiz</label>
              <div className="relative">
                <input type="number" value={marginPercent} onChange={(e) => handleMarginChange(e.target.value)} className="w-full border p-3 pr-6 rounded-xl bg-yellow-50 text-black" />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 font-bold pointer-events-none">%</span>
              </div>
            </div>
          </div>
          <p className="text-xs text-gray-400 mt-1 px-1">Faqat siz ko'rasiz. Foizni kiritsangiz - narxi avtomatik hisoblanadi; narxni o'zgartirsangiz - foiz o'zi yangilanadi.</p>
        </div>

        <div>
          <label className="text-xs font-bold text-gray-500 px-1 mb-1 block">Soni (bo'sh = cheklovsiz, 0 = sotuvda yo'q)</label>
          <input type="number" value={stock} onChange={(e) => setStock(e.target.value)} className="w-full border p-3 rounded-xl bg-white text-black" />
        </div>

        <div>
          <label className="text-xs font-bold text-gray-500 px-1 mb-1 block">Muddati (yaroqlilik sanasi, ixtiyoriy)</label>
          <div className="flex gap-2">
            <input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className="flex-1 border p-3 rounded-xl bg-white text-black" />
            {expiryDate && (
              <button
                type="button"
                onClick={() => setExpiryDate("")}
                aria-label="Muddatni tozalash"
                className="px-4 bg-gray-100 text-black rounded-xl font-bold"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        <div>
          <label className="text-xs font-bold text-gray-500 px-1 mb-1 block">Kategoriya</label>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full border p-3 rounded-xl bg-white text-black">
            <option value="">Kategoriyani tanlang</option>
            {categoriesList.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
          </select>
        </div>

        <div>
          <label className="text-xs font-bold text-gray-500 px-1 mb-1 block">Mahsulot tavsifi (ixtiyoriy)</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} className="w-full border p-3 rounded-xl bg-white text-black" rows={3} />
        </div>
        <div>
          <label className="text-xs font-bold text-gray-500 px-1 mb-1 block">Kalit so'zlar (vergul bilan, masalan: rolton, lapsha)</label>
          <input type="text" value={keywords} onChange={(e) => setKeywords(e.target.value)} className="w-full border p-3 rounded-xl bg-green-50 text-black" />
          <p className="text-xs text-gray-400 mt-1 px-1">Mijoz qidirganda mahsulot nomi topilmasa ham, shu so'zlar orqali topiladi.</p>
        </div>
        <div>
          <label className="text-xs font-bold text-gray-500 px-1 mb-1 block">Firma / yetkazib beruvchi (faqat siz ko'rasiz)</label>
          <input type="text" value={supplier} onChange={(e) => setSupplier(e.target.value)} className="w-full border p-3 rounded-xl bg-yellow-50 text-black" />
        </div>
        <div>
          <label className="text-xs font-bold text-gray-500 px-1 mb-1 block">Mahsulot kodi / barkod (faqat siz ko'rasiz, mijozga ko'rinmaydi)</label>
          <BarcodeField value={productCode} onChange={setProductCode} inputClassName="border p-3 rounded-xl bg-yellow-50 text-black" />
        </div>
        <div>
          <label className="text-xs font-bold text-gray-500 px-1 mb-1 block">Chegirma narxi (ixtiyoriy)</label>
          <input type="number" value={discountPrice} onChange={(e) => setDiscountPrice(e.target.value)} className="w-full border p-3 rounded-xl bg-orange-50 text-black" />
        </div>

        <div className="p-3 rounded-xl space-y-2" style={{ backgroundColor: "#f0fdf4", border: "1px solid #bbf7d0" }}>
          <p className="text-sm font-bold" style={{ color: "#166534" }}>🍹 Variant (agar bu mahsulotning lazzat/turi bo'lsa)</p>
          <ParentProductPicker options={productOptions} value={parentProductId} onChange={setParentProductId} />
          <div>
            <label className="text-xs font-bold px-1 mb-1 block" style={{ color: "#166534" }}>Qisqa nomi (masalan: Lime, Qulupnay) - lazzat tanlash tugmasida shu ko'rinadi</label>
            <input
              type="text"
              value={variantName}
              onChange={(e) => setVariantName(e.target.value)}
              className="w-full border p-3 rounded-xl bg-white text-black"
            />
          </div>
          <p className="text-xs" style={{ color: "#166534" }}>
            "Bosh mahsulot" tanlansa - bu mahsulot ro'yxatlarda alohida ko'rinmaydi, faqat tanlangan mahsulot sahifasida "lazzat tanlash" tugmasi sifatida chiqadi.
          </p>
        </div>

        <label
          className="flex items-center gap-2 p-3 rounded-xl"
          style={{ backgroundColor: "#dbeafe" }}
        >
          <input type="checkbox" checked={isHot} onChange={(e) => setIsHot(e.target.checked)} className="w-5 h-5" />
          <span className="text-sm font-semibold" style={{ color: "#1e3a8a" }}>
            🇺🇿 O'zbekiston tovari (bosh sahifadagi "O'zbekiston" bo'limida ko'rinadi)
          </span>
        </label>

        <div className="border-2 border-dashed rounded-xl p-4 text-center bg-gray-50">
          <p className="text-sm text-gray-600 mb-2">📷 Mahsulot rasmi</p>
          <input type="file" accept="image/*" onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setImageFile(file);
            setImagePreview(URL.createObjectURL(file));
          }} className="w-full text-black" />
          {(imagePreview || existingImage) && (
            <img src={imagePreview || existingImage} alt="preview" className="mt-3 w-32 h-32 object-cover rounded-xl border mx-auto" />
          )}
        </div>

        <div className="flex gap-2">
          <button onClick={handleSaveProduct} disabled={saving} className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white py-3 rounded-xl">
            {saving ? "Saqlanmoqda..." : "Yangilash"}
          </button>
          <button onClick={() => router.back()} className="px-4 bg-gray-200 text-black rounded-xl font-bold flex items-center justify-center">
            Bekor qilish
          </button>
        </div>
      </div>
      </div>
    </main>
  );
}
