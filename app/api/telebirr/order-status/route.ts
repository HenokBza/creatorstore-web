import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { FieldValue } from "firebase-admin/firestore";
import { queryTelebirrOrder } from "@/lib/telebirr";

export async function GET(req: NextRequest) {
  try {
    const merchOrderId = (
      req.nextUrl.searchParams.get("merchOrderId") || ""
    ).trim();

    if (!merchOrderId) {
      return NextResponse.json(
        { error: "Missing merchOrderId query parameter." },
        { status: 400 }
      );
    }

    const orderRef = adminDb
      .collection("telebirrRegistrationOrders")
      .doc(merchOrderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      return NextResponse.json(
        { error: "Registration order not found." },
        { status: 404 }
      );
    }

    const currentData = orderSnap.data() || {};
    let paid = Boolean(currentData.paymentVerified);
    let status: string = currentData.status || "pending";
    let tradeStatus: string = currentData.tradeStatus || "";

    if (!paid) {
      try {
        const queried = await queryTelebirrOrder(merchOrderId);
        const biz = queried?.biz_content || {};
        const remoteStatus = String(
          biz.trade_status || biz.order_status || ""
        ).trim();

        if (remoteStatus) {
          tradeStatus = remoteStatus;
        }

        if (
          remoteStatus === "PAY_SUCCESS" ||
          remoteStatus === "Completed"
        ) {
          paid = true;
          status = "paid";

          await orderRef.update({
            tradeStatus: remoteStatus,
            paymentOrderId:
              biz.payment_order_id || currentData.paymentOrderId || null,
            transId: biz.trans_id || currentData.transId || null,
            status: "paid",
            paymentVerified: true,
            paidAt: currentData.paidAt || FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else if (
          remoteStatus === "PAY_FAILED" ||
          remoteStatus === "Failure" ||
          remoteStatus === "Expired" ||
          remoteStatus === "ORDER_CLOSED"
        ) {
          status = "failed";
          await orderRef.update({
            tradeStatus: remoteStatus,
            status: "failed",
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      } catch (queryErr) {
        console.error("Telebirr order-status queryOrder error:", queryErr);
      }
    }

    return NextResponse.json({
      merchOrderId,
      paid,
      status,
      tradeStatus,
    });
  } catch (error) {
    console.error("Error checking Telebirr order status:", error);
    return NextResponse.json(
      { error: "Failed to check Telebirr order status." },
      { status: 500 }
    );
  }
}