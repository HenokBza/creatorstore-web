import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { FieldValue } from "firebase-admin/firestore";
import {
  buildTelebirrCheckoutUrl,
  createMerchantOrderId,
  createTelebirrPreOrder,
} from "@/lib/telebirr";

interface CreateRegistrationOrderBody {
  fullName?: string;
  email?: string;
  phone?: string;
  storeName?: string;
  userId?: string;
  amountEtb?: string | number;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as CreateRegistrationOrderBody;

    const fullName = (body.fullName || "").trim();
    const email = (body.email || "").trim().toLowerCase();
    const phone = (body.phone || "").trim();
    const storeName = (body.storeName || "").trim();
    const userId = (body.userId || "").trim();

    // One-time local Ethiopian registration fee in ETB (default 300 ETB)
    const rawAmount = body.amountEtb ?? "50";
    const numericAmount = Number(rawAmount);

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return NextResponse.json(
        { error: "Invalid registration fee amount." },
        { status: 400 }
      );
    }

    if (!email && !phone && !userId) {
      return NextResponse.json(
        { error: "Please provide an email, phone number, or user ID." },
        { status: 400 }
      );
    }

    const totalAmount = numericAmount.toFixed(2);
    const merchOrderId = createMerchantOrderId("REG");

    const orderRef = adminDb
      .collection("telebirrRegistrationOrders")
      .doc(merchOrderId);

    await orderRef.set({
      merchOrderId,
      userId: userId || null,
      fullName: fullName || null,
      email: email || null,
      phone: phone || null,
      storeName: storeName || null,
      amount: numericAmount,
      totalAmountString: totalAmount,
      currency: "ETB",
      purpose: "creator_registration_fee",
      status: "pending",
      paymentVerified: false,
      prepayId: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

   const preOrder = await createTelebirrPreOrder({
  merchOrderId,
  title: "CreatorStore Registration Fee",
  totalAmount,
  callbackInfo: merchOrderId.slice(0, 64),
});

    const checkoutUrl = buildTelebirrCheckoutUrl(preOrder.prepayId);

    await orderRef.update({
      prepayId: preOrder.prepayId,
      status: "awaiting_payment",
      updatedAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      success: true,
      merchOrderId,
      prepayId: preOrder.prepayId,
      checkoutUrl,
    });
  } catch (error) {
    console.error("Error creating Telebirr registration order:", error);
    const message =
      error instanceof Error
        ? error.message
        : "Failed to initialize Telebirr checkout.";

    return NextResponse.json({ error: message }, { status: 500 });
  }
}