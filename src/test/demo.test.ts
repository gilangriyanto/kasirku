import { describe, expect, it } from "vitest";
import {
  allowed,
  cartTotal,
  checkout,
  parseCSV,
  returnSale,
  saleCost,
  type CartItem,
} from "@/lib/demo";
import { sampleSeed as seed } from "./demo-fixture";
const item = (qty = 1): CartItem => ({
  productId: "P2",
  qty,
  wholesale: false,
  discount: 0,
  returned: 0,
});
describe("KasirKu business rules", () => {
  it("starts with 40 products, 150 sales, 6 categories and two sold-out products", () => {
    const d = seed();
    expect(d.products).toHaveLength(40);
    expect(d.sales).toHaveLength(150);
    expect(d.categories).toHaveLength(6);
    expect(d.products.filter((p) => p.stock === 0)).toHaveLength(2);
    expect(
      d.sales.every((s) => new Set(s.items.map((i) => i.productId)).size === s.items.length),
    ).toBe(true);
  });
  it("cash sale reduces stock and records sale and movement atomically", () => {
    const d = seed();
    const r = checkout(d, [item(2)], "", "Tunai", 50000);
    expect(r.sale.total).toBe(37000);
    expect(r.data.products[1]!.stock).toBe(d.products[1]!.stock - 2);
    expect(r.data.sales[0]).toEqual(r.sale);
    expect(r.data.movements[0]!.qty).toBe(-2);
  });
  it("rejects insufficient cash", () => {
    expect(() => checkout(seed(), [item()], "", "Tunai", 100)).toThrow("belum mencukupi");
  });
  it("rejects quantities that exceed available stock or are negative", () => {
    const d = seed();
    expect(() => cartTotal(d.products, [item(999)])).toThrow("stok");
    expect(() => cartTotal(d.products, [item(-1)])).toThrow("Jumlah");
  });
  it("requires a customer for bon", () => {
    expect(() => checkout(seed(), [item()], "", "Bon", 0)).toThrow("Pilih pelanggan");
  });
  it("adds bon to customer debt", () => {
    const d = seed();
    const r = checkout(d, [item()], "C0", "Bon", 0);
    expect(r.data.customers[0]!.debt).toBe(d.customers[0]!.debt + 18500);
  });
  it("return restores stock and prevents duplicate excess returns", () => {
    const d = seed();
    const r = checkout(d, [item(2)], "", "Tunai", 50000);
    const returned = returnSale(r.data, r.sale.id, "P2", 1);
    expect(returned.products[1]!.stock).toBe(d.products[1]!.stock - 1);
    expect(returned.sales[0]!.returned).toBe(18500);
    expect(() => returnSale(returned, r.sale.id, "P2", 2)).toThrow("Jumlah retur");
  });
  it("wholesale only applies when minimum quantity reached", () => {
    const d = seed();
    expect(cartTotal(d.products, [{ ...item(1), wholesale: true }]).total).toBe(18500);
    expect(cartTotal(d.products, [{ ...item(6), wholesale: true }]).total).toBe(
      d.products[1]!.wholesale * 6,
    );
  });
  it("total discount rejects negative and excessive values", () => {
    const d = seed();
    expect(() => cartTotal(d.products, [item()], -1)).toThrow("Diskon");
    expect(() => cartTotal(d.products, [item()], 101, true)).toThrow("Diskon");
    expect(cartTotal(d.products, [item()], 10, true).total).toBe(16650);
  });
  it("tax adds eleven percent when enabled", () => {
    expect(cartTotal(seed().products, [item()], 0, false, true).total).toBe(20535);
  });
  it("cashier can only visit permitted menus", () => {
    for (const p of ["/kasir", "/riwayat", "/pelanggan", "/shift"])
      expect(allowed("Kasir", p)).toBe(true);
    for (const p of ["/", "/produk", "/laporan", "/pengaturan"])
      expect(allowed("Kasir", p)).toBe(false);
  });

  it("keeps historical price and cost after a product price is edited", () => {
    const d = seed();
    const r = checkout(d, [item(2)], "", "Tunai", 50000);
    const changed = {
      ...r.data,
      products: r.data.products.map((p) =>
        p.id === "P2" ? { ...p, price: 99000, cost: 90000 } : p,
      ),
    };
    const returned = returnSale(changed, r.sale.id, "P2", 1);
    expect(returned.sales[0]!.returned).toBe(18500);
    expect(saleCost(returned.sales[0]!)).toBe(d.products[1]!.cost);
  });
  it("rejects invalid received money and invalid numeric discounts", () => {
    expect(() => checkout(seed(), [item()], "", "Tunai", NaN)).toThrow("tidak valid");
    expect(() => cartTotal(seed().products, [item()], NaN)).toThrow("Diskon");
  });
  it("allows full discount and a zero-valued return without NaN", () => {
    const r = checkout(seed(), [item()], "", "Tunai", 0, 100, true);
    const returned = returnSale(r.data, r.sale.id, "P2", 1);
    expect(returned.sales[0]!.returned).toBe(0);
  });
  it("parses quoted CSV with commas and escaped quotes", () => {
    expect(parseCSV('Nama,Kode\n"Produk, Baru",123\n"Produk ""A""",456')).toEqual([
      { Nama: "Produk, Baru", Kode: "123" },
      { Nama: 'Produk "A"', Kode: "456" },
    ]);
  });
});
