import { NextResponse } from "next/server";
import { generateGenericQrDataUrl } from "@/lib/promptpay";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const url = searchParams.get("url");
    if (!url) {
      return NextResponse.json({ error: "Missing url param" }, { status: 400 });
    }
    const qrDataUrl = await generateGenericQrDataUrl(url);
    return NextResponse.json({ qrDataUrl, url });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate QR" },
      { status: 500 }
    );
  }
}
