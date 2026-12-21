import CustomerTableOrderView from "@/components/CustomerTableOrderView";

export function generateStaticParams() {
  return [
    "T01",
    "T02",
    "T03",
    "T04",
    "T05",
    "T06",
    "T07",
    "T08",
    "T09",
    "T10",
    "B01",
    "B02",
    "VIP1",
  ].map((tableCode) => ({ tableCode }));
}

export default async function CustomerTableOrderPage({
  params,
}: {
  params: Promise<{ tableCode: string }>;
}) {
  const { tableCode } = await params;
  return <CustomerTableOrderView tableCodeProp={tableCode} />;
}
