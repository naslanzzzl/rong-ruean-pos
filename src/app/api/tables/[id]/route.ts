import { NextResponse } from "next/server";
import { getDb, getTablesWithSummary } from "@/lib/db";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const db = getDb();

    if (body.status) {
      db.prepare("UPDATE dining_tables SET status = ? WHERE id = ?").run(
        String(body.status),
        Number(id)
      );
    }

    return NextResponse.json({ tables: getTablesWithSummary() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update table" },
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
    const db = getDb();
    db.prepare("DELETE FROM dining_tables WHERE id = ?").run(Number(id));
    return NextResponse.json({ tables: getTablesWithSummary() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete table" },
      { status: 500 }
    );
  }
}
