import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/lib/auth";
import { getDb, toBkkTimestamp } from "@/lib/db";

export async function GET() {
  const { authorized } = await requireStaffPermission("admin_reports");
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะเจ้าของร้าน (Admin) เท่านั้นที่เข้าถึงรายงานยอดขายได้" },
      { status: 403 }
    );
  }
  try {
    const db = getDb();
    const todayPrefix = toBkkTimestamp(0, 0).slice(0, 10);

    const todaySummary = db
      .prepare(
        `
      SELECT
        COUNT(*) as order_count,
        COALESCE(SUM(total), 0) as revenue,
        COALESCE(SUM(CASE WHEN payment_method = 'promptpay' THEN total ELSE 0 END), 0) as promptpay_total,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total ELSE 0 END), 0) as cash_total,
        COALESCE(SUM(CASE WHEN payment_method = 'card' THEN total ELSE 0 END), 0) as card_total
      FROM orders
      WHERE payment_status = 'paid' AND substr(created_at, 1, 10) = ?
    `
      )
      .get(todayPrefix) as {
      order_count: number;
      revenue: number;
      promptpay_total: number;
      cash_total: number;
      card_total: number;
    };

    const allTimeSummary = db
      .prepare(
        `
      SELECT
        COUNT(*) as order_count,
        COALESCE(SUM(total), 0) as revenue,
        COALESCE(SUM(CASE WHEN payment_method = 'promptpay' THEN total ELSE 0 END), 0) as promptpay_total,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total ELSE 0 END), 0) as cash_total
      FROM orders
      WHERE payment_status = 'paid'
    `
      )
      .get() as {
      order_count: number;
      revenue: number;
      promptpay_total: number;
      cash_total: number;
    };

    const memberSummary = db
      .prepare(
        `
      SELECT
        COUNT(*) as member_count,
        COALESCE(SUM(points), 0) as total_active_points
      FROM members
    `
      )
      .get() as { member_count: number; total_active_points: number };

    const dailySeriesRaw = db
      .prepare(
        `
      SELECT
        substr(created_at, 1, 10) as day,
        COUNT(*) as orders,
        COALESCE(SUM(total), 0) as revenue,
        COALESCE(SUM(CASE WHEN payment_method = 'promptpay' THEN total ELSE 0 END), 0) as promptpay
      FROM orders
      WHERE payment_status = 'paid'
      GROUP BY substr(created_at, 1, 10)
      ORDER BY day DESC
      LIMIT 7
    `
      )
      .all() as Array<{ day: string; orders: number; revenue: number; promptpay: number }>;

    const topItems = db
      .prepare(
        `
      SELECT
        oi.item_name,
        oi.station,
        SUM(oi.quantity) as total_qty,
        SUM(oi.item_total) as total_sales
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.status != 'cancelled'
      GROUP BY oi.item_name, oi.station
      ORDER BY total_sales DESC
      LIMIT 6
    `
      )
      .all();

    const lowStock = db
      .prepare(
        "SELECT * FROM ingredients WHERE stock_qty <= min_stock_qty ORDER BY stock_qty ASC"
      )
      .all();

    const recentPayments = db
      .prepare(
        `
      SELECT p.*, o.order_no, t.code as table_code
      FROM payments p
      JOIN orders o ON o.id = p.order_id
      LEFT JOIN dining_tables t ON t.id = o.table_id
      ORDER BY p.id DESC
      LIMIT 15
    `
      )
      .all();

    const pendingVerificationCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM orders WHERE payment_status = 'pending_verification'")
        .get() as { c: number }
    ).c;

    return NextResponse.json({
      todayDate: todayPrefix,
      today: JSON.parse(JSON.stringify(todaySummary)),
      allTime: JSON.parse(JSON.stringify(allTimeSummary)),
      members: JSON.parse(JSON.stringify(memberSummary)),
      dailySeries: JSON.parse(JSON.stringify(dailySeriesRaw)).reverse(),
      topItems: JSON.parse(JSON.stringify(topItems)),
      lowStock: JSON.parse(JSON.stringify(lowStock)),
      recentPayments: JSON.parse(JSON.stringify(recentPayments)),
      pendingVerificationCount,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load sales report" },
      { status: 500 }
    );
  }
}
