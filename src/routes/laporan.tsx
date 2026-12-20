import { createFileRoute } from "@tanstack/react-router";
import { Reports } from "@/features/laporan";
export const Route = createFileRoute("/laporan")({
  head: () => ({
    meta: [
      { title: "Laporan | KasirKu" },
      { name: "description", content: "Kelola laporan." },
      { property: "og:title", content: "Laporan | KasirKu" },
      { property: "og:description", content: "Kelola laporan." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Reports,
});
