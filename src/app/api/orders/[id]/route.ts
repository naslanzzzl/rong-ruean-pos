import { NextResponse } from "next/server";
import {
  getDb,
  getSettings,
  getSingleHydratedOrder,
  syncTableStatus,
  toBkkTimestamp,
} from "@/lib/db";
import type { Member } from "@/lib/types";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const order = getSingleHydratedOrder(Number(id));
    if (!order) {
      return NextResponse.json({ error: "ไม่พบออเดอร์นี้" }, { status: 404 });
    }
    return NextResponse.json({ order });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to get order" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const orderId = Number(id);
    const body = await request.json();
    const db = getDb();

    const existing = db
      .prepare("SELECT * FROM orders WHERE id = ?")
      .get(orderId) as
      | {
          id: number;
          order_no: string;
          order_type: string;
          table_id: number | null;
          status: string;
          payment_status: string;
          subtotal: number;
          discount: number;
          points_redeemed: number;
          points_discount: number;
          service_charge: number;
        }
      | undefined;

    if (!existing) {
      return NextResponse.json({ error: "ไม่พบออเดอร์นี้" }, { status: 404 });
    }

    // Link member and optionally redeem points on an unpaid order before checkout
    if (body.member_id !== undefined && existing.payment_status === "unpaid") {
      const settings = getSettings();
      const memberId = body.member_id ? Number(body.member_id) : null;
      let member: Member | null = null;
      if (memberId) {
        const mRow = db.prepare("SELECT * FROM members WHERE id = ?").get(memberId);
        if (mRow) member = JSON.parse(JSON.stringify(mRow)) as Member;
      }

      let addRedeem = 0;
      let addPointsDiscount = 0;
      const reqRedeem = Math.max(0, Math.floor(Number(body.points_redeemed || 0)));
      if (member && reqRedeem > 0 && existing.points_redeemed === 0) {
        const ptVal = Math.max(0.1, Number(settings.point_value_baht || 1));
        const maxBill = Math.max(0, existing.subtotal - existing.discount);
        addRedeem = Math.min(reqRedeem, member.points, Math.floor(maxBill / ptVal));
        addPointsDiscount = Math.round(addRedeem * ptVal * 100) / 100;
      }

      const totalPointsRedeemed = existing.points_redeemed + addRedeem;
      const totalPointsDiscount =
        Math.round((existing.points_discount + addPointsDiscount) * 100) / 100;

      const netBeforeCharges = Math.max(
        0,
        existing.subtotal - existing.discount - totalPointsDiscount
      );
      const serviceCharge =
        existing.order_type === "dine_in" && settings.service_charge_rate > 0
          ? Math.round(netBeforeCharges * (settings.service_charge_rate / 100) * 100) / 100
          : 0;
      const vat =
        Math.round((netBeforeCharges + serviceCharge) * (settings.vat_rate / 100) * 100) /
        100;
      const nextTotal = Math.round((netBeforeCharges + serviceCharge + vat) * 100) / 100;

      db.prepare(`
        UPDATE orders SET
          member_id = ?,
          points_redeemed = ?,
          points_discount = ?,
          service_charge = ?,
          vat = ?,
          total = ?
        WHERE id = ?
      `).run(
        member ? member.id : null,
        totalPointsRedeemed,
        totalPointsDiscount,
        serviceCharge,
        vat,
        nextTotal,
        orderId
      );

      if (member && addRedeem > 0) {
        const now = toBkkTimestamp();
        db.prepare("UPDATE members SET points = MAX(0, points - ?) WHERE id = ?").run(
          addRedeem,
          member.id
        );
        db.prepare(
          `
          INSERT INTO point_transactions (member_id, order_id, type, points, note, created_at)
          VALUES (?, ?, 'redeem', ?, ?, ?)
        `
        ).run(
          member.id,
          orderId,
          -addRedeem,
          `แลกแต้มส่วนลด ฿${addPointsDiscount.toFixed(2)} บิล ${existing.order_no}`,
          now
        );
      }

      // Remove stale unpaid splits if bill total changed
      db.prepare("DELETE FROM order_splits WHERE order_id = ? AND status != 'paid'").run(
        orderId
      );
    }

    // Update a single order item's KDS status
    if (body.item_id && body.item_status) {
      db.prepare("UPDATE order_items SET status = ? WHERE id = ? AND order_id = ?").run(
        String(body.item_status),
        Number(body.item_id),
        orderId
      );

      const itemStatuses = (
        db
          .prepare("SELECT status FROM order_items WHERE order_id = ?")
          .all(orderId) as Array<{ status: string }>
      ).map((r) => r.status);

      let derivedStatus = existing.status;
      if (itemStatuses.every((s) => s === "served")) {
        derivedStatus = "served";
      } else if (itemStatuses.every((s) => s === "ready" || s === "served")) {
        derivedStatus = "ready";
      } else if (
        itemStatuses.some((s) => s === "preparing" || s === "ready" || s === "served")
      ) {
        derivedStatus = "preparing";
      }

      db.prepare("UPDATE orders SET status = ? WHERE id = ?").run(derivedStatus, orderId);
    }

    if (body.status) {
      const nextStatus = String(body.status);
      db.prepare("UPDATE orders SET status = ? WHERE id = ?").run(nextStatus, orderId);

      if (["pending", "preparing", "ready", "served"].includes(nextStatus)) {
        if (body.station) {
          db.prepare(
            "UPDATE order_items SET status = ? WHERE order_id = ? AND station = ?"
          ).run(nextStatus, orderId, String(body.station));
        } else {
          db.prepare("UPDATE order_items SET status = ? WHERE order_id = ?").run(
            nextStatus,
            orderId
          );
        }
      }

      if (nextStatus === "cancelled") {
        syncTableStatus(existing.table_id);
      }
    }

    if (body.request_bill && existing.table_id) {
      db.prepare("UPDATE dining_tables SET status = 'billing' WHERE id = ?").run(
        existing.table_id
      );
    }

    const order = getSingleHydratedOrder(orderId);
    return NextResponse.json({ order });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update order" },
      { status: 500 }
    );
  }
}
