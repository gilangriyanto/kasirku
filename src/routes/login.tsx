import { createFileRoute } from "@tanstack/react-router";
import { Login } from "@/features/settings";
export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Login | KasirKu" },
      { name: "description", content: "Kelola login Toko Margo." },
      { property: "og:title", content: "Login | KasirKu" },
      { property: "og:description", content: "Kelola login Toko Margo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Login,
});
