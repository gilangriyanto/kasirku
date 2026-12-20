import { createFileRoute } from "@tanstack/react-router";
import { POS } from "@/features/pos";
export const Route = createFileRoute("/kasir")({
  head: () => ({
    meta: [
      { title: "Kasir | KasirKu" },
      { name: "description", content: "Kasir toko." },
      { property: "og:title", content: "Kasir | KasirKu" },
      { property: "og:description", content: "Kasir toko." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: POS,
});
