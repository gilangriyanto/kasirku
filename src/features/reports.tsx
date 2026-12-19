import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { useDemo } from "./store";
import { day, rupiah, saleCost, saleRevenue } from "@/lib/demo";
import { Heading, Input, Field, Select, TabsBar, DataTable, Export, Print, useFilters } from "./ui";
export function Reports() {
  const { data } = useDemo();
  const f = useFilters("Penjualan");
  const sales = data.sales.filter(
    (s) =>
      (!f.from || s.date.slice(0, 10) >= f.from) && (!f.until || s.date.slice(0, 10) <= f.until),
  );
  const cash = data.cash.filter(
    (c) =>
      (!f.from || c.date.slice(0, 10) >= f.from) && (!f.until || c.date.slice(0, 10) <= f.until),
  );
  const total = sales.reduce((n, s) => n + s.total - s.returned, 0);
  const cost = sales.reduce((n, s) => n + saleCost(s), 0);
  const profit = sales.reduce((n, s) => n + saleRevenue(s), 0) - cost;
  const groups = [
    ...new Set(sales.map((s) => s.date.slice(0, f.filter === "Bulanan" ? 7 : 10))),
  ].sort();
  const graph = groups.map((g) => ({
    name:
      f.filter === "Bulanan"
        ? new Date(g + "-01").toLocaleDateString("id-ID", { month: "short", year: "numeric" })
        : new Date(g).toLocaleDateString("id-ID", { day: "numeric", month: "short" }),
    total: sales.filter((s) => s.date.startsWith(g)).reduce((n, s) => n + s.total - s.returned, 0),
  }));
  let headers: string[] = [];
  let records: Record<string, unknown>[] = [];
  if (f.tab === "Penjualan" || f.tab === "Laba Kotor") {
    headers =
      f.tab === "Penjualan"
        ? ["Periode", "Transaksi", "Penjualan", "Retur", "Penjualan Bersih"]
        : ["Periode", "Penjualan Bersih", "HPP", "Laba Kotor"];
    records = groups.map((g) => {
      const list = sales.filter((s) => s.date.startsWith(g));
      const revenue = list.reduce((n, s) => n + saleRevenue(s), 0);
      const hpp = list.reduce((n, s) => n + saleCost(s), 0);
      return f.tab === "Penjualan"
        ? {
            Periode: f.filter === "Bulanan" ? g : day(g),
            Transaksi: list.length,
            Penjualan: list.reduce((n, s) => n + s.total, 0),
            Retur: list.reduce((n, s) => n + s.returned, 0),
            "Penjualan Bersih": revenue,
          }
        : {
            Periode: f.filter === "Bulanan" ? g : day(g),
            "Penjualan Bersih": revenue,
            HPP: hpp,
            "Laba Kotor": revenue - hpp,
          };
    });
  }
  if (f.tab === "Produk Terlaris") {
    headers = ["Produk", "Kategori", "Jumlah Terjual", "Pendapatan"];
    records = data.products
      .map((p) => {
        const matching = sales.flatMap((s) => s.items.filter((i) => i.productId === p.id));
        const qty = matching.reduce((n, i) => n + i.qty - i.returned, 0);
        return {
          Produk: p.name,
          Kategori: p.category,
          "Jumlah Terjual": qty,
          Pendapatan: matching.reduce(
            (n, i) =>
              n +
              (i.qty - i.returned) * (i.unitPrice ?? p.price) -
              (i.discount * (i.qty - i.returned)) / i.qty,
            0,
          ),
        };
      })
      .sort((a, b) => Number(b["Jumlah Terjual"]) - Number(a["Jumlah Terjual"]));
  }
  if (f.tab === "Penjualan per Kasir") {
    headers = ["Kasir", "Jumlah Transaksi", "Penjualan"];
    records = data.users.map((u) => ({
      Kasir: u.name,
      "Jumlah Transaksi": sales.filter((s) => s.cashier === u.name).length,
      Penjualan: sales
        .filter((s) => s.cashier === u.name)
        .reduce((n, s) => n + s.total - s.returned, 0),
    }));
  }
  if (f.tab === "Stok & Nilai Persediaan") {
    headers = ["Produk", "Kategori", "Stok", "Harga Beli", "Nilai Persediaan"];
    records = data.products.map((p) => ({
      Produk: p.name,
      Kategori: p.category,
      Stok: p.stock,
      "Harga Beli": p.cost,
      "Nilai Persediaan": p.stock * p.cost,
    }));
  }
  if (f.tab === "Hutang-Piutang") {
    headers = ["Nama", "Jenis", "Sisa Saldo", "Jatuh Tempo"];
    records = [
      ...data.suppliers
        .filter((p) => p.debt > 0)
        .map((p) => ({
          Nama: p.name,
          Jenis: "Hutang",
          "Sisa Saldo": p.debt,
          "Jatuh Tempo": day(p.due),
        })),
      ...data.customers
        .filter((p) => p.debt > 0)
        .map((p) => ({
          Nama: p.name,
          Jenis: "Piutang",
          "Sisa Saldo": p.debt,
          "Jatuh Tempo": day(p.due),
        })),
    ];
  }
  if (f.tab === "Arus Kas") {
    headers = ["Tanggal", "Jenis", "Kategori", "Keterangan", "Nominal"];
    records = [
      ...cash.map((c) => ({
        Tanggal: day(c.date),
        Jenis: c.type,
        Kategori: c.category,
        Keterangan: c.note,
        Nominal: c.type === "Masuk" ? c.amount : -c.amount,
      })),
      ...sales
        .filter((s) => s.method === "Tunai")
        .map((s) => ({
          Tanggal: day(s.date),
          Jenis: "Masuk",
          Kategori: "Penjualan Tunai",
          Keterangan: s.id,
          Nominal: s.total - s.returned,
        })),
    ];
  }
  const filtered = records.filter((r) =>
    Object.values(r)
      .join(" ")
      .toLowerCase()
      .includes((f.q ?? "").toLowerCase()),
  );
  return (
    <>
      <Heading
        title="Laporan"
        description="Ubah data toko menjadi keputusan bisnis yang lebih baik."
        action={
          <div className="heading-actions">
            <Export rows={filtered} name={"laporan-" + f.tab.toLowerCase().replaceAll(" ", "-")} />
            <Print />
          </div>
        }
      />
      <TabsBar
        tabs={[
          "Penjualan",
          "Laba Kotor",
          "Produk Terlaris",
          "Penjualan per Kasir",
          "Stok & Nilai Persediaan",
          "Hutang-Piutang",
          "Arus Kas",
        ]}
        active={f.tab}
        onChange={(v) => f.update({ tab: v, q: "" })}
      />
      <div className="filter-panel">
        <Field label="Dari tanggal">
          <Input
            aria-label="Dari tanggal laporan"
            type="date"
            value={f.from ?? ""}
            onChange={(e) => f.update({ from: e.target.value })}
          />
        </Field>
        <Field label="Sampai tanggal">
          <Input
            aria-label="Sampai tanggal laporan"
            type="date"
            value={f.until ?? ""}
            onChange={(e) => f.update({ until: e.target.value })}
          />
        </Field>
        <Field label="Pengelompokan">
          <Select
            label="Pengelompokan laporan"
            value={f.filter ?? "Harian"}
            onChange={(v) => f.update({ filter: v })}
            options={[
              { value: "Harian", label: "Harian" },
              { value: "Bulanan", label: "Bulanan" },
            ]}
          />
        </Field>
      </div>
      <div className="mini-stats">
        <div className="panel mini-stat">
          <span>Penjualan Bersih</span>
          <strong>{rupiah(total)}</strong>
        </div>
        <div className="panel mini-stat">
          <span>Harga Pokok Penjualan</span>
          <strong>{rupiah(cost)}</strong>
        </div>
        <div className="panel mini-stat">
          <span>Laba Kotor</span>
          <strong>{rupiah(profit)}</strong>
        </div>
      </div>
      {["Penjualan", "Laba Kotor", "Penjualan per Kasir"].includes(f.tab) && (
        <div className="panel report-chart">
          <h3>Tren Penjualan</h3>
          <div style={{ height: 250, width: "100%" }}>
            <ResponsiveContainer>
              <AreaChart data={graph} margin={{ top: 20, left: 10, right: 20, bottom: 10 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => v / 1000 + "rb"} />
                <Tooltip formatter={(v) => rupiah(Number(v))} />
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey="total"
                  stroke="var(--primary)"
                  fill="var(--primary-soft)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
      <DataTable
        headers={headers}
        rows={records.map((r, i) => ({
          key: String(i),
          search: Object.values(r).join(" "),
          cells: headers.map((h) =>
            typeof r[h] === "number" &&
            !["Transaksi", "Jumlah Transaksi", "Jumlah Terjual", "Stok"].includes(h)
              ? rupiah(Number(r[h]))
              : String(r[h] ?? ""),
          ),
        }))}
      />
    </>
  );
}
