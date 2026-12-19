import { createFileRoute } from "@tanstack/react-router";
import { Suppliers } from "@/features/people";
export const Route = createFileRoute("/supplier")({
  head: () => ({
    meta: [
      { title: "Supplier | KasirKu" },
      { name: "description", content: "Kelola supplier Toko Margo." },
      { property: "og:title", content: "Supplier | KasirKu" },
      { property: "og:description", content: "Kelola supplier Toko Margo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Suppliers,
});
