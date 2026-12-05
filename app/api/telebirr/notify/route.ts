import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { FieldValue } from "firebase-admin/firestore";
import { queryTelebirrOrder } from "@/lib/telebirr";

interface TelebirrNotifyPayload {
  notify_url?: string;
  appid?: string;
  notify_time?: string;
  merch_code?: string;
  merch_order_id?: string;
  merchOrderId?: string;
  payment_order_id?: string;
  total_amount?: string;
  trans_id?: string;
  trans_currency?: string;
  trade_status?: string;
  trans_end_time?: string;
  callback_info?: string;
  sign?: string;
  sign_type?: string;
}

async function parseNotifyBody(req: NextRequest): Promise<TelebirrNotifyPayload> {
  const contentType = req.headers.get("content-type") || "";
  const rawText = await req.text();

  if (!rawText) {
    return {};
  }

  if (contentType.includes("application/json")) {
    return JSON.parse(rawText) as TelebirrNotifyPayload;
  }

  if (contentType.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(rawText);
    const obj: Record<string, string> = {};
    params.forEach((value, key) => {
      obj[key] = value;
    });
    return obj as TelebirrNotifyPayload;
  }

  try {
    return JSON.parse(rawText) as TelebirrNotifyPayload;
  } catch {
    return {};
  }
}

export async function POST(req: NextRequest) {
  try {
    const payload = await parseNotifyBody(req);
    const merchOrderId = (
      payload.merch_order_id ||
      payload.merchOrderId ||
      ""
    ).trim();

    if (!merchOrderId) {
      return NextResponse.json(
        { error: "Missing merch_order_id in Telebirr notification." },
        { status: 400 }
      );
    }

    const orderRef = adminDb
      .collection("telebirrRegistrationOrders")
      .doc(merchOrderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      console.warn("Telebirr notify received for unknown order:", merchOrderId);
      return NextResponse.json(
        { error: "Order not found." },
        { status: 404 }
      );
    }

    const orderData = orderSnap.data() || {};
    let normalizedStatus = (payload.trade_status || "").trim();

    // Optional server-side order query fallback if status isn't explicitly Completed
    if (normalizedStatus !== "Completed" && normalizedStatus !== "PAY_SUCCESS") {
      try {
        const queried = await queryTelebirrOrder(merchOrderId);
        const queriedStatus =
          queried?.biz_content?.trade_status ||
          queried?.biz_content?.order_status ||
          "";
        if (queriedStatus) {
          normalizedStatus = String(queriedStatus);
        }
      } catch (queryErr) {
        console.error("Telebirr queryOrder fallback error:", queryErr);
      }
    }

    const isPaid =
      normalizedStatus === "Completed" || normalizedStatus === "PAY_SUCCESS";

    const isFailed =
      normalizedStatus === "Failure" ||
      normalizedStatus === "PAY_FAILED" ||
      normalizedStatus === "Expired" ||
      normalizedStatus === "ORDER_CLOSED";

    await adminDb.runTransaction(async (tx) => {
      const freshSnap = await tx.get(orderRef);
      if (!freshSnap.exists) return;

      const freshData = freshSnap.data() || {};
      const alreadyVerified = Boolean(freshData.paymentVerified);

      tx.update(orderRef, {
        tradeStatus: normalizedStatus || "UNKNOWN",
        paymentOrderId: payload.payment_order_id || freshData.paymentOrderId || null,
        transId: payload.trans_id || freshData.transId || null,
        transEndTime: payload.trans_end_time || freshData.transEndTime || null,
        rawNotifyPayload: payload,
        status: alreadyVerified
          ? "paid"
          : isPaid
          ? "paid"
          : isFailed
          ? "failed"
          : "pending",
        paymentVerified: alreadyVerified || isPaid,
        paidAt: isPaid && !alreadyVerified
          ? FieldValue.serverTimestamp()
          : freshData.paidAt || null,
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (isPaid && !alreadyVerified) {
        const userId =
          typeof freshData.userId === "string" && freshData.userId
            ? freshData.userId
            : null;
        const email =
          typeof freshData.email === "string" && freshData.email
            ? freshData.email
            : null;

        if (userId) {
          const userRef = adminDb.collection("users").doc(userId);
          tx.set(
            userRef,
            {
              registrationPaid: true,
              registrationFeeAmount: freshData.amount ?? 50,
              registrationCurrency: "ETB",
              registrationOrderId: merchOrderId,
              registrationPaidAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        } else if (email) {
          const pendingRef = adminDb
            .collection("pendingApplications")
            .doc(email.replace(/[^a-zA-Z0-9_-]/g, "_"));
          tx.set(
            pendingRef,
            {
              email,
              fullName: freshData.fullName || null,
              phone: freshData.phone || null,
              storeName: freshData.storeName || null,
              registrationPaid: true,
              registrationFeeAmount: freshData.amount ?? 50,
              registrationCurrency: "ETB",
              registrationOrderId: merchOrderId,
              registrationPaidAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        }
      }
    });

    return NextResponse.json({
      success: true,
      merchOrderId,
      status: isPaid ? "paid" : isFailed ? "failed" : "pending",
    });
  } catch (error) {
    console.error("Error in Telebirr notify handler:", error);
    return NextResponse.json(
      { error: "Failed to process Telebirr notification." },
      { status: 500 }
    );
  }
}