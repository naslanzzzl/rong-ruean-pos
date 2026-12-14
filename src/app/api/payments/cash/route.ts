import { NextResponse } from "next/server";
import {
  awardPointsForPaidOrder,
  getDb,
  getSingleHydratedOrder,
  syncTableStatus,
  toBkkTimestamp,
} from "@/lib/db";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const orderId = Number(body.orderId);
    const splitId = body.splitId ? Number(body.splitId) : null;
    const method = body.method === "card" ? "card" : "cash";
    const db = getDb();

    const currentOrder = getSingleHydratedOrder(orderId);
    if (!currentOrder) {
      return NextResponse.json({ error: "ไม่พบออเดอร์นี้" }, { status: 404 });
    }

    let dueAmount =
      currentOrder.remaining_amount > 0
        ? currentOrder.remaining_amount
        : currentOrder.total;
    let splitLabel = "";

    if (splitId) {
      const split = currentOrder.splits.find((s) => s.id === splitId);
      if (!split) {
        return NextResponse.json({ error: "ไม่พบรายการแยกบิลนี้" }, { status: 404 });
      }
      if (split.status === "paid") {
        return NextResponse.json({ error: "บิลย่อยนี้ชำระเงินแล้ว" }, { status: 400 });
      }
      dueAmount = split.amount;
      splitLabel = ` (${split.label})`;
    }

    const cashReceived =
      method === "cash" ? Number(body.cashReceived ?? dueAmount) : Number(dueAmount);

    if (method === "cash" && cashReceived + 0.001 < dueAmount) {
      return NextResponse.json(
        { error: "จำนวนเงินสดที่รับมาน้อยกว่ายอดที่ต้องชำระ" },
        { status: 400 }
      );
    }

    const changeAmount =
      method === "cash" ? Math.round((cashReceived - dueAmount) * 100) / 100 : 0;
    const now = toBkkTimestamp();

    db.prepare(`
      INSERT INTO payments (
        order_id, split_id, method, amount, cash_received, change_amount,
        verification_status, verification_message, verified_amount, created_at, verified_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'verified', ?, ?, ?, ?)
    `).run(
      orderId,
      splitId,
      method,
      dueAmount,
      cashReceived,
      changeAmount,
      method === "cash"
        ? `ชำระเงินสด${splitLabel} ฿${cashReceived.toFixed(2)} (ทอน ฿${changeAmount.toFixed(2)})`
        : `ชำระผ่านบัตร${splitLabel} เรียบร้อย`,
      dueAmount,
      now,
      now
    );

    if (splitId) {
      db.prepare(`
        UPDATE order_splits SET
          status = 'paid',
          payment_method = ?,
          paid_at = ?
        WHERE id = ?
      `).run(method, now, splitId);
    } else {
      // Mark any unpaid splits paid when settling full remaining balance
      db.prepare(`
        UPDATE order_splits SET
          status = 'paid',
          payment_method = COALESCE(payment_method, ?),
          paid_at = COALESCE(paid_at, ?)
        WHERE order_id = ? AND status != 'paid'
      `).run(method, now, orderId);
    }

    const paidSum = Number(
      (
        db
          .prepare(
            "SELECT COALESCE(SUM(amount), 0) as s FROM payments WHERE order_id = ? AND verification_status IN ('verified', 'manual_approved')"
          )
          .get(orderId) as { s: number }
      ).s
    );

    const unpaidSplitsLeft = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM order_splits WHERE order_id = ? AND status != 'paid'"
        )
        .get(orderId) as { c: number }
    ).c;

    const isFullyPaid =
      (splitId ? unpaidSplitsLeft === 0 : true) &&
      paidSum + 0.05 >= currentOrder.total;

    if (isFullyPaid) {
      const nextOrderStatus =
        currentOrder.status === "served" ? "completed" : currentOrder.status;
      db.prepare(`
        UPDATE orders SET
          payment_status = 'paid',
          payment_method = ?,
          status = ?,
          paid_at = ?
        WHERE id = ?
      `).run(method, nextOrderStatus, now, orderId);

      awardPointsForPaidOrder(orderId);
      syncTableStatus(currentOrder.table_id);
    } else {
      db.prepare("UPDATE orders SET payment_status = 'partial' WHERE id = ?").run(
        orderId
      );
    }

    const order = getSingleHydratedOrder(orderId);
    return NextResponse.json({ order, changeAmount, fullyPaid: isFullyPaid });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ไม่สามารถบันทึกการชำระเงินได้" },
      { status: 500 }
    );
  }
}
