import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { DATA_DIR } from "@/lib/db";

const MIME_MAP: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export async function GET(
  _req: Request,
  context: { params: Promise<{ fileName: string }> }
) {
  const { fileName } = await context.params;
  const safeName = path.basename(fileName || "");
  if (!safeName || safeName !== fileName || safeName.startsWith(".")) {
    return NextResponse.json({ error: "Invalid file name" }, { status: 400 });
  }

  // Check persistent DATA_DIR/slips first, then legacy public/uploads/slips fallback
  const primaryPath = path.join(DATA_DIR, "slips", safeName);
  const legacyPath = path.join(process.cwd(), "public", "uploads", "slips", safeName);
  const targetPath = fs.existsSync(primaryPath)
    ? primaryPath
    : fs.existsSync(legacyPath)
      ? legacyPath
      : null;

  if (!targetPath) {
    return NextResponse.json({ error: "Slip not found" }, { status: 404 });
  }

  const ext = path.extname(safeName).toLowerCase();
  const contentType = MIME_MAP[ext] || "application/octet-stream";
  const fileBuffer = fs.readFileSync(targetPath);

  return new NextResponse(fileBuffer, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "private, max-age=86400",
    },
  });
}
