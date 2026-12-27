import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/lib/auth";
import {
  DATA_DIR,
  awardPointsForPaidOrder,
  getDb,
  getSettings,
  getSingleHydratedOrder,
  syncTableStatus,
  toBkkTimestamp,
} from "@/lib/db";
import { generatePromptPayPayload } from "@/lib/promptpay";
import {
  formatOrderNotificationText,
  sendExternalNotifications,
} from "@/lib/notifier";

const SLIP_DIR = path.join(DATA_DIR, "slips");

export async function POST(request: Request) {
  const { authorized } = await requireStaffPermission("approve_slip");
  try {
    const formData = await request.formData();
    const orderId = Number(formData.get("orderId"));
    const rawSplitId = formData.get("splitId");
    const splitId = rawSplitId ? Number(rawSplitId) : null;
    const manualApprove = authorized && formData.get("manualApprove") === "true";
    const file = formData.get("file");

    const db = getDb();
    const settings = getSettings();

    const currentOrder = getSingleHydratedOrder(orderId);
    if (!currentOrder) {
      return NextResponse.json({ error: "ไม่พบออเดอร์นี้" }, { status: 404 });
    }

    if (!authorized) {
      // Allow customer self-service PromptPay for online orders OR tables with allow_promptpay
      let allowed = currentOrder.order_type === "online";
      if (!allowed && currentOrder.table_id) {
        const tbl = db
          .prepare("SELECT allow_promptpay FROM dining_tables WHERE id = ?")
          .get(currentOrder.table_id) as { allow_promptpay?: number } | undefined;
        allowed = Boolean(tbl?.allow_promptpay);
      }
      if (!allowed) {
        return NextResponse.json(
          { error: "โต๊ะนี้ปิดรับชำระเงินพร้อมเพย์ฝั่งลูกค้า กรุณาชำระเงินที่เคาน์เตอร์" },
          { status: 403 }
        );
      }
    }

    let expectedAmount =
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
      expectedAmount = split.amount;
      splitLabel = ` (${split.label})`;
    }

    const now = toBkkTimestamp();
    const payload = generatePromptPayPayload(
      settings.promptpay_id,
      expectedAmount,
      settings.promptpay_type
    );

    const finalizeSettlementState = (isThisPaymentPaid: boolean, slipPath?: string | null, slipRef?: string | null) => {
      if (splitId) {
        db.prepare(`
          UPDATE order_splits SET
            status = ?,
            payment_method = 'promptpay',
            slip_image_path = COALESCE(?, slip_image_path),
            slip_ref = COALESCE(?, slip_ref),
            paid_at = ?
          WHERE id = ?
        `).run(
          isThisPaymentPaid ? "paid" : "pending_verification",
          slipPath || null,
          slipRef || null,
          isThisPaymentPaid ? now : null,
          splitId
        );
      } else if (isThisPaymentPaid) {
        db.prepare(`
          UPDATE order_splits SET
            status = 'paid',
            payment_method = COALESCE(payment_method, 'promptpay'),
            paid_at = COALESCE(paid_at, ?)
          WHERE order_id = ? AND status != 'paid'
        `).run(now, orderId);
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

      const fullyPaid =
        isThisPaymentPaid &&
        (splitId ? unpaidSplitsLeft === 0 : true) &&
        paidSum + 0.05 >= currentOrder.total;

      if (fullyPaid) {
        db.prepare(`
          UPDATE orders SET
            payment_status = 'paid',
            payment_method = 'promptpay',
            status = CASE WHEN status = 'served' THEN 'completed' ELSE status END,
            paid_at = ?
          WHERE id = ?
        `).run(now, orderId);
        awardPointsForPaidOrder(orderId);
        syncTableStatus(currentOrder.table_id);
      } else if (isThisPaymentPaid && splitId) {
        db.prepare(
          "UPDATE orders SET payment_status = 'partial', payment_method = 'promptpay' WHERE id = ?"
        ).run(orderId);
      } else {
        db.prepare(
          "UPDATE orders SET payment_status = 'pending_verification', payment_method = 'promptpay' WHERE id = ?"
        ).run(orderId);
        if (currentOrder.table_id) {
          db.prepare("UPDATE dining_tables SET status = 'billing' WHERE id = ?").run(
            currentOrder.table_id
          );
        }
      }

      return fullyPaid;
    };

    // Manual cashier confirmation without uploading a file
    if (manualApprove && !(file instanceof File && file.size > 0)) {
      db.prepare(`
        INSERT INTO payments (
          order_id, split_id, method, amount, promptpay_payload, slip_provider,
          verification_status, verification_message, verified_receiver, verified_amount, created_at, verified_at
        ) VALUES (?, ?, 'promptpay', ?, ?, 'manual', 'manual_approved', ?, ?, ?, ?, ?)
      `).run(
        orderId,
        splitId,
        expectedAmount,
        payload,
        `พนักงานตรวจสอบยอดโอน${splitLabel} และกดยืนยันรับเงินพร้อมเพย์แล้ว`,
        settings.promptpay_name,
        expectedAmount,
        now,
        now
      );

      const fullyPaid = finalizeSettlementState(true);
      const order = getSingleHydratedOrder(orderId);

      return NextResponse.json({
        order,
        markedPaid: true,
        fullyPaid,
        verification: {
          provider: "manual",
          verified: true,
          status: "manual_approved",
          message: `ยืนยันรับเงินพร้อมเพย์${splitLabel} ฿${expectedAmount.toFixed(2)} เรียบร้อยแล้ว`,
          amount: expectedAmount,
        },
      });
    }

    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: "กรุณาอัปโหลดรูปภาพสลิปโอนเงิน" }, { status: 400 });
    }

    if (!fs.existsSync(SLIP_DIR)) {
      fs.mkdirSync(SLIP_DIR, { recursive: true });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);
    const ext = path.extname(file.name || ".jpg").toLowerCase() || ".jpg";
    const safeExt = [".jpg", ".jpeg", ".png", ".webp"].includes(ext) ? ext : ".jpg";
    const fileName = `slip-${orderId}${splitId ? `-s${splitId}` : ""}-${Date.now()}${safeExt}`;
    const fullPath = path.join(SLIP_DIR, fileName);
    fs.writeFileSync(fullPath, buffer);
    const publicPath = `/api/slips/${fileName}`;

    const shouldMarkPaid = Boolean(manualApprove);
    const slipRef = `SLIP-${orderId}-${Date.now()}`;
    const paymentVerificationStatus = shouldMarkPaid ? "manual_approved" : "pending";
    const verifyMsg = shouldMarkPaid
      ? `พนักงานตรวจสอบสลิป${splitLabel} และยืนยันยอดโอน ฿${expectedAmount.toFixed(2)} เรียบร้อยแล้ว`
      : `แนบสลิปเรียบร้อยแล้ว — รอทางร้านตรวจสอบยอดเงิน ฿${expectedAmount.toFixed(2)} จากสลิปก่อนยืนยันและส่งเข้าครัว`;

    db.prepare(`
      INSERT INTO payments (
        order_id, split_id, method, amount, promptpay_payload, slip_image_path,
        slip_ref, slip_provider, verification_status, verification_message,
        verification_raw_json, verified_sender, verified_bank, verified_receiver,
        verified_amount, created_at, verified_at
      ) VALUES (?, ?, 'promptpay', ?, ?, ?, ?, 'manual', ?, ?, '{}', NULL, NULL, ?, ?, ?, ?)
    `).run(
      orderId,
      splitId,
      expectedAmount,
      payload,
      publicPath,
      slipRef,
      paymentVerificationStatus,
      verifyMsg,
      settings.promptpay_name,
      shouldMarkPaid ? expectedAmount : null,
      now,
      shouldMarkPaid ? now : null
    );

    const fullyPaid = finalizeSettlementState(shouldMarkPaid, publicPath, slipRef);
    const order = getSingleHydratedOrder(orderId);

    if (order && !shouldMarkPaid && (settings.notify_on_order ?? 1) === 1) {
      void sendExternalNotifications(
        settings,
        formatOrderNotificationText(order, "slip_uploaded"),
        publicPath
      ).catch(() => {});
    }

    return NextResponse.json({
      order,
      slipImagePath: publicPath,
      verification: {
        provider: "manual",
        verified: shouldMarkPaid,
        status: paymentVerificationStatus,
        message: verifyMsg,
        transRef: slipRef,
        amount: expectedAmount,
      },
      markedPaid: shouldMarkPaid,
      fullyPaid,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "เกิดข้อผิดพลาดขณะบันทึกสลิป" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const { authorized } = await requireStaffPermission("approve_slip");
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะพนักงานแคชเชียร์หรือเจ้าของร้านเท่านั้นที่อนุมัติสลิปได้" },
      { status: 403 }
    );
  }
  try {
    const body = await request.json();
    const paymentId = Number(body.paymentId);
    const action = body.action === "reject" ? "reject" : "approve";
    const db = getDb();

    const payment = db
      .prepare("SELECT * FROM payments WHERE id = ?")
      .get(paymentId) as
      | { id: number; order_id: number; split_id: number | null }
      | undefined;

    if (!payment) {
      return NextResponse.json({ error: "ไม่พบรายการชำระเงินนี้" }, { status: 404 });
    }

    const orderRow = getSingleHydratedOrder(payment.order_id);
    const now = toBkkTimestamp();

    if (action === "approve") {
      db.prepare(`
        UPDATE payments SET
          verification_status = 'manual_approved',
          verification_message = 'อนุมัติสลิปโดยพนักงานหน้าร้าน',
          verified_at = ?
        WHERE id = ?
      `).run(now, paymentId);

      if (payment.split_id) {
        db.prepare(
          "UPDATE order_splits SET status = 'paid', paid_at = ? WHERE id = ?"
        ).run(now, payment.split_id);
      }

      const paidSum = Number(
        (
          db
            .prepare(
              "SELECT COALESCE(SUM(amount), 0) as s FROM payments WHERE order_id = ? AND verification_status IN ('verified', 'manual_approved')"
            )
            .get(payment.order_id) as { s: number }
        ).s
      );
      const unpaidSplits = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM order_splits WHERE order_id = ? AND status != 'paid'"
          )
          .get(payment.order_id) as { c: number }
      ).c;

      if (orderRow && unpaidSplits === 0 && paidSum + 0.05 >= orderRow.total) {
        db.prepare(`
          UPDATE orders SET
            payment_status = 'paid',
            payment_method = 'promptpay',
            paid_at = ?
          WHERE id = ?
        `).run(now, payment.order_id);
        awardPointsForPaidOrder(payment.order_id);
        syncTableStatus(orderRow.table_id);
      } else {
        db.prepare("UPDATE orders SET payment_status = 'partial' WHERE id = ?").run(
          payment.order_id
        );
      }
    } else {
      db.prepare(`
        UPDATE payments SET
          verification_status = 'failed',
          verification_message = 'ปฏิเสธสลิปโดยพนักงาน กรุณาตรวจสอบและแนบใหม่'
        WHERE id = ?
      `).run(paymentId);

      if (payment.split_id) {
        db.prepare("UPDATE order_splits SET status = 'unpaid' WHERE id = ?").run(
          payment.split_id
        );
      }

      db.prepare("UPDATE orders SET payment_status = 'unpaid' WHERE id = ?").run(
        payment.order_id
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update slip status" },
      { status: 500 }
    );
  }
}
