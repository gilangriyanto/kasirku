import { createFileRoute } from "@tanstack/react-router";
import { AuditLog } from "@/features/audit";
export const Route = createFileRoute("/audit")({
  head: () => ({
    meta: [
      { title: "Audit Log | KasirKu" },
      { name: "description", content: "Catatan audit." },
      { property: "og:title", content: "Audit Log | KasirKu" },
      { property: "og:description", content: "Catatan audit." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuditLog,
});
