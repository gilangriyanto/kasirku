import { createFileRoute } from "@tanstack/react-router";
import { POS } from "@/features/pos";
export const Route = createFileRoute("/kasir")({
  head: () => ({
    meta: [
      { title: "Kasir | KasirKu" },
      { name: "description", content: "Kelola kasir Toko Margo." },
      { property: "og:title", content: "Kasir | KasirKu" },
      { property: "og:description", content: "Kelola kasir Toko Margo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: POS,
});
