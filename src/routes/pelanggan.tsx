import { createFileRoute } from "@tanstack/react-router";
import { Customers } from "@/features/people";
export const Route = createFileRoute("/pelanggan")({
  head: () => ({
    meta: [
      { title: "Pelanggan | KasirKu" },
      { name: "description", content: "Kelola pelanggan Toko Margo." },
      { property: "og:title", content: "Pelanggan | KasirKu" },
      { property: "og:description", content: "Kelola pelanggan Toko Margo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Customers,
});
