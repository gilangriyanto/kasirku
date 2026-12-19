import { createFileRoute } from "@tanstack/react-router";
import { CashPage } from "@/features/finance";
export const Route = createFileRoute("/kas")({
  head: () => ({
    meta: [
      { title: "Kas | KasirKu" },
      { name: "description", content: "Kelola kas Toko Margo." },
      { property: "og:title", content: "Kas | KasirKu" },
      { property: "og:description", content: "Kelola kas Toko Margo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CashPage,
});
