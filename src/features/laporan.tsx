import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { dateTime, METHOD_LABEL, qtyText, rupiah } from "@/lib/format";
import type { SalesPage } from "@/lib/types";
import { Check, Field, Heading, Input, Select, Status, TabsBar } from "./ui";
import { DownloadButton, PayStatus, today } from "./ops/kit";

type Col = { key: string; label: string; type?: "money" | "int" | "qty" | "decimal" | "text" };
type Report = {
  title: string;
  period?: { from: string; to: string };
  columns: Col[];
  rows: Record<string, string | number | null>[];
  totals: Record<string, string | number | null> | null;
  unknown_cost?: {
    product_count: number;
    revenue: number;
    note: string;
    products: { code: string; name: string; qty: string; revenue: number }[];
  };
  cost_unknown_count?: number;
};
type User = { id: number; name: string };

const TABS = [
  { label: "Penjualan", name: "sales" },
  { label: "Laba Kotor", name: "profit" },
  { label: "Produk Terlaris", name: "products" },
  { label: "Per Kasir", name: "cashiers" },
  { label: "Stok & Nilai", name: "stock" },
  { label: "Hutang-Piutang", name: "debts" },
  { label: "Arus Kas", name: "cashflow" },
];
// laporan yang memakai rentang tanggal / filter kasir / metode / kelompok periode
const USES = {
  range: ["sales", "profit", "products", "cashiers", "cashflow"],
  cashier: ["sales", "profit", "products"],
  method: ["sales", "profit", "products"],
  group: ["sales", "profit"],
};

const month = () => today().slice(0, 8) + "01";

function fmt(v: string | number | null | undefined, type: Col["type"]): ReactNode {
  if (v === null || v === undefined || v === "") return "—";
  switch (type) {
    case "money":
      return rupiah(Number(v));
    case "int":
      return Number(v).toLocaleString("id-ID");
    case "qty":
      return qtyText(v);
    case "decimal":
      return Number(v).toLocaleString("id-ID", { maximumFractionDigits: 2 });
    default:
      return String(v);
  }
}

export function Reports() {
  const [tab, setTab] = useState(TABS[0]!.label);
  const name = TABS.find((t) => t.label === tab)!.name;
  const [from, setFrom] = useState(month());
  const [to, setTo] = useState(today());
  const [cashier, setCashier] = useState("");
  const [method, setMethod] = useState("");
  const [group, setGroup] = useState("day");
  const [withVoid, setWithVoid] = useState(false);

  const q: Record<string, string> = {};
  if (USES.range.includes(name)) Object.assign(q, { from, to });
  if (USES.cashier.includes(name) && cashier) q["cashier_id"] = cashier;
  if (USES.method.includes(name) && method) q["method"] = method;
  if (USES.group.includes(name)) q["group"] = group;
  if (name === "sales" && withVoid) q["include_void"] = "1";

  const users = useQuery({
    queryKey: ["users-list"],
    queryFn: () => api.get<User[]>("users"),
    retry: false,
  });
  const rep = useQuery({
    queryKey: ["report", name, q],
    queryFn: () => api.get<Report>("reports/" + name, q),
    retry: false,
  });
  const voids = useQuery({
    queryKey: ["report-void", from, to, cashier, method],
    queryFn: () =>
      api.get<SalesPage>("sales", {
        status: "void",
        from,
        to,
        cashier_id: cashier,
        method,
        per_page: 50,
      }),
    enabled: name === "sales",
    retry: false,
  });
  const r = rep.data;

  return (
    <>
      <Heading
        title="Laporan"
        description="Penjualan, laba, produk, kasir, stok, hutang-piutang, dan arus kas. Semua angka dihitung server."
        action={
          <DownloadButton path={"reports/" + name} query={{ ...q, format: "csv" }}>
            Export CSV
          </DownloadButton>
        }
      />
      <TabsBar tabs={TABS.map((t) => t.label)} active={tab} onChange={setTab} />
      <div
        className="panel filter-panel"
        style={Object.values(USES).some((l) => l.includes(name)) ? undefined : { display: "none" }}
      >
        {USES.range.includes(name) && (
          <>
            <Field label="Dari">
              <Input
                aria-label="Dari tanggal"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </Field>
            <Field label="Sampai">
              <Input
                aria-label="Sampai tanggal"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </Field>
          </>
        )}
        {USES.cashier.includes(name) && (
          <Field label="Kasir">
            <Select
              label="Filter kasir"
              value={cashier}
              onChange={setCashier}
              options={[
                { value: "", label: "Semua kasir" },
                ...(users.data ?? []).map((u) => ({ value: String(u.id), label: u.name })),
              ]}
            />
          </Field>
        )}
        {USES.method.includes(name) && (
          <Field label="Metode">
            <Select
              label="Metode bayar"
              value={method}
              onChange={setMethod}
              options={[
                { value: "", label: "Semua metode" },
                ...Object.entries(METHOD_LABEL).map(([value, label]) => ({ value, label })),
              ]}
            />
          </Field>
        )}
        {USES.group.includes(name) && (
          <Field label="Kelompok">
            <Select
              label="Kelompok periode"
              value={group}
              onChange={setGroup}
              options={[
                { value: "day", label: "Harian" },
                { value: "month", label: "Bulanan" },
              ]}
            />
          </Field>
        )}
        {name === "sales" && (
          <Check
            label="Tampilkan kolom void (tidak dihitung)"
            checked={withVoid}
            onChange={setWithVoid}
          />
        )}
      </div>

      {rep.isError && (
        <div className="form-error" role="alert">
          {errorMessage(rep.error)}
        </div>
      )}
      {rep.isFetching && !r && <p>Memuat laporan…</p>}
      {r && name === "profit" && r.unknown_cost && r.unknown_cost.product_count > 0 && (
        <div
          className="form-error"
          role="status"
          style={{ background: "var(--warning-soft, #fff7e6)", color: "inherit" }}
        >
          <TriangleAlert size={15} /> HPP belum diketahui untuk {r.unknown_cost.product_count}{" "}
          produk (penjualan {rupiah(r.unknown_cost.revenue)}). {r.unknown_cost.note}
        </div>
      )}
      {r && name === "stock" && (r.cost_unknown_count ?? 0) > 0 && (
        <div
          className="form-error"
          role="status"
          style={{ background: "var(--warning-soft, #fff7e6)", color: "inherit" }}
        >
          <TriangleAlert size={15} /> HPP belum diketahui untuk {r.cost_unknown_count} produk
          berstok; nilai stoknya dihitung Rp 0 untuk produk itu.
        </div>
      )}
      {r && (
        <div className="panel table-panel">
          <div className="table-scroll">
            <table aria-label={r.title}>
              <thead>
                <tr>
                  {r.columns.map((c) => (
                    <th key={c.key}>{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.rows.length === 0 && (
                  <tr>
                    <td colSpan={r.columns.length}>Tidak ada data pada filter ini.</td>
                  </tr>
                )}
                {r.rows.map((row, i) => (
                  <tr key={i}>
                    {r.columns.map((c) => (
                      <td
                        key={c.key}
                        className={c.type && c.type !== "text" ? "nowrap" : undefined}
                      >
                        {c.key === "cost_unknown" && row[c.key] ? (
                          <Status tone="warning">{String(row[c.key])}</Status>
                        ) : (
                          fmt(row[c.key], c.type)
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {r.totals && (
                <tfoot>
                  <tr>
                    {r.columns.map((c, i) => (
                      <td
                        key={c.key}
                        className={c.type && c.type !== "text" ? "nowrap" : undefined}
                      >
                        <strong>
                          {i === 0 && r.totals![c.key] == null
                            ? "Total"
                            : fmt(r.totals![c.key], c.type)}
                        </strong>
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {r && name === "profit" && r.unknown_cost && r.unknown_cost.products.length > 0 && (
        <div className="panel table-panel" style={{ marginTop: 16 }}>
          <div className="table-tools">
            <h3>Produk dengan HPP belum diketahui</h3>
          </div>
          <div className="table-scroll">
            <table aria-label="Produk HPP belum diketahui">
              <thead>
                <tr>
                  <th>Kode</th>
                  <th>Produk</th>
                  <th>Terjual bersih</th>
                  <th>Penjualan</th>
                </tr>
              </thead>
              <tbody>
                {r.unknown_cost.products.map((p) => (
                  <tr key={p.code}>
                    <td>{p.code}</td>
                    <td>{p.name}</td>
                    <td>{qtyText(p.qty)}</td>
                    <td>{rupiah(p.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {name === "sales" && (
        <div className="panel table-panel" style={{ marginTop: 16 }}>
          <div className="table-tools">
            <div>
              <h3>Transaksi void (terpisah, tidak masuk angka penjualan)</h3>
              <p className="field-hint">
                {voids.data
                  ? `${voids.data.total} transaksi dibatalkan pada periode ini`
                  : "Memuat…"}
              </p>
            </div>
          </div>
          <div className="table-scroll">
            <table aria-label="Transaksi void">
              <thead>
                <tr>
                  <th>Faktur</th>
                  <th>Waktu</th>
                  <th>Kasir</th>
                  <th>Total</th>
                  <th>Alasan</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {voids.isError && (
                  <tr>
                    <td colSpan={6}>{errorMessage(voids.error)}</td>
                  </tr>
                )}
                {voids.data?.items.length === 0 && (
                  <tr>
                    <td colSpan={6}>Tidak ada transaksi void.</td>
                  </tr>
                )}
                {voids.data?.items.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.invoice_no}</strong>
                    </td>
                    <td className="nowrap">{dateTime(s.sold_at)}</td>
                    <td>{s.cashier_name}</td>
                    <td className="nowrap">{rupiah(s.total)}</td>
                    <td>{s.void_reason ?? "—"}</td>
                    <td>
                      <PayStatus value="void" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
