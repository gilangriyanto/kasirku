import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowRight,
  CalendarDays,
  Package,
  Plus,
  ReceiptText,
  ShoppingBag,
  Users,
  Wallet,
  TriangleAlert,
} from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { dateTime, qtyText, rupiah } from "@/lib/format";
import type { SalesPage } from "@/lib/types";
import { Button, Heading, Select, Status } from "./ui";
import { PayStatus } from "./ops/kit";

type Dash = {
  date: string;
  today: {
    sales: number;
    returns: number;
    net_sales: number;
    transactions: number;
    gross_profit: number;
    gross_profit_known: boolean;
    unknown_cost_revenue: number;
    void_count: number;
  };
  low_stock: {
    count: number;
    items: { product_id: number; code: string; name: string; stock: string; min_stock: string }[];
  };
  receivable: { total: number; overdue_total: number; overdue_invoices: number };
  payable: { total: number; overdue_total: number };
  unknown_cost_products: number;
  chart: {
    days: number;
    from: string;
    to: string;
    points: { date: string; transactions: number; sales: number; returns: number; net: number }[];
  };
  top_products: {
    period: { from: string; to: string; days: number; label: string };
    items: { rank: number; code: string; name: string; qty: string; revenue: number }[];
  };
};

const fmtDay = (d: string) =>
  new Date(d + "T00:00:00").toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
const short = (d: string) =>
  new Date(d + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" });

export function Dashboard() {
  const [days, setDays] = useState("7");
  const dash = useQuery({
    queryKey: ["dashboard", days],
    queryFn: () => api.get<Dash>("dashboard", { days }),
    retry: false,
    refetchInterval: 60_000,
  });
  const recent = useQuery({
    queryKey: ["dashboard-recent"],
    queryFn: () => api.get<SalesPage>("sales", { per_page: 5 }),
    retry: false,
    refetchInterval: 60_000,
  });
  const d = dash.data;

  return (
    <>
      <Heading
        title="Dashboard"
        description="Pantau performa toko Anda, semuanya dalam satu tempat."
        action={
          <div className="heading-actions">
            <div className="date-pill">
              <CalendarDays size={16} />
              {d ? fmtDay(d.date) : "…"}
            </div>
            <Link to="/kasir" className="button-link">
              <Plus size={17} />
              Transaksi Baru
            </Link>
          </div>
        }
      />
      {dash.isError && (
        <div className="form-error" role="alert">
          {errorMessage(dash.error)}{" "}
          <Button variant="outline" onClick={() => void dash.refetch()}>
            Coba lagi
          </Button>
        </div>
      )}
      {!d && !dash.isError && <p>Memuat data dari server…</p>}
      {d && (
        <>
          {(!d.today.gross_profit_known || d.unknown_cost_products > 0) && (
            <div
              className="form-error"
              role="status"
              style={{ background: "var(--warning-soft, #fff7e6)", color: "inherit" }}
            >
              <TriangleAlert size={15} /> HPP belum diketahui untuk {d.unknown_cost_products} produk
              bertransaksi/berstok. Laba kotor hari ini hanya dari barang yang HPP-nya diketahui;
              isi harga beli di halaman Produk.
            </div>
          )}
          <div className="stats-grid">
            <Link to="/laporan" className="stat-card">
              <div className="stat-label">
                Penjualan Bersih Hari Ini
                <span className="stat-icon blue">
                  <ShoppingBag size={18} />
                </span>
              </div>
              <strong>{rupiah(d.today.net_sales)}</strong>
              <div className="stat-note">
                <span>
                  Penjualan {rupiah(d.today.sales)}
                  {d.today.returns ? ` − retur ${rupiah(d.today.returns)}` : ""}
                </span>
              </div>
            </Link>
            <Link to="/riwayat" className="stat-card">
              <div className="stat-label">
                Transaksi Hari Ini
                <span className="stat-icon violet">
                  <ReceiptText size={18} />
                </span>
              </div>
              <strong>{d.today.transactions}</strong>
              <div className="stat-note">
                <span>
                  {d.today.void_count > 0
                    ? `${d.today.void_count} transaksi dibatalkan (void), tidak dihitung`
                    : "Transaksi selesai"}
                </span>
              </div>
            </Link>
            <Link to="/laporan" className="stat-card">
              <div className="stat-label">
                Laba Kotor Hari Ini
                <span className="stat-icon green">
                  <Wallet size={18} />
                </span>
              </div>
              <strong>{rupiah(d.today.gross_profit)}</strong>
              <div className="stat-note">
                <span>
                  {d.today.gross_profit_known
                    ? "Penjualan dikurangi harga pokok"
                    : `Belum lengkap: HPP belum diketahui untuk penjualan ${rupiah(d.today.unknown_cost_revenue)}`}
                </span>
              </div>
            </Link>
            <Link to="/stok" className="stat-card">
              <div className="stat-label">
                Stok Menipis
                <span className="stat-icon orange">
                  <Package size={18} />
                </span>
              </div>
              <strong>{d.low_stock.count}</strong>
              <div className="stat-note">
                <span>Produk di bawah atau sama dengan stok minimum</span>
              </div>
            </Link>
            <Link to="/pelanggan" className="stat-card">
              <div className="stat-label">
                Piutang Pelanggan
                <span className="stat-icon rose">
                  <Users size={18} />
                </span>
              </div>
              <strong>{rupiah(d.receivable.total)}</strong>
              <div className="stat-note">
                <span>
                  {d.receivable.overdue_invoices > 0
                    ? `${d.receivable.overdue_invoices} faktur lewat tempo (${rupiah(d.receivable.overdue_total)})`
                    : "Tidak ada faktur lewat tempo"}
                </span>
              </div>
            </Link>
            <Link to="/supplier" className="stat-card">
              <div className="stat-label">
                Hutang ke Supplier
                <span className="stat-icon orange">
                  <Wallet size={18} />
                </span>
              </div>
              <strong>{rupiah(d.payable.total)}</strong>
              <div className="stat-note">
                <span>
                  {d.payable.overdue_total > 0
                    ? `Lewat tempo ${rupiah(d.payable.overdue_total)}`
                    : "Tidak ada hutang lewat tempo"}
                </span>
              </div>
            </Link>
          </div>

          <div className="dashboard-middle">
            <section className="panel sales-chart">
              <div className="panel-heading">
                <div>
                  <h3>Ringkasan Penjualan</h3>
                  <p>
                    {short(d.chart.from)} – {short(d.chart.to)} (penjualan bersih per hari)
                  </p>
                </div>
                <Select
                  label="Periode grafik"
                  value={days}
                  onChange={setDays}
                  options={[
                    { value: "7", label: "7 hari terakhir" },
                    { value: "14", label: "14 hari terakhir" },
                    { value: "30", label: "30 hari terakhir" },
                  ]}
                />
              </div>
              <div className="chart-summary">
                <strong>{rupiah(d.chart.points.reduce((n, p) => n + p.net, 0))}</strong>
                <span className="trend">{d.chart.days} hari terakhir</span>
              </div>
              <div className="chart-area" role="img" aria-label="Grafik penjualan bersih per hari">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={d.chart.points.map((p) => ({ ...p, name: short(p.date) }))}
                    margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="salesGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.17} />
                        <stop offset="95%" stopColor="var(--primary)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="var(--border)" />
                    <XAxis
                      dataKey="name"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                      dy={12}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                      tickFormatter={(v) => Math.round(v / 1000) + " rb"}
                    />
                    <Tooltip
                      formatter={(v) => rupiah(Number(v))}
                      labelFormatter={(_, p) =>
                        p[0]?.payload?.date ? fmtDay(p[0].payload.date) : ""
                      }
                      contentStyle={{
                        borderRadius: 10,
                        border: "1px solid var(--border)",
                        fontSize: 12,
                      }}
                    />
                    <Area
                      isAnimationActive={false}
                      type="monotone"
                      dataKey="net"
                      name="Penjualan bersih"
                      stroke="var(--primary)"
                      strokeWidth={3}
                      fill="url(#salesGradient)"
                      activeDot={{ r: 5 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="chart-bottom">
                <span>Rata-rata penjualan bersih harian</span>
                <strong>
                  {rupiah(Math.round(d.chart.points.reduce((n, p) => n + p.net, 0) / d.chart.days))}
                </strong>
              </div>
            </section>

            <section className="panel best-products">
              <div className="panel-heading">
                <div>
                  <h3>Produk Terlaris</h3>
                  <p>{d.top_products.period.label}</p>
                </div>
                <span className="soft-tag">TOP 5</span>
              </div>
              <div className="best-list">
                {d.top_products.items.length === 0 && (
                  <p className="field-hint">Belum ada penjualan pada periode ini.</p>
                )}
                {d.top_products.items.map((p) => (
                  <div key={p.code} className="best-row">
                    <span className="rank">{String(p.rank).padStart(2, "0")}</span>
                    <div className="best-product-name">
                      <strong>{p.name}</strong>
                      <small>{p.code}</small>
                    </div>
                    <div className="best-count">
                      <strong>{qtyText(p.qty)}</strong>
                      <small>terjual bersih</small>
                    </div>
                  </div>
                ))}
              </div>
              <Link to="/laporan" className="panel-bottom-link">
                Lihat laporan produk
                <ArrowRight size={15} />
              </Link>
            </section>
          </div>

          <div className="dashboard-lower">
            <section className="panel recent-sales">
              <div className="panel-heading">
                <div>
                  <h3>Transaksi Terakhir</h3>
                  <p>Aktivitas penjualan terbaru di toko Anda</p>
                </div>
                <Link to="/riwayat" className="text-link">
                  Lihat semua
                  <ArrowRight size={14} />
                </Link>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Faktur</th>
                      <th>Waktu</th>
                      <th>Pelanggan</th>
                      <th>Total</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.isError && (
                      <tr>
                        <td colSpan={5}>{errorMessage(recent.error)}</td>
                      </tr>
                    )}
                    {recent.data?.items.length === 0 && (
                      <tr>
                        <td colSpan={5}>Belum ada transaksi.</td>
                      </tr>
                    )}
                    {recent.data?.items.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <strong>{s.invoice_no}</strong>
                        </td>
                        <td className="nowrap">{dateTime(s.sold_at)}</td>
                        <td>{s.customer_name ?? "Umum"}</td>
                        <td className="nowrap">{rupiah(s.total)}</td>
                        <td>
                          <PayStatus value={s.pay_status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="panel low-stock">
              <div className="panel-heading">
                <div>
                  <h3>Stok Menipis</h3>
                  <p>Perlu segera dibeli</p>
                </div>
                <Link to="/stok" className="text-link">
                  Lihat stok
                  <ArrowRight size={14} />
                </Link>
              </div>
              <div style={{ padding: "0 18px 16px" }}>
                {d.low_stock.items.length === 0 && <p className="field-hint">Semua stok aman.</p>}
                {d.low_stock.items.map((p) => (
                  <div key={p.product_id} className="best-row">
                    <div className="best-product-name">
                      <strong>{p.name}</strong>
                      <small>{p.code}</small>
                    </div>
                    <Status tone={Number(p.stock) <= 0 ? "danger" : "warning"}>
                      {qtyText(p.stock)} / min {qtyText(p.min_stock)}
                    </Status>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </>
  );
}
