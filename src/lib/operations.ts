import { uid, type Count, type Demo, type Purchase, type Shift } from "./demo";
export function adjustStock(data: Demo, productId: string, qty: number, reason: string): Demo {
  const p = data.products.find((p) => p.id === productId);
  if (!p || !reason.trim()) throw new Error("Pilih produk dan isi alasan penyesuaian.");
  if (!Number.isInteger(qty) || qty === 0 || p.stock + qty < 0)
    throw new Error("Jumlah harus bulat, bukan nol, dan stok akhir tidak boleh minus.");
  return {
    ...data,
    products: data.products.map((a) => (a.id === productId ? { ...a, stock: a.stock + qty } : a)),
    movements: [
      {
        id: uid("M"),
        date: new Date().toISOString(),
        productId,
        qty,
        type: "Penyesuaian Manual",
        note: reason,
      },
      ...data.movements,
    ],
  };
}
export function saveCount(data: Demo, count: Count, final: boolean): Demo {
  if (count.rows.some((r) => !Number.isInteger(r.physical) || r.physical < 0))
    throw new Error("Stok fisik harus bilangan bulat dan tidak boleh minus.");
  if (data.counts.find((c) => c.id === count.id)?.status === "Final")
    throw new Error("Opname ini sudah difinalisasi.");
  const saved = { ...count, status: final ? "Final" : "Draft" };
  return {
    ...data,
    counts: [saved, ...data.counts.filter((c) => c.id !== count.id)],
    products: final
      ? data.products.map((p) => ({
          ...p,
          stock: count.rows.find((r) => r.productId === p.id)?.physical ?? p.stock,
        }))
      : data.products,
    movements: final
      ? [
          ...count.rows
            .map((r) => ({
              ...r,
              system: data.products.find((p) => p.id === r.productId)?.stock ?? r.system,
            }))
            .filter((r) => r.system !== r.physical)
            .map((r) => ({
              id: uid("M"),
              date: new Date().toISOString(),
              productId: r.productId,
              qty: r.physical - r.system,
              type: "Opname",
              note: r.note || count.id,
            })),
          ...data.movements,
        ]
      : data.movements,
  };
}
export function makePurchases(
  data: Demo,
  lines: { productId: string; qty: number; cost: number }[],
  supplierId: string,
  status: string,
  due: string,
): Demo {
  if (
    !data.suppliers.some((s) => s.id === supplierId) ||
    !lines.length ||
    lines.some((l) => !data.products.some((p) => p.id === l.productId)) ||
    (status === "Tempo" && !due)
  )
    throw new Error("Pilih supplier dan produk. Tanggal jatuh tempo wajib untuk pembelian tempo.");
  if (
    lines.some(
      (l) => !Number.isInteger(l.qty) || l.qty < 1 || !Number.isFinite(l.cost) || l.cost < 0,
    )
  )
    throw new Error("Jumlah minimal 1 dan harga beli tidak boleh minus.");
  const id = uid("PO"),
    date = new Date().toISOString(),
    total = lines.reduce((n, l) => n + l.qty * l.cost, 0);
  const purchases: Purchase[] = lines.map((l, i) => ({
    ...l,
    id: id + (lines.length > 1 ? "-" + (i + 1) : ""),
    date,
    supplierId,
    total: l.qty * l.cost,
    status,
    due,
    returned: 0,
  }));
  return {
    ...data,
    purchases: [...purchases, ...data.purchases],
    products: data.products.map((p) => {
      const matching = lines.filter((l) => l.productId === p.id);
      return matching.length
        ? {
            ...p,
            stock: p.stock + matching.reduce((n, l) => n + l.qty, 0),
            cost: matching.at(-1)!.cost,
          }
        : p;
    }),
    suppliers: data.suppliers.map((s) =>
      s.id === supplierId && status === "Tempo" ? { ...s, debt: s.debt + total, due } : s,
    ),
    movements: [
      ...lines.map((l) => ({
        id: uid("M"),
        date,
        productId: l.productId,
        qty: l.qty,
        type: "Pembelian",
        note: id,
      })),
      ...data.movements,
    ],
    cash:
      status === "Lunas"
        ? [
            { id: uid("K"), date, type: "Keluar", category: "Pembelian", note: id, amount: total },
            ...data.cash,
          ]
        : data.cash,
  };
}
export function returnPurchase(data: Demo, purchaseId: string, qty: number): Demo {
  const purchase = data.purchases.find((p) => p.id === purchaseId),
    p = data.products.find((p) => p.id === purchase?.productId);
  if (
    !purchase ||
    !p ||
    !Number.isInteger(qty) ||
    qty < 1 ||
    qty > purchase.qty - purchase.returned ||
    qty > p.stock
  )
    throw new Error("Jumlah retur tidak valid atau stok tidak mencukupi.");
  const amount = qty * purchase.cost;
  return {
    ...data,
    purchases: data.purchases.map((a) =>
      a.id === purchaseId ? { ...a, returned: a.returned + qty } : a,
    ),
    products: data.products.map((a) => (a.id === p.id ? { ...a, stock: a.stock - qty } : a)),
    suppliers: data.suppliers.map((s) =>
      s.id === purchase.supplierId && purchase.status === "Tempo"
        ? { ...s, debt: Math.max(0, s.debt - amount) }
        : s,
    ),
    movements: [
      {
        id: uid("M"),
        date: new Date().toISOString(),
        productId: p.id,
        qty: -qty,
        type: "Retur Pembelian",
        note: purchaseId,
      },
      ...data.movements,
    ],
    cash:
      purchase.status === "Lunas"
        ? [
            {
              id: uid("K"),
              date: new Date().toISOString(),
              type: "Masuk",
              category: "Retur Pembelian",
              note: purchaseId,
              amount,
            },
            ...data.cash,
          ]
        : data.cash,
  };
}
export function payDebt(
  data: Demo,
  key: "customers" | "suppliers",
  personId: string,
  amount: number,
): Demo {
  const person = data[key].find((p) => p.id === personId);
  if (!person || !Number.isFinite(amount) || amount <= 0 || amount > person.debt)
    throw new Error("Pembayaran harus lebih dari 0 dan tidak melebihi sisa hutang/bon.");
  const supplier = key === "suppliers";
  return {
    ...data,
    [key]: data[key].map((p) => (p.id === personId ? { ...p, debt: p.debt - amount } : p)),
    cash: [
      {
        id: uid("K"),
        date: new Date().toISOString(),
        type: supplier ? "Keluar" : "Masuk",
        category: supplier ? "Bayar Hutang" : "Pembayaran Bon",
        note: person.name,
        amount,
      },
      ...data.cash,
    ],
  };
}
export function shiftExpected(data: Demo, shift: Shift) {
  return (
    shift.opening +
    data.sales
      .filter(
        (s) =>
          s.cashier === shift.cashier &&
          s.date >= shift.date &&
          (!shift.closed || s.date <= shift.closed) &&
          s.method === "Tunai",
      )
      .reduce((n, s) => n + s.total - s.returned, 0)
  );
}
