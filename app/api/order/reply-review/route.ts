import { NextRequest, NextResponse } from "next/server";
import { sendCustomerPush } from "@/lib/onesignal";
import { requireStaff } from "@/lib/staffAuth";

// Admin mijozning buyurtmaga yozgan baho-izohiga javob yozganda, mijozning
// o'ziga (agar ro'yxatdan o'tgan bo'lsa) push bildirishnoma yuboriladi.
export async function POST(req: NextRequest) {
  const auth = await requireStaff(req, "orders");
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const { orderId, userId, reply } = body as {
      orderId?: number | string;
      userId?: string | null;
      reply?: string;
    };

    if (!orderId || !reply) {
      return NextResponse.json({ error: "orderId va reply kerak." }, { status: 400 });
    }

    let pushResult: { success: boolean; error?: string } | null = null;
    if (userId) {
      pushResult = await sendCustomerPush("💬 Buyurtmangizga javob keldi", reply, {
        url: `/profile/orders/${orderId}`,
        externalUserId: userId,
      });
      if (!pushResult.success) {
        console.error("Push yuborilmadi (reply-review):", pushResult.error);
      }
    }

    return NextResponse.json({ success: true, pushResult });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Kutilmagan xatolik." }, { status: 500 });
  }
}
