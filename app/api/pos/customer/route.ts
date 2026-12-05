import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireStaff } from "@/lib/staffAuth";
import { normalizePhone, phoneToEmail } from "@/lib/phone";

// Kassada (POS) yangi mijoz qo'shish. Mijoz Mega ilovasi bilan UMUMIY
// ro'yxatga (profiles) yoziladi: unga tasodifiy parol bilan hisob ochiladi.
// Keyinchalik mijoz ilovada oddiy "Ro'yxatdan o'tish" (SMS kod) orqali shu
// raqam bilan hisobni o'ziniki qilib oladi (lib/claimableAccount.ts) —
// kassada yig'ilgan bonuslari, chegirmasi va qarzi saqlanib qoladi.
export async function POST(req: NextRequest) {
  const auth = await requireStaff(req, ["pos", "customers"]);
  if (auth.error) return auth.error;
  try {
    const { name, phone, discountPercent } = (await req.json()) as {
      name?: string;
      phone?: string;
      discountPercent?: number;
    };

    const digits = normalizePhone(phone || "");
    if (!name?.trim() || digits.length < 10) {
      return NextResponse.json({ error: "Ism va to'g'ri telefon raqamini kiriting." }, { status: 400 });
    }

    const { data: existing } = await supabaseAdmin
      .from("profiles")
      .select("id, name, phone, discount_percent, bonus_balance, debt_balance")
      .eq("phone", digits)
      .maybeSingle();
    if (existing) {
      return NextResponse.json({ error: "Bu raqam bilan mijoz allaqachon bor.", customer: existing }, { status: 409 });
    }

    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: phoneToEmail(digits),
      password: randomBytes(12).toString("hex"),
      email_confirm: true,
    });
    if (createError || !created.user) {
      return NextResponse.json({ error: createError?.message || "Mijoz yaratilmadi." }, { status: 500 });
    }

    const discount = Math.min(Math.max(Number(discountPercent) || 0, 0), 100);
    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .upsert(
        { id: created.user.id, name: name.trim(), phone: digits, discount_percent: discount },
        { onConflict: "id" }
      )
      .select("id, name, phone, discount_percent, bonus_balance, debt_balance")
      .single();
    if (profileError) {
      await supabaseAdmin.auth.admin.deleteUser(created.user.id);
      return NextResponse.json({ error: profileError.message }, { status: 500 });
    }

    return NextResponse.json({ customer: profile });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Kutilmagan xatolik." }, { status: 500 });
  }
}
