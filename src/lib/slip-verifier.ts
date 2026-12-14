import crypto from "node:crypto";
import type { ShopSettings, SlipProvider } from "./types";

export interface SlipVerifyInput {
  fileBuffer: Buffer;
  fileName: string;
  mimeType: string;
  expectedAmount: number;
  settings: ShopSettings;
  isDuplicateRef: (ref: string) => boolean;
}

export interface SlipVerifyResult {
  provider: SlipProvider;
  verified: boolean;
  status: "verified" | "failed" | "pending";
  message: string;
  transRef: string | null;
  amount: number | null;
  senderName: string | null;
  senderBank: string | null;
  receiverName: string | null;
  raw: Record<string, unknown>;
}

/**
 * Pluggable Slip Verification Engine:
 * - "slipok": Live SlipOK API (https://api.slipok.com/api/line/apikey/{branchId})
 * - "easyslip": Live EasySlip API (https://developer.easyslip.com/api/v1/verify)
 * - "mock": Sandbox / Demo mode with duplicate-file hash check & amount validation
 */
export async function verifyBankSlip(input: SlipVerifyInput): Promise<SlipVerifyResult> {
  const provider = input.settings.slip_provider || "mock";

  if (provider === "slipok") {
    return verifyWithSlipOK(input);
  }
  if (provider === "easyslip") {
    return verifyWithEasySlip(input);
  }
  return verifyWithSandboxMock(input);
}

async function verifyWithSlipOK(input: SlipVerifyInput): Promise<SlipVerifyResult> {
  const branchId = input.settings.slipok_branch_id || process.env.SLIPOK_BRANCH_ID || "";
  const apiKey = input.settings.slipok_api_key || process.env.SLIPOK_API_KEY || "";

  if (!branchId || !apiKey) {
    return {
      provider: "slipok",
      verified: false,
      status: "pending",
      message:
        "ยังไม่ได้ตั้งค่า SlipOK Branch ID หรือ API Key — บันทึกสลิปไว้รอพนักงานตรวจสอบด้วยตนเอง",
      transRef: null,
      amount: null,
      senderName: null,
      senderBank: null,
      receiverName: null,
      raw: { error: "MISSING_SLIPOK_CREDENTIALS" },
    };
  }

  try {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(input.fileBuffer)], {
      type: input.mimeType || "image/jpeg",
    });
    form.append("files", blob, input.fileName || "slip.jpg");
    form.append("log", "true");
    form.append("amount", input.expectedAmount.toFixed(2));

    const res = await fetch(
      `https://api.slipok.com/api/line/apikey/${encodeURIComponent(branchId)}`,
      {
        method: "POST",
        headers: {
          "x-authorization": apiKey,
        },
        body: form,
      }
    );

    const json = (await res.json()) as Record<string, unknown>;
    const data = (json.data || {}) as Record<string, unknown>;

    if (!res.ok || json.success === false) {
      return {
        provider: "slipok",
        verified: false,
        status: "failed",
        message: String(json.message || "SlipOK ไม่สามารถยืนยันสลิปนี้ได้"),
        transRef: data.transRef ? String(data.transRef) : null,
        amount: data.amount != null ? Number(data.amount) : null,
        senderName:
          (data.sender as Record<string, unknown> | undefined)?.displayName
            ? String((data.sender as Record<string, unknown>).displayName)
            : null,
        senderBank: data.sendingBank ? String(data.sendingBank) : null,
        receiverName:
          (data.receiver as Record<string, unknown> | undefined)?.displayName
            ? String((data.receiver as Record<string, unknown>).displayName)
            : null,
        raw: json,
      };
    }

    const transRef = data.transRef ? String(data.transRef) : null;
    if (transRef && input.isDuplicateRef(transRef)) {
      return {
        provider: "slipok",
        verified: false,
        status: "failed",
        message: `สลิปซ้ำ! รหัสอ้างอิง ${transRef} ถูกใช้งานไปแล้วในระบบ`,
        transRef,
        amount: data.amount != null ? Number(data.amount) : null,
        senderName: null,
        senderBank: null,
        receiverName: null,
        raw: json,
      };
    }

    const paidAmount = Number(data.amount || 0);
    const amountMatches = Math.abs(paidAmount - input.expectedAmount) <= 0.5;

    return {
      provider: "slipok",
      verified: amountMatches,
      status: amountMatches ? "verified" : "failed",
      message: amountMatches
        ? `SlipOK ยืนยันสลิปถูกต้อง ยอด ฿${paidAmount.toFixed(2)}`
        : `ยอดโอนไม่ตรงกับบิล (สลิป ฿${paidAmount.toFixed(2)} / บิล ฿${input.expectedAmount.toFixed(2)})`,
      transRef,
      amount: paidAmount,
      senderName:
        (data.sender as Record<string, unknown> | undefined)?.displayName
          ? String((data.sender as Record<string, unknown>).displayName)
          : null,
      senderBank: data.sendingBank ? String(data.sendingBank) : null,
      receiverName:
        (data.receiver as Record<string, unknown> | undefined)?.displayName
          ? String((data.receiver as Record<string, unknown>).displayName)
          : input.settings.promptpay_name,
      raw: json,
    };
  } catch (err) {
    return {
      provider: "slipok",
      verified: false,
      status: "pending",
      message: `เชื่อมต่อ SlipOK ไม่สำเร็จ (${err instanceof Error ? err.message : "network error"}) — รอพนักงานตรวจสอบ`,
      transRef: null,
      amount: null,
      senderName: null,
      senderBank: null,
      receiverName: null,
      raw: { error: String(err) },
    };
  }
}

async function verifyWithEasySlip(input: SlipVerifyInput): Promise<SlipVerifyResult> {
  const apiKey = input.settings.easyslip_api_key || process.env.EASYSLIP_API_KEY || "";

  if (!apiKey) {
    return {
      provider: "easyslip",
      verified: false,
      status: "pending",
      message:
        "ยังไม่ได้ตั้งค่า EasySlip API Key — บันทึกสลิปไว้รอพนักงานตรวจสอบด้วยตนเอง",
      transRef: null,
      amount: null,
      senderName: null,
      senderBank: null,
      receiverName: null,
      raw: { error: "MISSING_EASYSLIP_CREDENTIALS" },
    };
  }

  try {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(input.fileBuffer)], {
      type: input.mimeType || "image/jpeg",
    });
    form.append("file", blob, input.fileName || "slip.jpg");

    const res = await fetch("https://developer.easyslip.com/api/v1/verify", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
    });

    const json = (await res.json()) as Record<string, unknown>;
    const data = (json.data || {}) as Record<string, unknown>;

    if (!res.ok || Number(json.status) !== 200) {
      return {
        provider: "easyslip",
        verified: false,
        status: "failed",
        message: String(json.message || "EasySlip ไม่สามารถตรวจสอบสลิปนี้ได้"),
        transRef: null,
        amount: null,
        senderName: null,
        senderBank: null,
        receiverName: null,
        raw: json,
      };
    }

    const transRef = data.transRef ? String(data.transRef) : null;
    if (transRef && input.isDuplicateRef(transRef)) {
      return {
        provider: "easyslip",
        verified: false,
        status: "failed",
        message: `สลิปซ้ำ! รหัสอ้างอิง ${transRef} ถูกใช้งานไปแล้วในระบบ`,
        transRef,
        amount: null,
        senderName: null,
        senderBank: null,
        receiverName: null,
        raw: json,
      };
    }

    const amountObj = (data.amount || {}) as Record<string, unknown>;
    const paidAmount = Number(amountObj.amount ?? data.amount ?? 0);
    const amountMatches = Math.abs(paidAmount - input.expectedAmount) <= 0.5;
    const sender = (data.sender || {}) as Record<string, unknown>;
    const senderAcc = (sender.account || {}) as Record<string, unknown>;
    const senderNameObj = (senderAcc.name || {}) as Record<string, unknown>;
    const senderBankObj = (sender.bank || {}) as Record<string, unknown>;
    const receiver = (data.receiver || {}) as Record<string, unknown>;
    const receiverAcc = (receiver.account || {}) as Record<string, unknown>;
    const receiverNameObj = (receiverAcc.name || {}) as Record<string, unknown>;

    return {
      provider: "easyslip",
      verified: amountMatches,
      status: amountMatches ? "verified" : "failed",
      message: amountMatches
        ? `EasySlip ยืนยันสลิปถูกต้อง ยอด ฿${paidAmount.toFixed(2)}`
        : `ยอดโอนไม่ตรงกับบิล (สลิป ฿${paidAmount.toFixed(2)} / บิล ฿${input.expectedAmount.toFixed(2)})`,
      transRef,
      amount: paidAmount,
      senderName: String(senderNameObj.th || senderNameObj.en || "ลูกค้าพร้อมเพย์"),
      senderBank: String(senderBankObj.short || senderBankObj.name || "BANK"),
      receiverName: String(
        receiverNameObj.th || receiverNameObj.en || input.settings.promptpay_name
      ),
      raw: json,
    };
  } catch (err) {
    return {
      provider: "easyslip",
      verified: false,
      status: "pending",
      message: `เชื่อมต่อ EasySlip ไม่สำเร็จ (${err instanceof Error ? err.message : "network error"}) — รอพนักงานตรวจสอบ`,
      transRef: null,
      amount: null,
      senderName: null,
      senderBank: null,
      receiverName: null,
      raw: { error: String(err) },
    };
  }
}

async function verifyWithSandboxMock(input: SlipVerifyInput): Promise<SlipVerifyResult> {
  const hash = crypto
    .createHash("sha256")
    .update(input.fileBuffer)
    .digest("hex")
    .slice(0, 12)
    .toUpperCase();
  const transRef = `DEMO-${hash}`;

  // Detect duplicate slip upload across orders
  if (input.isDuplicateRef(transRef)) {
    return {
      provider: "mock",
      verified: false,
      status: "failed",
      message: `ตรวจพบสลิปซ้ำ! ไฟล์สลิปนี้ (${transRef}) เคยถูกใช้ชำระเงินแล้ว (โหมดทดสอบ Sandbox)`,
      transRef,
      amount: input.expectedAmount,
      senderName: "นาย กิตติพงศ์ ทดสอบ",
      senderBank: "KBANK",
      receiverName: input.settings.promptpay_name,
      raw: { mode: "sandbox_mock", duplicate: true, transRef },
    };
  }

  // Allow simulating a mismatch by naming the file "wrong" or "fail"
  const lowerName = (input.fileName || "").toLowerCase();
  if (lowerName.includes("wrong") || lowerName.includes("fail")) {
    const wrongAmount = Math.max(1, Math.round((input.expectedAmount - 50) * 100) / 100);
    return {
      provider: "mock",
      verified: false,
      status: "failed",
      message: `ยอดโอนในสลิปไม่ตรงกับยอดบิล (สลิป ฿${wrongAmount.toFixed(2)} / ต้องชำระ ฿${input.expectedAmount.toFixed(2)})`,
      transRef,
      amount: wrongAmount,
      senderName: "นาย กิตติพงศ์ ทดสอบ",
      senderBank: "SCB",
      receiverName: input.settings.promptpay_name,
      raw: { mode: "sandbox_mock", simulatedFailure: true, wrongAmount },
    };
  }

  return {
    provider: "mock",
    verified: true,
    status: "verified",
    message: `ตรวจสลิปอัตโนมัติผ่าน (Sandbox Mode) — ยอดตรง ฿${input.expectedAmount.toFixed(2)} เข้าบัญชี ${input.settings.promptpay_name}`,
    transRef,
    amount: input.expectedAmount,
    senderName: "คุณลูกค้า พร้อมเพย์ (Demo)",
    senderBank: "KBANK",
    receiverName: input.settings.promptpay_name,
    raw: {
      mode: "sandbox_mock",
      transRef,
      verifiedAmount: input.expectedAmount,
      receiver: input.settings.promptpay_name,
      note: "เปลี่ยนเป็น SlipOK หรือ EasySlip ได้ที่หน้าตั้งค่าร้านเพื่อตรวจสอบสลิปจริงกับธนาคาร",
    },
  };
}
