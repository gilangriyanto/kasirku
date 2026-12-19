import { createFileRoute } from "@tanstack/react-router";
import { Purchases } from "@/features/purchases";
export const Route = createFileRoute("/pembelian")({
  head: () => ({
    meta: [
      { title: "Pembelian | KasirKu" },
      { name: "description", content: "Kelola pembelian Toko Margo." },
      { property: "og:title", content: "Pembelian | KasirKu" },
      { property: "og:description", content: "Kelola pembelian Toko Margo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Purchases,
});
