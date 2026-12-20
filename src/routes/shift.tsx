import { createFileRoute } from "@tanstack/react-router";
import { ShiftPage } from "@/features/kasir/shift-panel";
export const Route = createFileRoute("/shift")({
  head: () => ({
    meta: [
      { title: "Shift | KasirKu" },
      { name: "description", content: "Kelola shift." },
      { property: "og:title", content: "Shift | KasirKu" },
      { property: "og:description", content: "Kelola shift." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ShiftPage,
});
