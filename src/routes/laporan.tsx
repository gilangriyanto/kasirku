import { createFileRoute } from "@tanstack/react-router";
import { Reports } from "@/features/reports";
export const Route = createFileRoute("/laporan")({
  head: () => ({
    meta: [
      { title: "Laporan | KasirKu" },
      { name: "description", content: "Kelola laporan Toko Margo." },
      { property: "og:title", content: "Laporan | KasirKu" },
      { property: "og:description", content: "Kelola laporan Toko Margo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Reports,
});
