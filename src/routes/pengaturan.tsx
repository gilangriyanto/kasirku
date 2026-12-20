import { createFileRoute } from "@tanstack/react-router";
import { Settings } from "@/features/pengaturan";
export const Route = createFileRoute("/pengaturan")({
  head: () => ({
    meta: [
      { title: "Pengaturan | KasirKu" },
      { name: "description", content: "Kelola pengaturan." },
      { property: "og:title", content: "Pengaturan | KasirKu" },
      { property: "og:description", content: "Kelola pengaturan." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Settings,
});
