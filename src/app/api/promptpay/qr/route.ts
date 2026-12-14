import { NextResponse } from "next/server";
import { getSettings } from "@/lib/db";
import {
  formatPromptPayDisplay,
  generatePromptPayQrDataUrl,
} from "@/lib/promptpay";
import type { PromptPayType } from "@/lib/types";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const settings = getSettings();

    const targetId = String(body.promptpayId || settings.promptpay_id);
    const targetType = (body.promptpayType || settings.promptpay_type) as PromptPayType;
    const amount = body.amount !== undefined ? Number(body.amount) : undefined;

    const { payload, qrDataUrl } = await generatePromptPayQrDataUrl(
      targetId,
      amount,
      targetType
    );

    return NextResponse.json({
      payload,
      qrDataUrl,
      accountName: body.accountName || settings.promptpay_name,
      promptpayDisplay: formatPromptPayDisplay(targetId, targetType),
      promptpayType: targetType,
      amount: amount ?? null,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ไม่สามารถสร้าง PromptPay QR ได้" },
      { status: 400 }
    );
  }
}
