import { createFileRoute } from "@tanstack/react-router";
import { Dashboard } from "@/features/dashboard";
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Dashboard | KasirKu" },
      { name: "description", content: "Ringkasan penjualan dan aktivitas Toko Margo." },
      { property: "og:title", content: "Dashboard | KasirKu" },
      { property: "og:description", content: "Ringkasan penjualan dan aktivitas Toko Margo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});
