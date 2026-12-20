import { createFileRoute } from "@tanstack/react-router";
import { SystemUpdate } from "@/features/system";
export const Route = createFileRoute("/pembaruan")({
  head: () => ({
    meta: [
      { title: "Pembaruan Database | KasirKu" },
      { name: "description", content: "Perbarui struktur database toko dengan aman." },
    ],
  }),
  component: SystemUpdate,
});
