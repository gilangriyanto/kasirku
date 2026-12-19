import { createFileRoute } from "@tanstack/react-router";
import { Shifts } from "@/features/finance";
export const Route = createFileRoute("/shift")({
  head: () => ({
    meta: [
      { title: "Shift | KasirKu" },
      { name: "description", content: "Kelola shift Toko Margo." },
      { property: "og:title", content: "Shift | KasirKu" },
      { property: "og:description", content: "Kelola shift Toko Margo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Shifts,
});
