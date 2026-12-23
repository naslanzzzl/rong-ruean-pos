import type { Metadata } from "next";
import CloudRuntimeBridge from "@/components/CloudRuntimeBridge";
import "./globals.css";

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
    <html lang="th">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Prompt:wght@300;400;500;600;700&display=swap"
        />
      </head>
      <body>
        <CloudRuntimeBridge />
        {children}
      </body>
    </html>
  );
}
