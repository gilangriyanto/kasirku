import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, errorMessage } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { Button, Field, Heading, Input, Modal, Select } from "./ui";
import { ServerTable } from "./ops/kit";

type AuditRow = {
  id: number;
  user_id: number | null;
  user_name: string;
  action: string;
  entity: string | null;
  entity_id: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  created_at: string;
};
type AuditPage = { total: number; page: number; per_page: number; rows: AuditRow[] };
type UserLite = { id: number; name: string };

const PER_PAGE = 25;

function Json({ title, value }: { title: string; value: unknown }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <strong>{title}</strong>
      {value === null || value === undefined ? (
        <p className="field-hint">Tidak ada data.</p>
      ) : (
        <pre
          style={{
            background: "var(--muted)",
            padding: 8,
            borderRadius: 6,
            overflow: "auto",
            maxHeight: 240,
            fontSize: 12,
          }}
        >
          {JSON.stringify(value, null, 2)}
        </pre>
      )}
    </div>
  );
}

export function AuditLog() {
  const [f, setF] = useState({ user_id: "", action: "", entity: "", from: "", to: "" });
  const [applied, setApplied] = useState(f);
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<AuditRow | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));

  const users = useQuery({
    queryKey: ["audit-users"],
    queryFn: () => api.get<UserLite[]>("users"),
    retry: false,
  });
  const actions = useQuery({
    queryKey: ["audit-actions"],
    queryFn: () => api.get<string[]>("audit/actions"),
    retry: false,
  });
  const list = useQuery({
    queryKey: ["audit", applied, page],
    queryFn: () => {
      const q = new URLSearchParams({ page: String(page), per_page: String(PER_PAGE) });
      for (const [k, v] of Object.entries(applied)) if (v.trim()) q.set(k, v.trim());
      return api.get<AuditPage>(`audit?${q}`);
    },
    retry: false,
  });

  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setApplied(f);
  };
  const reset = () => {
    const empty = { user_id: "", action: "", entity: "", from: "", to: "" };
    setF(empty);
    setApplied(empty);
    setPage(1);
  };
  const rows = list.data?.rows ?? [];

  return (
    <>
      <Heading
        title="Audit Log"
        description="Catatan perubahan penting: siapa, kapan, apa, serta nilai sebelum dan sesudah. Tidak bisa diubah atau dihapus."
      />
      <form className="panel filter-bar" onSubmit={apply}>
        <div className="form-grid">
          <Field label="Pengguna">
            <Select
              label="Filter pengguna"
              value={f.user_id}
              onChange={(v) => set("user_id", v)}
              options={[
                { value: "", label: "Semua pengguna" },
                ...(users.data ?? []).map((u) => ({ value: String(u.id), label: u.name })),
              ]}
            />
          </Field>
          <Field label="Jenis aksi">
            <Select
              label="Filter jenis aksi"
              value={f.action}
              onChange={(v) => set("action", v)}
              options={[
                { value: "", label: "Semua aksi" },
                ...(actions.data ?? []).map((a) => ({ value: a, label: a })),
              ]}
            />
          </Field>
          <Field label="Entitas (mis. sale, product, user)">
            <Input
              aria-label="Filter entitas"
              value={f.entity}
              onChange={(e) => set("entity", e.target.value)}
            />
          </Field>
          <Field label="Dari tanggal">
            <Input
              aria-label="Dari tanggal"
              type="date"
              value={f.from}
              onChange={(e) => set("from", e.target.value)}
            />
          </Field>
          <Field label="Sampai tanggal">
            <Input
              aria-label="Sampai tanggal"
              type="date"
              value={f.to}
              onChange={(e) => set("to", e.target.value)}
            />
          </Field>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Button type="submit">Terapkan Filter</Button>
          <Button type="button" variant="outline" onClick={reset}>
            Reset
          </Button>
        </div>
      </form>
      <ServerTable
        headers={["Waktu (WIB)", "Pengguna", "Aksi", "Entitas", "Detail"]}
        total={list.data?.total ?? 0}
        page={page}
        perPage={PER_PAGE}
        onPage={setPage}
        loading={list.isFetching}
        error={list.isError ? errorMessage(list.error) : ""}
        empty="Tidak ada catatan audit untuk filter ini."
        rows={rows.map((r) => ({
          key: r.id,
          cells: [
            <span className="nowrap">{dateTime(r.created_at)}</span>,
            r.user_name,
            <code>{r.action}</code>,
            r.entity ? `${r.entity}${r.entity_id ? ` #${r.entity_id}` : ""}` : "—",
            <Button
              type="button"
              variant="outline"
              aria-label={`Lihat detail audit ${r.id}`}
              onClick={() => setDetail(r)}
            >
              Lihat
            </Button>,
          ],
        }))}
      />
      <Modal
        title="Detail audit"
        description={
          detail
            ? `${detail.action} oleh ${detail.user_name} · ${dateTime(detail.created_at)}${detail.ip ? ` · IP ${detail.ip}` : ""}`
            : ""
        }
        open={!!detail}
        onClose={() => setDetail(null)}
        wide
      >
        {detail && (
          <>
            <Json title="Sebelum" value={detail.before} />
            <Json title="Sesudah" value={detail.after} />
          </>
        )}
      </Modal>
    </>
  );
}
