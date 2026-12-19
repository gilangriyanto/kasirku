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
const catalog: [string, string, number, string][] = [
  ["Beras Ramos 5 kg", "Sembako", 68000, "🌾"],
  ["Minyak Goreng Bimoli 1 L", "Sembako", 18500, "🧴"],
  ["Gula Pasir Gulaku 1 kg", "Sembako", 17500, "🍚"],
  ["Tepung Terigu Segitiga 1 kg", "Sembako", 14000, "🌾"],
  ["Telur Ayam 1 kg", "Sembako", 29000, "🥚"],
  ["Garam Refina 500 g", "Sembako", 6500, "🧂"],
  ["Kecap Bango 135 ml", "Sembako", 12500, "🍶"],
  ["Saus ABC 135 ml", "Sembako", 8500, "🍅"],
  ["Indomie Goreng", "Makanan", 3500, "🍜"],
  ["Indomie Soto", "Makanan", 3500, "🍜"],
  ["Mie Sedaap Goreng", "Makanan", 3200, "🍜"],
  ["Biskuit Roma Kelapa", "Makanan", 9500, "🍪"],
  ["Oreo Original 133 g", "Makanan", 11000, "🍪"],
  ["Chitato Sapi Panggang", "Makanan", 12000, "🥔"],
  ["Roti Sari Roti Cokelat", "Makanan", 6500, "🍞"],
  ["Aqua 600 ml", "Minuman", 4000, "💧"],
  ["Teh Pucuk Harum 350 ml", "Minuman", 4500, "🧃"],
  ["Pocari Sweat 500 ml", "Minuman", 8000, "🥤"],
  ["Susu Ultra Cokelat 250 ml", "Minuman", 6500, "🥛"],
  ["Kopi Kapal Api 165 g", "Minuman", 18500, "☕"],
  ["Good Day Cappuccino", "Minuman", 2000, "☕"],
  ["Fanta Strawberry 390 ml", "Minuman", 6500, "🥤"],
  ["Sabun Lifebuoy 75 g", "Perawatan", 4500, "🧼"],
  ["Shampoo Sunsilk 170 ml", "Perawatan", 24500, "🧴"],
  ["Pasta Gigi Pepsodent 120 g", "Perawatan", 11500, "🪥"],
  ["Sikat Gigi Formula", "Perawatan", 8500, "🪥"],
  ["Tisu Paseo 250 lembar", "Perawatan", 14500, "🧻"],
  ["Pembalut Laurier 8 pcs", "Perawatan", 9500, "📦"],
  ["Deterjen Rinso 770 g", "Rumah Tangga", 23500, "🧺"],
  ["Sunlight 755 ml", "Rumah Tangga", 18000, "🧴"],
  ["Pewangi Molto 450 ml", "Rumah Tangga", 13500, "🧴"],
  ["Pembersih Wipol 780 ml", "Rumah Tangga", 19500, "🧹"],
  ["Spons Cuci Piring", "Rumah Tangga", 5000, "🧽"],
  ["Plastik Sampah 10 pcs", "Rumah Tangga", 12000, "🗑️"],
  ["Baterai ABC AA 2 pcs", "Lainnya", 6500, "🔋"],
  ["Pulpen Standard", "Lainnya", 3000, "🖊️"],
  ["Buku Tulis Sidu 38", "Lainnya", 4500, "📓"],
  ["Korek Api Gas", "Lainnya", 2500, "🔥"],
  ["Lilin Putih 6 pcs", "Lainnya", 7500, "🕯️"],
  ["Masker Medis 5 pcs", "Lainnya", 5000, "😷"],
];
export function seed(): Demo {
  const now = new Date();
  const products = catalog.map(([name, category, price, emoji], i): Product => ({
    id: "P" + (i + 1),
    code: "899" + String(1000000000 + i),
    name,
    category,
    unit: category === "Minuman" ? "Botol" : "Pcs",
    cost: Math.round((price * 0.78) / 100) * 100,
    price,
    wholesale: Math.round((price * 0.92) / 100) * 100,
    minimum: 6,
    stock: i === 5 || i === 37 ? 0 : i % 7 === 0 ? 4 + (i % 4) : 35 + i * 3,
    low: 10,
    emoji,
  }));
  const customers = [
    "Budi Santoso",
    "Siti Aminah",
    "Agus Setiawan",
    "Dewi Lestari",
    "Eko Prasetyo",
    "Rina Wati",
    "Dedi Kurniawan",
    "Sri Wahyuni",
    "Ahmad Fauzi",
    "Nur Hidayah",
  ].map((name, i): Person => ({
    id: "C" + i,
    name,
    phone: "0812" + (34567890 + i),
    address: "Jl. " + ["Sudirman", "Gatot Subroto", "S. Parman"][i % 3] + ", Cilacap",
    debt: i < 3 ? ([185000, 320000, 95000][i] ?? 0) : 0,
    due: new Date(now.getTime() + (i === 0 ? -4 : 7) * 86400000).toISOString().slice(0, 10),
  }));
  const suppliers = [
    "CV Sumber Rezeki",
    "PT Indofood Distribusi",
    "UD Berkah Jaya",
    "CV Tirta Sejahtera",
    "PT Unilever Indonesia",
  ].map((name, i): Person => ({
    id: "S" + i,
    name,
    phone: "0282" + (534120 + i),
    address: "Cilacap, Jawa Tengah",
    debt: i < 2 ? 750000 + i * 450000 : 0,
    due: new Date(now.getTime() + 7 * 86400000).toISOString().slice(0, 10),
  }));
  const sales: Sale[] = Array.from({ length: 150 }, (_, i) => {
    const date = new Date(now);
    date.setDate(date.getDate() - Math.floor(i / 5));
    date.setHours(8 + (i % 10), 15 + (i % 40), 0);
    const p = products[(i * 7) % 40]!;
    const p2 = products[(i * 3 + 8) % 40]!;
    const items = [
      {
        productId: p.id,
        qty: 1 + (i % 3),
        wholesale: false,
        discount: 0,
        returned: 0,
        unitPrice: p.price,
        unitCost: p.cost,
        productName: p.name,
      },
      {
        productId: p2.id,
        qty: 2,
        wholesale: false,
        discount: 0,
        returned: 0,
        unitPrice: p2.price,
        unitCost: p2.cost,
        productName: p2.name,
      },
    ];
    return {
      id: "TRX-" + String(150 - i).padStart(5, "0"),
      date: date.toISOString(),
      cashier: i % 3 ? "Rina Wati" : "Gilang Riyanto",
      customerId: i % 4 === 0 ? "C" + (i % 10) : "",
      items: p.id === p2.id ? [{ ...items[0]!, qty: items[0]!.qty + items[1]!.qty }] : items,
      method: ["Tunai", "QRIS", "Tunai", "Transfer"][i % 4]!,
      total: p.price * (1 + (i % 3)) + p2.price * 2,
      cost: p.cost * (1 + (i % 3)) + p2.cost * 2,
      discount: 0,
      tax: 0,
      received: p.price * (1 + (i % 3)) + p2.price * 2,
      returned: 0,
    };
  });
  const purchases: Purchase[] = Array.from({ length: 6 }, (_, i) => ({
    id: "PO-00" + (i + 1),
    date: new Date(now.getTime() - i * 3 * 86400000).toISOString(),
    supplierId: "S" + (i % 5),
    productId: "P" + (i + 1),
    qty: 30,
    cost: products[i]!.cost,
    total: products[i]!.cost * 30,
    status: i < 2 ? "Tempo" : "Lunas",
    due: suppliers[i % 5]!.due,
    returned: 0,
  }));
  return {
    products,
    categories: ["Sembako", "Makanan", "Minuman", "Perawatan", "Rumah Tangga", "Lainnya"],
    units: ["Pcs", "Botol", "Kg", "Pack", "Dus"],
    customers,
    suppliers,
    users: [
      {
        id: "U1",
        name: "Gilang Riyanto",
        username: "owner",
        password: "123456",
        role: "Pemilik",
        active: true,
      },
      {
        id: "U2",
        name: "Rina Wati",
        username: "kasir",
        password: "123456",
        role: "Kasir",
        active: true,
      },
    ],
    sales,
    purchases,
    movements: purchases.map((p) => ({
      id: "M" + p.id,
      date: p.date,
      productId: p.productId,
      qty: p.qty,
      type: "Pembelian",
      note: p.id,
    })),
    cash: [
      {
        id: "K1",
        date: now.toISOString(),
        type: "Masuk",
        category: "Modal",
        note: "Tambahan modal toko",
        amount: 1000000,
      },
      {
        id: "K2",
        date: now.toISOString(),
        type: "Keluar",
        category: "Operasional",
        note: "Bayar listrik bulan ini",
        amount: 275000,
      },
    ],
    shifts: [
      {
        id: "SH1",
        date: today(),
        cashier: "Rina Wati",
        opening: 200000,
        expected: 200000,
        physical: 0,
        status: "Aktif",
        closed: "",
      },
      {
        id: "SH2",
        date: new Date(now.getTime() - 86400000).toISOString(),
        cashier: "Rina Wati",
        opening: 200000,
        expected: 845000,
        physical: 845000,
        status: "Selesai",
        closed: new Date(now.getTime() - 86400000).toISOString(),
      },
    ],
    counts: [1, 2].map((i) => ({
      id: "OP-00" + i,
      date: new Date(now.getTime() - i * 7 * 86400000).toISOString(),
      status: "Final",
      rows: products.map((p) => ({
        productId: p.id,
        system: p.stock,
        physical: p.stock,
        note: "Sesuai",
      })),
    })),
    held: [],
    settings: {
      name: "Toko Margo",
      address: "Jl. Jenderal Sudirman No. 28, Cilacap, Jawa Tengah",
      phone: "0282-534210",
      footer: "Terima kasih. Selamat berbelanja kembali!",
      paper: "58mm",
      tax: false,
      showLogo: true,
      logo: "",
    },
    session: "U1",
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
