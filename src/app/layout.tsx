import type { Metadata } from "next";
import { Prompt, JetBrains_Mono } from "next/font/google";
import CloudRuntimeBridge from "@/components/CloudRuntimeBridge";
import "./globals.css";

const promptFont = Prompt({
  subsets: ["thai", "latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-prompt",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "โรงเรือน POS | ระบบร้านอาหาร คาเฟ่ สมาชิกสะสมแต้ม แยกบิล & พร้อมเพย์",
  description:
    "ระบบจัดการร้านอาหารและคาเฟ่ โรงเรือน ครบวงจร POS หน้าเคาน์เตอร์ สมาชิกสะสมแต้ม แยกบิลตามคน (Split Bill) พิมพ์ใบเสร็จความร้อน ESC/POS และรับเงิน PromptPay QR ตรวจสลิปอัตโนมัติ",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th" className={`${promptFont.variable} ${jetbrainsMono.variable}`}>
      <body>
        <CloudRuntimeBridge />
        {children}
      </body>
    </html>
  );
}
