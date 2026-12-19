import { createFileRoute } from "@tanstack/react-router";
import { Users } from "@/features/settings";
export const Route = createFileRoute("/pengguna")({
  head: () => ({
    meta: [
      { title: "Pengguna | KasirKu" },
      { name: "description", content: "Kelola pengguna Toko Margo." },
      { property: "og:title", content: "Pengguna | KasirKu" },
      { property: "og:description", content: "Kelola pengguna Toko Margo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Users,
});
