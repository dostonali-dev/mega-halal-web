import { NextRequest, NextResponse } from "next/server";
import { sendCustomerPush } from "@/lib/onesignal";
import { requireStaff } from "@/lib/staffAuth";

// Admin panelidagi "Push xabar" sahifasidan barcha mijozlarga (ilovani
// o'rnatgan har bir odamga) push bildirishnoma yuborish uchun.
export async function POST(req: NextRequest) {
  const auth = await requireStaff(req, "marketing");
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const { title, message, url } = body as { title?: string; message?: string; url?: string };

    if (!title?.trim() || !message?.trim()) {
      return NextResponse.json({ error: "Sarlavha va matn kerak." }, { status: 400 });
    }

    const result = await sendCustomerPush(title.trim(), message.trim(), { url: url?.trim() || undefined });

    if (!result.success) {
      return NextResponse.json({ error: "OneSignal xatoligi: " + result.error }, { status: 502 });
    }

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Kutilmagan xatolik." }, { status: 500 });
  }
}
