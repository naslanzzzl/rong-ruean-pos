import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/lib/auth";
import { getDb, toBkkTimestamp } from "@/lib/db";

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toExcelCsv(headers: string[], rows: unknown[][]): string {
  // Include UTF-8 BOM (\uFEFF) so Microsoft Excel opens Thai script cleanly without Mojibake
  const headerLine = headers.map(escapeCsvCell).join(",");
  const bodyLines = rows.map((r) => r.map(escapeCsvCell).join(","));
  return `\uFEFF${[headerLine, ...bodyLines].join("\r\n")}`;
}

export async function GET(request: Request) {
  const { authorized } = await requireStaffPermission("admin_reports");
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะเจ้าของร้าน (Admin) เท่านั้นที่ดาวน์โหลดรายงานได้" },
      { status: 403 }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") || "orders";
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const db = getDb();
    const stamp = toBkkTimestamp().slice(0, 10);

    if (type === "members") {
      const rows = db
        .prepare(
          "SELECT id, phone, name, tier, points, total_spent, visit_count, created_at, last_visit_at FROM members ORDER BY total_spent DESC"
        )
        .all() as Array<Record<string, unknown>>;

      const csv = toExcelCsv(
        [
          "รหัสสมาชิก",
          "เบอร์โทรศัพท์",
          "ชื่อสมาชิก",
          "ระดับสมาชิก",
          "แต้มคงเหลือ",
          "ยอดซื้อสะสม (บาท)",
          "จำนวนครั้งที่มา",
          "วันที่สมัคร",
          "ใช้งานล่าสุด",
        ],
        rows.map((r) => [
          r.id,
          `'${r.phone}`,
          r.name,
          r.tier,
          r.points,
          r.total_spent,
          r.visit_count,
          r.created_at,
          r.last_visit_at || "",
        ])
      );

      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="rong-ruean-members-${stamp}.csv"`,
        },
      });
    }

    if (type === "items") {
      const clauses = ["o.status != 'cancelled'"];
      const params: string[] = [];
      if (from) {
        clauses.push("substr(o.created_at, 1, 10) >= ?");
        params.push(from);
      }
      if (to) {
        clauses.push("substr(o.created_at, 1, 10) <= ?");
        params.push(to);
      }

      const rows = db
        .prepare(
          `
        SELECT
          substr(o.created_at, 1, 10) as sale_date,
          o.order_no,
          oi.item_name,
          oi.station,
          oi.options_summary,
          oi.quantity,
          oi.unit_price,
          oi.item_total,
          o.payment_status,
          COALESCE(o.payment_method, '-') as payment_method
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        WHERE ${clauses.join(" AND ")}
        ORDER BY o.id DESC, oi.id ASC
      `
        )
        .all(...params) as Array<Record<string, unknown>>;

      const csv = toExcelCsv(
        [
          "วันที่",
          "เลขที่บิล",
          "ชื่อเมนู",
          "สเตชั่น",
          "ตัวเลือกเพิ่มเติม",
          "จำนวน",
          "ราคาต่อหน่วย",
          "ยอดรวมรายการ",
          "สถานะชำระเงิน",
          "ช่องทางชำระเงิน",
        ],
        rows.map((r) => [
          r.sale_date,
          r.order_no,
          r.item_name,
          r.station === "kitchen" ? "ครัวอาหาร" : "บาร์น้ำ",
          r.options_summary,
          r.quantity,
          r.unit_price,
          r.item_total,
          r.payment_status,
          r.payment_method,
        ])
      );

      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="rong-ruean-item-sales-${stamp}.csv"`,
        },
      });
    }

    // Default: Full Orders & Payments Sales Report (Excel-ready UTF-8 BOM CSV)
    const clauses = ["o.status != 'cancelled'"];
    const params: string[] = [];
    if (from) {
      clauses.push("substr(o.created_at, 1, 10) >= ?");
      params.push(from);
    }
    if (to) {
      clauses.push("substr(o.created_at, 1, 10) <= ?");
      params.push(to);
    }

    const orders = db
      .prepare(
        `
      SELECT
        o.order_no,
        o.created_at,
        o.paid_at,
        o.order_type,
        COALESCE(t.code, '-') as table_code,
        o.customer_name,
        COALESCE(m.phone, '-') as member_phone,
        o.subtotal,
        o.discount,
        o.points_redeemed,
        o.points_discount,
        o.service_charge,
        o.vat,
        o.total,
        o.points_earned,
        o.payment_status,
        COALESCE(o.payment_method, '-') as payment_method,
        (
          SELECT p.slip_ref
          FROM payments p
          WHERE p.order_id = o.id AND p.slip_ref IS NOT NULL
          ORDER BY p.id DESC LIMIT 1
        ) as slip_ref
      FROM orders o
      LEFT JOIN dining_tables t ON t.id = o.table_id
      LEFT JOIN members m ON m.id = o.member_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY o.id DESC
    `
      )
      .all(...params) as Array<Record<string, unknown>>;

    const csv = toExcelCsv(
      [
        "เลขที่บิล",
        "วันเวลาเปิดบิล",
        "วันเวลาชำระเงิน",
        "ประเภทออเดอร์",
        "โต๊ะ",
        "ชื่อลูกค้า",
        "เบอร์สมาชิก",
        "ยอดก่อนลด (บาท)",
        "ส่วนลดปกติ (บาท)",
        "แต้มที่ใช้",
        "ส่วนลดแลกแต้ม (บาท)",
        "Service Charge (บาท)",
        "VAT (บาท)",
        "ยอดสุทธิ (บาท)",
        "แต้มที่ได้รับ",
        "สถานะการชำระ",
        "ช่องทางชำระเงิน",
        "รหัสอ้างอิงสลิป",
      ],
      orders.map((o) => [
        o.order_no,
        o.created_at,
        o.paid_at || "",
        o.order_type === "dine_in" ? "ทานที่ร้าน" : "สั่งกลับบ้าน",
        o.table_code,
        o.customer_name,
        o.member_phone !== "-" ? `'${o.member_phone}` : "-",
        o.subtotal,
        o.discount,
        o.points_redeemed,
        o.points_discount,
        o.service_charge,
        o.vat,
        o.total,
        o.points_earned,
        o.payment_status,
        o.payment_method,
        o.slip_ref || "",
      ])
    );

    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="rong-ruean-sales-${stamp}.csv"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Export ข้อมูลไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
