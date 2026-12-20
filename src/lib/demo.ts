export type Role = "Pemilik" | "Kasir";
export type Product = {
  id: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  cost: number;
  price: number;
  wholesale: number;
  minimum: number;
  stock: number;
  low: number;
  emoji: string;
};
export type Person = {
  id: string;
  name: string;
  phone: string;
  address: string;
  debt: number;
  due: string;
};
export type User = {
  id: string;
  name: string;
  username: string;
  password: string;
  role: Role;
  active: boolean;
};
export type CartItem = {
  productId: string;
  qty: number;
  wholesale: boolean;
  discount: number;
  returned: number;
  unitPrice?: number;
  unitCost?: number;
  productName?: string;
};
export type Sale = {
  id: string;
  date: string;
  cashier: string;
  customerId: string;
  items: CartItem[];
  method: string;
  total: number;
  cost: number;
  discount: number;
  tax: number;
  received: number;
  returned: number;
};
export type Purchase = {
  id: string;
  date: string;
  supplierId: string;
  productId: string;
  qty: number;
  cost: number;
  total: number;
  status: string;
  due: string;
  returned: number;
};
export type Movement = {
  id: string;
  date: string;
  productId: string;
  qty: number;
  type: string;
  note: string;
};
export type Cash = {
  id: string;
  date: string;
  type: string;
  category: string;
  note: string;
  amount: number;
};
export type Shift = {
  id: string;
  date: string;
  cashier: string;
  opening: number;
  expected: number;
  physical: number;
  status: string;
  closed: string;
};
export type Count = {
  id: string;
  date: string;
  status: string;
  rows: { productId: string; system: number; physical: number; note: string }[];
};
export type Demo = {
  products: Product[];
  categories: string[];
  units: string[];
  customers: Person[];
  suppliers: Person[];
  users: User[];
  sales: Sale[];
  purchases: Purchase[];
  movements: Movement[];
  cash: Cash[];
  shifts: Shift[];
  counts: Count[];
  held: {
    id: string;
    items: CartItem[];
    customerId: string;
    discount: number;
    percent?: boolean;
  }[];
  settings: {
    name: string;
    address: string;
    phone: string;
    footer: string;
    paper: string;
    tax: boolean;
    showLogo: boolean;
    logo: string;
  };
  session: string | null;
};
export const rupiah = (n: number) => "Rp " + Math.round(n).toLocaleString("id-ID");
export const day = (date: string) =>
  new Date(date).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
export const uid = (prefix = "ID") =>
  prefix +
  "-" +
  Date.now().toString(36).toUpperCase() +
  Math.random().toString(36).slice(2, 5).toUpperCase();
export const today = () => new Date().toISOString().slice(0, 10);
export const allowed = (role: Role, path: string) =>
  role === "Pemilik" || ["/kasir", "/riwayat", "/pelanggan", "/shift", "/login"].includes(path);
/** Keadaan awal kosong. Data contoh lama dipindah ke src/test/demo-fixture.ts (hanya untuk tes). */
export function seed(): Demo {
  return {
    products: [],
    categories: [],
    units: [],
    customers: [],
    suppliers: [],
    users: [],
    sales: [],
    purchases: [],
    movements: [],
    cash: [],
    shifts: [],
    counts: [],
    held: [],
    settings: {
      name: "Nama Toko",
      address: "",
      phone: "",
      footer: "Terima kasih. Selamat berbelanja kembali!",
      paper: "58mm",
      tax: false,
      showLogo: true,
      logo: "",
    },
    session: null,
  };
}
export function cartTotal(
  products: Product[],
  items: CartItem[],
  discount = 0,
  percent = false,
  tax = false,
) {
  let subtotal = 0,
    cost = 0;
  for (const item of items) {
    const p = products.find((p) => p.id === item.productId);
    if (!p) throw new Error("Produk tidak ditemukan.");
    if (!Number.isInteger(item.qty) || item.qty < 1 || item.qty > p.stock)
      throw new Error("Jumlah tidak valid atau stok " + p.name + " tidak mencukupi.");
    if (!Number.isFinite(item.discount) || item.discount < 0)
      throw new Error("Diskon tidak boleh minus.");
    const price = item.wholesale && item.qty >= p.minimum ? p.wholesale : p.price;
    if (item.discount > price * item.qty) throw new Error("Diskon melebihi harga produk.");
    subtotal += price * item.qty - item.discount;
    cost += p.cost * item.qty;
  }
  const reduction = percent ? (subtotal * discount) / 100 : discount;
  if (!Number.isFinite(discount) || discount < 0 || reduction > subtotal)
    throw new Error("Diskon melebihi subtotal.");
  const net = subtotal - reduction;
  const vat = tax ? Math.round(net * 0.11) : 0;
  return { subtotal, discount: reduction, tax: vat, total: net + vat, cost };
}
export function checkout(
  d: Demo,
  items: CartItem[],
  customerId: string,
  method: string,
  received: number,
  discount = 0,
  percent = false,
): { data: Demo; sale: Sale } {
  if (!items.length) throw new Error("Keranjang masih kosong.");
  if (method === "Bon" && !customerId) throw new Error("Pilih pelanggan untuk pembayaran bon.");
  const totals = cartTotal(d.products, items, discount, percent, d.settings.tax);
  if (customerId && !d.customers.some((c) => c.id === customerId))
    throw new Error("Pelanggan tidak ditemukan.");
  if (!Number.isFinite(received) || received < 0) throw new Error("Uang diterima tidak valid.");
  if (method === "Tunai" && received < totals.total)
    throw new Error("Uang diterima belum mencukupi.");
  const cashier = d.users.find((u) => u.id === d.session)?.name ?? "Kasir";
  const sale: Sale = {
    id: uid("TRX"),
    date: new Date().toISOString(),
    cashier,
    customerId,
    items: items.map((i) => {
      const p = d.products.find((p) => p.id === i.productId)!;
      return {
        ...i,
        unitPrice: i.wholesale && i.qty >= p.minimum ? p.wholesale : p.price,
        unitCost: p.cost,
        productName: p.name,
      };
    }),
    method,
    ...totals,
    received: method === "Tunai" ? received : method === "Bon" ? 0 : totals.total,
    returned: 0,
  };
  return {
    sale,
    data: {
      ...d,
      products: d.products.map((p) => ({
        ...p,
        stock: p.stock - (items.find((i) => i.productId === p.id)?.qty ?? 0),
      })),
      sales: [sale, ...d.sales],
      customers: d.customers.map((c) =>
        c.id === customerId && method === "Bon" ? { ...c, debt: c.debt + sale.total } : c,
      ),
      movements: [
        ...items.map((i) => ({
          id: uid("M"),
          date: sale.date,
          productId: i.productId,
          qty: -i.qty,
          type: "Penjualan",
          note: sale.id,
        })),
        ...d.movements,
      ],
    },
  };
}
export function returnSale(d: Demo, id: string, productId: string, qty: number): Demo {
  const sale = d.sales.find((s) => s.id === id);
  const item = sale?.items.find((i) => i.productId === productId);
  const p = d.products.find((p) => p.id === productId);
  if (!sale || !item || !p || !Number.isInteger(qty) || qty < 1 || qty > item.qty - item.returned)
    throw new Error("Jumlah retur melebihi jumlah yang dibeli.");
  const value =
    (item.unitPrice ?? (item.wholesale && item.qty >= p.minimum ? p.wholesale : p.price)) * qty -
    (item.discount * qty) / item.qty;
  const beforeDiscount = sale.total - sale.tax + sale.discount;
  const paidValue =
    beforeDiscount > 0
      ? Math.round(value * (1 - sale.discount / beforeDiscount) * (1 + (sale.tax ? 0.11 : 0)))
      : 0;
  return {
    ...d,
    products: d.products.map((p) => (p.id === productId ? { ...p, stock: p.stock + qty } : p)),
    sales: d.sales.map((s) =>
      s.id === id
        ? {
            ...s,
            returned: s.returned + paidValue,
            items: s.items.map((i) =>
              i.productId === productId ? { ...i, returned: i.returned + qty } : i,
            ),
          }
        : s,
    ),
    customers: d.customers.map((c) =>
      sale.method === "Bon" && c.id === sale.customerId
        ? { ...c, debt: Math.max(0, c.debt - paidValue) }
        : c,
    ),
    movements: [
      {
        id: uid("M"),
        date: new Date().toISOString(),
        productId,
        qty,
        type: "Retur Penjualan",
        note: id,
      },
      ...d.movements,
    ],
  };
}
export function csv(rows: Record<string, unknown>[], filename: string) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]!);
  const quote = (v: unknown) => '"' + String(v ?? "").replaceAll('"', '""') + '"';
  const text =
    "\uFEFF" +
    [keys.map(quote).join(","), ...rows.map((r) => keys.map((k) => quote(r[k])).join(","))].join(
      "\r\n",
    );
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename + ".csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function parseCSV(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" && !quoted) {
      row.push(cell.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell.replace(/\r$/, ""));
    rows.push(row);
  }
  const headers = rows.shift()?.map((h) => h.replace(/^\uFEFF/, "")) ?? [];
  return rows
    .filter((r) => r.some(Boolean))
    .map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ""])));
}
export function saleCost(sale: Sale) {
  const snapshots = sale.items.every((i) => i.unitCost !== undefined);
  return snapshots
    ? sale.items.reduce((n, i) => n + (i.qty - i.returned) * (i.unitCost ?? 0), 0)
    : sale.cost * (1 - sale.returned / (sale.total || 1));
}
export function saleRevenue(sale: Sale) {
  return (sale.total - sale.returned) / (sale.tax > 0 ? 1.11 : 1);
}
