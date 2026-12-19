import { createFileRoute } from "@tanstack/react-router";
import { History } from "@/features/pos";
export const Route = createFileRoute("/riwayat")({
  head: () => ({
    meta: [
      { title: "Riwayat | KasirKu" },
      { name: "description", content: "Kelola riwayat Toko Margo." },
      { property: "og:title", content: "Riwayat | KasirKu" },
      { property: "og:description", content: "Kelola riwayat Toko Margo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: History,
});
