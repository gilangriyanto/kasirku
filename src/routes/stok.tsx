import { createFileRoute } from "@tanstack/react-router";
import { Stock } from "@/features/stock";
export const Route = createFileRoute("/stok")({
  head: () => ({
    meta: [
      { title: "Stok | KasirKu" },
      { name: "description", content: "Kelola stok Toko Margo." },
      { property: "og:title", content: "Stok | KasirKu" },
      { property: "og:description", content: "Kelola stok Toko Margo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Stock,
});
