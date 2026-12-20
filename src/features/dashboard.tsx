import { Link } from "@tanstack/react-router";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  ArrowUpRight,
  ArrowRight,
  ShoppingBag,
  ReceiptText,
  Wallet,
  Package,
  Users,
  CalendarDays,
  ChevronDown,
  Plus,
  TriangleAlert,
  Clock3,
  CircleCheck,
} from "lucide-react";
import { useState } from "react";
import { useDemo } from "./store";
import { rupiah, day, today, saleCost, saleRevenue } from "@/lib/demo";
import { Heading, Button, Status, Select } from "./ui";
import { SaleDetail } from "./pos-demo";
export function Dashboard() {
  const { data } = useDemo();
  const [period, setPeriod] = useState("7");
  const [detail, setDetail] = useState("");
  const todays = data.sales.filter((s) => s.date.slice(0, 10) === today());
  const sales = todays.reduce((n, s) => n + s.total - s.returned, 0);
  const low = data.products.filter((p) => p.stock <= p.low);
  const debt = data.customers.reduce((n, c) => n + c.debt, 0);
  const graph = Array.from({ length: Number(period) }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() - (Number(period) - 1 - i));
    const key = date.toISOString().slice(0, 10);
    return {
      name: date.toLocaleDateString("id-ID", { weekday: "short" }),
      date: day(key),
      total: data.sales
        .filter((s) => s.date.slice(0, 10) === key)
        .reduce((n, s) => n + s.total - s.returned, 0),
    };
  });
  const total = graph.reduce((n, g) => n + g.total, 0);
  const best = data.products
    .map((p) => ({
      ...p,
      sold: data.sales.reduce(
        (n, s) =>
          n +
          s.items.filter((i) => i.productId === p.id).reduce((a, i) => a + i.qty - i.returned, 0),
        0,
      ),
    }))
    .sort((a, b) => b.sold - a.sold)
    .slice(0, 5);
  const stats = [
    {
      label: "Penjualan Hari Ini",
      value: rupiah(sales),
      icon: ShoppingBag,
      note: "Dari seluruh metode pembayaran",
      tone: "blue",
    },
    {
      label: "Transaksi Hari Ini",
      value: String(todays.length),
      icon: ReceiptText,
      note: "Transaksi berhasil diselesaikan",
      tone: "violet",
    },
    {
      label: "Laba Kotor Hari Ini",
      value: rupiah(todays.reduce((n, s) => n + saleRevenue(s) - saleCost(s), 0)),
      icon: Wallet,
      note: "Penjualan dikurangi harga pokok",
      tone: "green",
    },
    {
      label: "Stok Menipis",
      value: String(low.length),
      icon: Package,
      note: low.filter((p) => p.stock === 0).length + " produk sudah habis",
      tone: "orange",
    },
    {
      label: "Piutang Pelanggan",
      value: rupiah(debt),
      icon: Users,
      note: data.customers.filter((c) => c.debt > 0).length + " pelanggan memiliki bon",
      tone: "rose",
    },
  ];
  return (
    <>
      <Heading
        title="Dashboard"
        description="Pantau performa toko Anda, semuanya dalam satu tempat."
        action={
          <div className="heading-actions">
            <div className="date-pill">
              <CalendarDays size={16} />
              {day(today())}
              <ChevronDown size={13} />
            </div>
            <Link to="/kasir" className="button-link">
              <Plus size={17} />
              Transaksi Baru
            </Link>
          </div>
        }
      />
      <div className="welcome-banner">
        <div>
          <span className="eyebrow">SEMANGAT JUALAN HARI INI</span>
          <h2>
            Selamat datang, Gilang <span>👋</span>
          </h2>
          <p>Setiap transaksi adalah langkah kecil untuk toko yang lebih besar.</p>
        </div>
        <div className="welcome-art" aria-hidden="true">
          <div className="art-line" />
          <div className="art-receipt">
            <StoreReceipt />
          </div>
          <div className="art-bag">
            <ShoppingBag size={47} />
          </div>
          <span className="art-star">✦</span>
        </div>
      </div>
      <div className="stats-grid">
        {stats.map((s, i) => (
          <Link
            to={i === 3 ? "/stok" : i === 4 ? "/pelanggan" : "/laporan"}
            key={s.label}
            className="stat-card"
          >
            <div className="stat-label">
              {s.label}
              <span className={"stat-icon " + s.tone}>
                <s.icon size={18} />
              </span>
            </div>
            <strong>{s.value}</strong>
            <div className="stat-note">
              {i < 3 ? (
                <span className="trend">
                  <ArrowUpRight size={13} />
                  Hari ini
                </span>
              ) : (
                <span className={"tiny-dot " + s.tone} />
              )}
              <span>{s.note}</span>
            </div>
          </Link>
        ))}
      </div>
      <div className="dashboard-middle">
        <section className="panel sales-chart">
          <div className="panel-heading">
            <div>
              <h3>Ringkasan Penjualan</h3>
              <p>Performa penjualan toko dari waktu ke waktu</p>
            </div>
            <Select
              label="Periode grafik"
              value={period}
              onChange={setPeriod}
              options={[
                { value: "7", label: "7 hari terakhir" },
                { value: "14", label: "14 hari terakhir" },
                { value: "30", label: "30 hari terakhir" },
              ]}
            />
          </div>
          <div className="chart-summary">
            <strong>{rupiah(total)}</strong>
            <span className="trend">
              <ArrowUpRight size={14} />
              {period} hari terakhir
            </span>
            <span className="chart-legend">
              <i />
              Penjualan
            </span>
          </div>
          <div className="chart-area">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={graph} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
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
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  tickFormatter={(v) => v / 1000 + " rb"}
                />
                <Tooltip
                  formatter={(v) => rupiah(Number(v))}
                  labelFormatter={(_, p) => p[0]?.payload?.date ?? ""}
                  contentStyle={{
                    borderRadius: 10,
                    border: "1px solid var(--border)",
                    fontSize: 12,
                  }}
                />
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey="total"
                  stroke="var(--primary)"
                  strokeWidth={3}
                  fill="url(#salesGradient)"
                  activeDot={{ r: 5 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="chart-bottom">
            <span>Rata-rata penjualan harian</span>
            <strong>{rupiah(total / Number(period))}</strong>
          </div>
        </section>
        <section className="panel best-products">
          <div className="panel-heading">
            <div>
              <h3>Produk Terlaris</h3>
              <p>Favorit pelanggan, 30 hari terakhir</p>
            </div>
            <span className="soft-tag">TOP 5</span>
          </div>
          <div className="best-list">
            {best.map((p, i) => (
              <div key={p.id} className="best-row">
                <span className="rank">{String(i + 1).padStart(2, "0")}</span>
                <div className="product-thumb">{p.emoji}</div>
                <div className="best-product-name">
                  <strong>{p.name}</strong>
                  <small>{p.category}</small>
                </div>
                <div className="best-count">
                  <strong>{p.sold}</strong>
                  <small>terjual</small>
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
                  <th>NO. TRANSAKSI</th>
                  <th>WAKTU</th>
                  <th>TOTAL</th>
                  <th>PEMBAYARAN</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {data.sales.slice(0, 5).map((s) => (
                  <tr
                    key={s.id}
                    className="clickable"
                    onClick={() => setDetail(s.id)}
                    tabIndex={0}
                    onKeyDown={(e) => e.key === "Enter" && setDetail(s.id)}
                  >
                    <td>
                      <strong className="transaction-id">{s.id}</strong>
                      <small className="table-sub">{s.cashier}</small>
                    </td>
                    <td>
                      {new Date(s.date).toLocaleTimeString("id-ID", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      <small className="table-sub">{day(s.date)}</small>
                    </td>
                    <td>
                      <strong>{rupiah(s.total - s.returned)}</strong>
                    </td>
                    <td>
                      <span className="method-tag">{s.method}</span>
                    </td>
                    <td>
                      <Status tone={s.method === "Bon" ? "warning" : "success"}>
                        {s.method === "Bon" ? "Bon" : "Lunas"}
                      </Status>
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
              <h3>
                <TriangleAlert size={17} className="warning-icon" />
                Perhatian Stok
              </h3>
              <p>Segera tambah stok produk berikut</p>
            </div>
            <span className="count-badge">{low.length}</span>
          </div>
          {low.slice(0, 4).map((p) => (
            <Link to="/stok" key={p.id} className="stock-row">
              <div className="product-thumb">{p.emoji}</div>
              <div>
                <strong>{p.name}</strong>
                <small>
                  Min. stok {p.low} {p.unit.toLowerCase()}
                </small>
              </div>
              <Status tone={p.stock === 0 ? "danger" : "warning"}>
                {p.stock === 0 ? "Habis" : p.stock + " tersisa"}
              </Status>
            </Link>
          ))}
          <Link to="/stok" className="panel-bottom-link">
            Kelola stok
            <ArrowRight size={15} />
          </Link>
        </section>
      </div>
      <div className="dashboard-bottom">
        <div>
          <CircleCheck size={18} />
          <span>Semua aktivitas toko tersimpan otomatis.</span>
        </div>
        <Link to="/shift">
          <Clock3 size={15} />
          Kelola shift kasir
          <ArrowRight size={13} />
        </Link>
      </div>
      <SaleDetail id={detail} onClose={() => setDetail("")} />
    </>
  );
}
function StoreReceipt() {
  return (
    <>
      <ReceiptText size={23} />
      <span />
      <span />
      <span />
      <strong>Rp 68.000</strong>
      <div className="receipt-art-barcode" />
    </>
  );
}
