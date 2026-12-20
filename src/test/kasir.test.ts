import { describe, expect, it } from "vitest";
import {
  addProduct,
  addQty,
  emptyCart,
  holdPayload,
  parseQty,
  quotePayload,
  removeLine,
  salePayload,
  updateLine,
  validDiscountValue,
} from "@/features/kasir/cart";
import { canOpen, homeFor } from "@/lib/access";
import type { Product } from "@/lib/types";

const prod = (over: Partial<Product> = {}): Product =>
  ({
    id: 1,
    code: "KBL-1",
    barcode: null,
    name: "Kabel NYM",
    unit: "m",
    price: 5000,
    stock: "100",
    allow_decimal: true,
    sell_units: [],
    ...over,
  }) as unknown as Product;

describe("parseQty", () => {
  it("menerima koma dan titik", () => {
    expect(parseQty("2,5", true)).toEqual({ ok: true, qty: "2.5" });
    expect(parseQty("0.250", true)).toEqual({ ok: true, qty: "0.25" });
  });
  it("menolak desimal untuk produk yang tidak mengizinkan", () => {
    const r = parseQty("1,5", false, "Saklar");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("Saklar");
    expect(parseQty("3,0", false)).toEqual({ ok: true, qty: "3" });
  });
  it("menolak nol, minus, huruf, kosong, >3 desimal", () => {
    for (const s of ["0", "-1", "abc", "", "1,2345"]) expect(parseQty(s, true).ok).toBe(false);
  });
});

describe("addQty tanpa floating point", () => {
  it("0.1 + 0.2 = 0.3", () => expect(addQty("0.1", "0.2")).toBe("0.3"));
  it("1 + 1.5 = 2.5", () => expect(addQty("1", "1.5")).toBe("2.5"));
  it("bulat tetap bulat", () => expect(addQty("2", "3")).toBe("5"));
});

describe("keranjang", () => {
  it("produk sama menambah jumlah, bukan baris baru", () => {
    let s = addProduct(emptyCart(), prod());
    s = addProduct(s, prod());
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]!.qty).toBe("2");
  });
  it("ubah dan hapus baris", () => {
    let s = addProduct(emptyCart(), prod());
    s = updateLine(s, 1, { qty: "4.5", discount: 1000 });
    expect(s.lines[0]).toMatchObject({ qty: "4.5", discount: 1000 });
    expect(removeLine(s, 1).lines).toHaveLength(0);
  });
  it("payload penjualan: tunai membawa uang diterima, tanpa total buatan klien", () => {
    const s = addProduct(emptyCart(), prod());
    const p = salePayload(s, { method: "cash", received: 10000 }) as Record<string, unknown>;
    expect(p["received"]).toBe(10000);
    expect(p["method"]).toBe("cash");
    expect(p).not.toHaveProperty("total");
    expect(p).not.toHaveProperty("price");
  });
  it("transfer membawa referensi; quote tanpa PIN/uang/referensi", () => {
    const s = addProduct(emptyCart(), prod());
    const p = salePayload(s, { method: "transfer", payment_ref: "TRX1", owner_pin: "1234" });
    expect(p).toMatchObject({ payment_ref: "TRX1", owner_pin: "1234" });
    const q = quotePayload(s, "transfer");
    expect(q).not.toHaveProperty("owner_pin");
    expect(q).not.toHaveProperty("payment_ref");
    expect(q).not.toHaveProperty("received");
  });
  it("payload tahan membawa label", () => {
    const s = addProduct(emptyCart(), prod());
    expect(holdPayload(s, "Pak Budi")).toMatchObject({ label: "Pak Budi" });
  });
  it("validasi diskon transaksi", () => {
    expect(validDiscountValue("")).toBe(true);
    expect(validDiscountValue("10")).toBe(true);
    expect(validDiscountValue("-5")).toBe(false);
    expect(validDiscountValue("abc")).toBe(false);
  });
});

describe("penjaga rute per role", () => {
  it("kasir tidak bisa membuka halaman Pemilik lewat URL", () => {
    for (const p of [
      "/pembaruan",
      "/pengguna",
      "/produk",
      "/laporan",
      "/pengaturan",
      "/kas",
      "/pembelian",
    ])
      expect(canOpen("cashier", p)).toBe(false);
  });
  it("kasir boleh Kasir, Riwayat, Pelanggan, Shift", () => {
    for (const p of ["/kasir", "/riwayat", "/pelanggan", "/shift"])
      expect(canOpen("cashier", p)).toBe(true);
  });
  it("pemilik boleh semua", () => {
    for (const p of ["/pembaruan", "/pengguna", "/kasir"]) expect(canOpen("owner", p)).toBe(true);
  });
  it("beranda dan halaman khusus Pemilik", () => {
    expect(homeFor("cashier")).toBe("/kasir");
    expect(canOpen("cashier", "/audit")).toBe(false);
    expect(canOpen("cashier", "/pengaturan")).toBe(false);
    expect(canOpen("owner", "/audit")).toBe(true);
  });
});
