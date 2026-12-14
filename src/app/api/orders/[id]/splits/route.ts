import { NextResponse } from "next/server";
import { getDb, getSingleHydratedOrder } from "@/lib/db";
import type { SplitItemAllocation } from "@/lib/types";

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
    return NextResponse.json({ order, splits: order.splits });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ไม่สามารถโหลดข้อมูลแยกบิลได้" },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const orderId = Number(id);
    const body = await request.json();
    const db = getDb();

    const order = getSingleHydratedOrder(orderId);
    if (!order) {
      return NextResponse.json({ error: "ไม่พบออเดอร์นี้" }, { status: 404 });
    }

    const hasPaidSplit = order.splits.some((s) => s.status === "paid");
    if (hasPaidSplit) {
      return NextResponse.json(
        { error: "มีบางท่านชำระเงินแยกบิลไปแล้ว ไม่สามารถตั้งค่าแยกบิลใหม่ทับได้" },
        { status: 400 }
      );
    }

    // Clear previous unpaid splits
    db.prepare("DELETE FROM order_splits WHERE order_id = ? AND status != 'paid'").run(
      orderId
    );

    const mode = body.mode === "items" ? "items" : "equal";
    const targetTotal = order.remaining_amount > 0 ? order.remaining_amount : order.total;

    const insertSplit = db.prepare(`
      INSERT INTO order_splits (
        order_id, split_no, label, split_mode, items_json, amount, status
      ) VALUES (?, ?, ?, ?, ?, ?, 'unpaid')
    `);

    if (mode === "equal") {
      const count = Math.min(12, Math.max(2, Math.floor(Number(body.peopleCount || 2))));
      const baseShare = Math.floor((targetTotal / count) * 100) / 100;
      let allocated = 0;

      for (let i = 1; i <= count; i++) {
        const share =
          i === count
            ? Math.round((targetTotal - allocated) * 100) / 100
            : baseShare;
        allocated = Math.round((allocated + share) * 100) / 100;

        insertSplit.run(
          orderId,
          i,
          `คนที่ ${i} (หาร ${count} คน)`,
          "equal",
          JSON.stringify([]),
          share
        );
      }
    } else {
      // mode === "items"
      // Expect body.groups: Array<{ label?: string; items: Array<{ order_item_id: number; quantity: number }> }>
      const groups: Array<{
        label?: string;
        items: Array<{ order_item_id: number; quantity: number }>;
      }> = Array.isArray(body.groups) ? body.groups : [];

      if (groups.length === 0) {
        return NextResponse.json(
          { error: "กรุณาระบุกลุ่มรายการอาหารที่ต้องการแยกจ่าย" },
          { status: 400 }
        );
      }

      const itemMap = new Map(order.items.map((it) => [it.id, it]));
      const usedQty = new Map<number, number>();
      const multiplier = order.subtotal > 0 ? targetTotal / order.subtotal : 1;

      const builtShares: Array<{
        label: string;
        allocations: SplitItemAllocation[];
        rawSub: number;
      }> = [];

      groups.forEach((g, idx) => {
        const allocations: SplitItemAllocation[] = [];
        let rawSub = 0;
        for (const sel of g.items || []) {
          const item = itemMap.get(Number(sel.order_item_id));
          if (!item) continue;
          const already = usedQty.get(item.id) || 0;
          const avail = Math.max(0, item.quantity - already);
          const qty = Math.min(avail, Math.max(0, Number(sel.quantity || 0)));
          if (qty <= 0) continue;
          usedQty.set(item.id, already + qty);
          const lineAmt = Math.round(item.unit_price * qty * 100) / 100;
          rawSub += lineAmt;
          allocations.push({
            order_item_id: item.id,
            item_name: item.item_name,
            quantity: qty,
            amount: lineAmt,
          });
        }
        if (allocations.length > 0) {
          builtShares.push({
            label: String(g.label || `คนที่ ${idx + 1}`).trim(),
            allocations,
            rawSub,
          });
        }
      });

      // Check leftover items not assigned to any person -> create final remainder split automatically
      const remainderAllocations: SplitItemAllocation[] = [];
      let remainderRawSub = 0;
      for (const item of order.items) {
        const used = usedQty.get(item.id) || 0;
        const left = item.quantity - used;
        if (left > 0) {
          const lineAmt = Math.round(item.unit_price * left * 100) / 100;
          remainderRawSub += lineAmt;
          remainderAllocations.push({
            order_item_id: item.id,
            item_name: item.item_name,
            quantity: left,
            amount: lineAmt,
          });
        }
      }

      if (remainderAllocations.length > 0) {
        builtShares.push({
          label: `บิลส่วนที่เหลือ (${builtShares.length + 1})`,
          allocations: remainderAllocations,
          rawSub: remainderRawSub,
        });
      }

      if (builtShares.length === 0) {
        return NextResponse.json(
          { error: "ยังไม่ได้เลือกรายการอาหารสำหรับแยกบิล" },
          { status: 400 }
        );
      }

      let allocatedTotal = 0;
      builtShares.forEach((sh, idx) => {
        const isLast = idx === builtShares.length - 1;
        const netShare = isLast
          ? Math.max(0, Math.round((targetTotal - allocatedTotal) * 100) / 100)
          : Math.round(sh.rawSub * multiplier * 100) / 100;
        allocatedTotal = Math.round((allocatedTotal + netShare) * 100) / 100;

        insertSplit.run(
          orderId,
          idx + 1,
          sh.label,
          "items",
          JSON.stringify(sh.allocations),
          netShare
        );
      });
    }

    const updated = getSingleHydratedOrder(orderId);
    return NextResponse.json({ order: updated }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ไม่สามารถแยกบิลได้" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const orderId = Number(id);
    const db = getDb();
    const order = getSingleHydratedOrder(orderId);

    if (!order) {
      return NextResponse.json({ error: "ไม่พบออเดอร์นี้" }, { status: 404 });
    }
    if (order.splits.some((s) => s.status === "paid")) {
      return NextResponse.json(
        { error: "มีรายการแยกบิลที่ชำระแล้ว ไม่สามารถยกเลิกการแยกบิลได้" },
        { status: 400 }
      );
    }

    db.prepare("DELETE FROM order_splits WHERE order_id = ?").run(orderId);
    return NextResponse.json({ order: getSingleHydratedOrder(orderId) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ยกเลิกแยกบิลไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
