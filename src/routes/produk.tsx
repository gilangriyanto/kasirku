import { createFileRoute } from "@tanstack/react-router";
import { Products } from "@/features/products";
export const Route = createFileRoute("/produk")({
  head: () => ({
    meta: [
      { title: "Produk | KasirKu" },
      { name: "description", content: "Kelola produk Toko Margo." },
      { property: "og:title", content: "Produk | KasirKu" },
      { property: "og:description", content: "Kelola produk Toko Margo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Products,
});
