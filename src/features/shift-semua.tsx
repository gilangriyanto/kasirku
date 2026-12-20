import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, errorMessage } from "@/lib/api";
import { dateTime, METHOD_LABEL, rupiah } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Page } from "@/lib/types";
import { Button, Field, Heading, Input, Modal, Select, Status, TabsBar } from "./ui";
import { PayStatus, ServerTable } from "./ops/kit";
import { ShiftPage } from "./kasir/shift-panel";

const PER = 15;

type ShiftRow = {
  id: number;
  user_id: number;
  user_name: string;
  status: "active" | "closed";
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  expected_cash: number;
  counted_cash: number | null;
  difference: number | null;
  sales_count: number;
  sales_total: number;
  void_count: number;
};
type ShiftDetail = ShiftRow & {
  by_method: { method: string; count: number; total: number }[];
  cash_in: number;
  cash_out: number;
  sales: {
    id: number;
    invoice_no: string;
    sold_at: string;
    method: string;
    total: number;
    status: string;
    customer_name: string | null;
    cashier_name: string;
  }[];
};

/** Halaman Shift: Pemilik melihat semua shift; kasir hanya shift miliknya (tanpa total tunai yang diharapkan: blind count). */
export function ShiftRoute() {
  const { user } = useSession();
  const [tab, setTab] = useState("Semua Shift");
  if (user?.role !== "owner") return <ShiftPage />;
  return (
    <>
      <Heading
        title="Shift"
        description="Pantau shift semua kasir: hasil hitung fisik, selisih laci, dan transaksi per shift."
      />
      <TabsBar tabs={["Semua Shift", "Shift Saya"]} active={tab} onChange={setTab} />
      {tab === "Semua Shift" ? <AllShifts /> : <ShiftPage />}
    </>
  );
}

function AllShifts() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [userId, setUserId] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const users = useQuery({
    queryKey: ["users-list"],
    queryFn: () => api.get<{ id: number; name: string }[]>("users"),
    retry: false,
  });
  const query = { from, to, user_id: userId, status, page, per_page: PER };
  const list = useQuery({
    queryKey: ["shifts-all", query],
    queryFn: () => api.get<Page<ShiftRow>>("shifts", query),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };
  return (
    <>
      <ServerTable
        headers={[
          "Kasir",
          "Dibuka",
          "Ditutup",
          "Modal Awal",
          "Seharusnya",
          "Hitungan Fisik",
          "Selisih",
          "Transaksi",
          "Status",
        ]}
        total={list.data?.total ?? 0}
        page={page}
        perPage={PER}
        onPage={setPage}
        loading={list.isFetching}
        error={list.isError ? errorMessage(list.error) : ""}
        empty="Belum ada shift pada filter ini."
        onRow={(key) => setOpen(Number(key))}
        tools={
          <>
            <Field label="Dari">
              <Input
                aria-label="Dari tanggal"
                type="date"
                value={from}
                onChange={(e) => reset(() => setFrom(e.target.value))}
              />
            </Field>
            <Field label="Sampai">
              <Input
                aria-label="Sampai tanggal"
                type="date"
                value={to}
                onChange={(e) => reset(() => setTo(e.target.value))}
              />
            </Field>
            <Select
              label="Filter kasir"
              value={userId}
              onChange={(v) => reset(() => setUserId(v))}
              options={[
                { value: "", label: "Semua kasir" },
                ...(users.data ?? []).map((u) => ({ value: String(u.id), label: u.name })),
              ]}
            />
            <Select
              label="Filter status shift"
              value={status}
              onChange={(v) => reset(() => setStatus(v))}
              options={[
                { value: "", label: "Semua status" },
                { value: "active", label: "Berjalan" },
                { value: "closed", label: "Selesai" },
              ]}
            />
          </>
        }
        rows={(list.data?.items ?? []).map((s) => ({
          key: s.id,
          cells: [
            <strong>{s.user_name}</strong>,
            dateTime(s.opened_at),
            s.closed_at ? dateTime(s.closed_at) : "—",
            rupiah(s.opening_cash),
            rupiah(s.expected_cash) + (s.status === "active" ? " (sementara)" : ""),
            s.counted_cash === null ? "—" : rupiah(s.counted_cash),
            s.difference === null ? "—" : <Diff value={s.difference} />,
            `${s.sales_count} · ${rupiah(s.sales_total)}${s.void_count ? ` (+${s.void_count} void)` : ""}`,
            s.status === "active" ? (
              <Status tone="info">Berjalan</Status>
            ) : (
              <Status tone="success">Selesai</Status>
            ),
          ],
        }))}
      />
      {open !== null && <ShiftDialog id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function Diff({ value }: { value: number }) {
  if (value === 0) return <Status tone="success">Pas</Status>;
  return (
    <Status tone={value < 0 ? "danger" : "warning"}>
      {(value > 0 ? "Lebih " : "Kurang ") + rupiah(Math.abs(value))}
    </Status>
  );
}

function ShiftDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const detail = useQuery({
    queryKey: ["shift", id],
    queryFn: () => api.get<ShiftDetail>(`shifts/${id}`),
    retry: false,
  });
  const d = detail.data;
  return (
    <Modal
      title={d ? `Shift ${d.user_name}` : "Shift"}
      description="Hasil hitung fisik, selisih, dan semua transaksi pada shift ini."
      wide
      open
      onClose={onClose}
    >
      {detail.isError && <p className="form-error">{errorMessage(detail.error)}</p>}
      {d && (
        <>
          <p>
            Dibuka {dateTime(d.opened_at)}
            {d.closed_at ? ` · ditutup ${dateTime(d.closed_at)}` : " · masih berjalan"}
          </p>
          <div className="mini-stats">
            <div className="panel mini-stat">
              <span>Modal awal</span>
              <strong>{rupiah(d.opening_cash)}</strong>
            </div>
            <div className="panel mini-stat">
              <span>Seharusnya di laci</span>
              <strong>{rupiah(d.expected_cash)}</strong>
            </div>
            <div className="panel mini-stat">
              <span>Hitungan fisik kasir</span>
              <strong>{d.counted_cash === null ? "—" : rupiah(d.counted_cash)}</strong>
            </div>
            <div className="panel mini-stat">
              <span>Selisih</span>
              <strong>
                {d.difference === null
                  ? "—"
                  : d.difference === 0
                    ? "Pas"
                    : (d.difference > 0 ? "+" : "−") + rupiah(Math.abs(d.difference))}
              </strong>
            </div>
          </div>
          <p className="field-hint">
            Kas masuk {rupiah(d.cash_in)} · kas keluar {rupiah(d.cash_out)} · total per metode:{" "}
            {d.by_method.length
              ? d.by_method
                  .map(
                    (m) => `${METHOD_LABEL[m.method] ?? m.method} ${rupiah(m.total)} (${m.count})`,
                  )
                  .join(", ")
              : "belum ada penjualan"}
          </p>
          <div className="table-scroll">
            <table aria-label="Transaksi shift">
              <thead>
                <tr>
                  <th>Faktur</th>
                  <th>Waktu</th>
                  <th>Pelanggan</th>
                  <th>Metode</th>
                  <th>Total</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {d.sales.length === 0 && (
                  <tr>
                    <td colSpan={6}>Tidak ada transaksi pada shift ini.</td>
                  </tr>
                )}
                {d.sales.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.invoice_no}</strong>
                    </td>
                    <td className="nowrap">{dateTime(s.sold_at)}</td>
                    <td>{s.customer_name ?? "Umum"}</td>
                    <td>{METHOD_LABEL[s.method] ?? s.method}</td>
                    <td className="nowrap">{rupiah(s.total)}</td>
                    <td>
                      {s.status === "void" ? (
                        <PayStatus value="void" />
                      ) : (
                        <Status tone="success">Selesai</Status>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="modal-actions">
        <Button variant="outline" onClick={onClose}>
          Tutup
        </Button>
      </div>
    </Modal>
  );
}
