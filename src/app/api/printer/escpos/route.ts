import net from "node:net";
import { NextResponse } from "next/server";
import { getSettings, getSingleHydratedOrder } from "@/lib/db";
import { buildEscPosReceiptBuffer } from "@/lib/escpos";
import { generatePromptPayPayload } from "@/lib/promptpay";

function sendTcpRaw9100(
  host: string,
  port: number,
  buffer: Uint8Array,
  timeoutMs = 3500
): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let settled = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };

    socket.setTimeout(timeoutMs);
    socket.on("timeout", () =>
      finish(new Error(`หมดเวลาเชื่อมต่อเครื่องพิมพ์เครือข่าย ${host}:${port}`))
    );
    socket.on("error", (err) =>
      finish(new Error(`เชื่อมต่อเครื่องพิมพ์ ${host}:${port} ไม่สำเร็จ (${err.message})`))
    );

    socket.connect(port, host, () => {
      socket.write(Buffer.from(buffer), (err) => {
        if (err) finish(err);
        else {
          socket.end(() => finish());
        }
      });
    });
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const settings = getSettings();

    const orderId = body.orderId ? Number(body.orderId) : null;
    const splitId = body.splitId ? Number(body.splitId) : null;
    const isTestPrint = Boolean(body.testPrint);
    const action = body.action === "send_network" ? "send_network" : "generate";

    const order = orderId ? getSingleHydratedOrder(orderId) : null;
    const split =
      order && splitId ? order.splits.find((s) => s.id === splitId) || null : null;

    let ppPayload: string | null = null;
    if (order && order.payment_status !== "paid") {
      const amt = split ? split.amount : order.remaining_amount || order.total;
      ppPayload = generatePromptPayPayload(
        settings.promptpay_id,
        amt,
        settings.promptpay_type
      );
    }

    // Allow client-rendered raster ESC/POS base64 OR build native TIS-620 ESC/POS buffer on server
    const rawBuffer = body.rawBase64
      ? new Uint8Array(Buffer.from(String(body.rawBase64), "base64"))
      : buildEscPosReceiptBuffer({
          order,
          split,
          settings: {
            ...settings,
            printer_ip: body.printer_ip || settings.printer_ip,
            printer_port: Number(body.printer_port || settings.printer_port || 9100),
            printer_paper_width:
              Number(body.printer_paper_width || settings.printer_paper_width) === 58
                ? 58
                : 80,
          },
          promptpayPayload: ppPayload,
          isTestPrint,
        });

    const base64 = Buffer.from(rawBuffer).toString("base64");

    if (action === "send_network") {
      const targetIp = String(body.printer_ip || settings.printer_ip || "").trim();
      const targetPort = Number(body.printer_port || settings.printer_port || 9100);

      if (!targetIp) {
        return NextResponse.json(
          { error: "กรุณาระบุ IP Address ของเครื่องพิมพ์ความร้อน (เช่น 192.168.1.200)" },
          { status: 400 }
        );
      }

      await sendTcpRaw9100(targetIp, targetPort, rawBuffer);
      return NextResponse.json({
        ok: true,
        sentBytes: rawBuffer.length,
        target: `${targetIp}:${targetPort}`,
        base64,
        message: `ส่งคำสั่งพิมพ์ ESC/POS (${rawBuffer.length} bytes) ไปยัง ${targetIp}:${targetPort} สำเร็จ`,
      });
    }

    return NextResponse.json({
      ok: true,
      byteLength: rawBuffer.length,
      paperWidth: settings.printer_paper_width,
      base64,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "เกิดข้อผิดพลาดในการสร้างหรือส่งคำสั่งพิมพ์ ESC/POS",
      },
      { status: 500 }
    );
  }
}
