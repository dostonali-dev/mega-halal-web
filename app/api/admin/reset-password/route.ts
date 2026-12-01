import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireStaff } from "@/lib/staffAuth";

export async function POST(req: NextRequest) {
  const auth = await requireStaff(req, "customers");
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const { userId, newPassword } = body as {
      userId?: string;
      newPassword?: string;
    };


    if (!userId || !newPassword || newPassword.length < 4) {
      return NextResponse.json({ error: "userId va kamida 4 belgili parol kerak." }, { status: 400 });
    }

    // Bu yerdan faqat MIJOZ parolini o'zgartirish mumkin, xodimnikini emas
    const { data: isStaff } = await supabaseAdmin.from("staff").select("id").eq("id", userId).maybeSingle();
    if (isStaff) return NextResponse.json({ error: "Xodim parolini faqat \"Xodimlar\" bo'limidan o'zgartirish mumkin." }, { status: 403 });

    const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      password: newPassword,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Kutilmagan xatolik." }, { status: 500 });
  }
}
