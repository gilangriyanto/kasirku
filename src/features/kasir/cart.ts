// Logika keranjang yang MURNI (tanpa React): bentuk data, validasi input, dan pembuat permintaan ke API.
// Tidak ada perhitungan harga/total di sini: itu urusan server (POST sales/quote). Hanya kuantitas yang divalidasi
// secara kasar agar kasir cepat tahu salah ketik; server tetap yang memutuskan.
import type { Customer, Product } from "@/lib/types";

export type CartLine = {
  productId: number;
  name: string;
  code: string;
  /** Satuan dasar (mis. "m", "kg", "pcs"); hanya tampilan. */
  baseUnit: string;
  allowDecimal: boolean;
  /** Stok saat produk ditambahkan (petunjuk saja). */
  stock: string;
  sellUnits: { id: number; name: string; factor: string }[];
  /** Jumlah dalam satuan yang dipilih (string desimal, titik sebagai pemisah). */
  qty: string;
  /** null = satuan dasar. */
  unitId: number | null;
  /** Diskon item (rupiah bulat); batas kasir diputuskan server (PIN Pemilik di atas batas). */
  discount: number;
  /** Harga etalase saat ditambahkan: hanya untuk tampilan sebelum server menghitung ulang. */
  listPrice: number;
};

export type CartCustomer = {
  id: number;
  name: string;
  priceGroup: string;
  balance: number;
  creditLimit: number | null;
};

export type CartState = {
  lines: CartLine[];
  customer: CartCustomer | null;
  discountType: "rp" | "percent";
  discountValue: string;
  /** Terisi bila keranjang berasal dari transaksi ditahan: ikut dikirim agar tahanan habis saat dibayar. */
  heldId: number | null;
};

export const emptyCart = (): CartState => ({
  lines: [],
  customer: null,
  discountType: "rp",
  discountValue: "",
  heldId: null,
});

export type QtyResult = { ok: true; qty: string } | { ok: false; error: string };

/** Terima "2,5" atau "2.5"; tolak nol, minus, lebih dari 3 desimal, dan desimal untuk produk yang tidak mengizinkannya. */
export function parseQty(input: string, allowDecimal: boolean, name = "Produk ini"): QtyResult {
  const s = input.trim().replace(",", ".");
  if (s === "") return { ok: false, error: "Isi jumlahnya." };
  if (!/^\d+(\.\d+)?$/.test(s)) return { ok: false, error: "Jumlah harus berupa angka." };
  const [int = "0", frac = ""] = s.split(".");
  if (frac.length > 3) return { ok: false, error: "Jumlah maksimal 3 angka di belakang koma." };
  if (!allowDecimal && /[1-9]/.test(frac))
    return { ok: false, error: `${name} hanya dapat dijual dalam jumlah bulat.` };
  const normalized =
    frac && /[1-9]/.test(frac)
      ? int.replace(/^0+(?=\d)/, "") + "." + frac.replace(/0+$/, "")
      : int.replace(/^0+(?=\d)/, "");
  if (Number(normalized) <= 0) return { ok: false, error: "Jumlah harus lebih dari 0." };
  return { ok: true, qty: normalized };
}

/** Tambah 1 (atau jumlah tertentu) satuan; hasil dalam string desimal tanpa floating point. */
export function addQty(a: string, b: string): string {
  const m = (v: string) => {
    const [i = "0", f = ""] = v.split(".");
    return Number(i) * 1000 + Number((f + "000").slice(0, 3));
  };
  const t = m(a) + m(b);
  const i = Math.floor(t / 1000);
  const f = String(t % 1000)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return f ? `${i}.${f}` : String(i);
}

export function lineFromProduct(p: Product, qty = "1"): CartLine {
  return {
    productId: p.id,
    name: p.name,
    code: p.code,
    baseUnit: p.unit ?? "",
    allowDecimal: p.allow_decimal,
    stock: p.stock,
    sellUnits: p.sell_units,
    qty,
    unitId: null,
    discount: 0,
    listPrice: p.price,
  };
}

/** Tambahkan produk; produk yang sama menambah jumlah baris yang ada (satu baris per produk). */
export function addProduct(state: CartState, p: Product, qty = "1"): CartState {
  const at = state.lines.findIndex((l) => l.productId === p.id);
  if (at < 0) return { ...state, lines: [...state.lines, lineFromProduct(p, qty)] };
  const lines = state.lines.slice();
  lines[at] = { ...lines[at]!, qty: addQty(lines[at]!.qty, qty) };
  return { ...state, lines };
}

export function updateLine(
  state: CartState,
  productId: number,
  patch: Partial<CartLine>,
): CartState {
  return {
    ...state,
    lines: state.lines.map((l) => (l.productId === productId ? { ...l, ...patch } : l)),
  };
}

export const removeLine = (state: CartState, productId: number): CartState => ({
  ...state,
  lines: state.lines.filter((l) => l.productId !== productId),
});

export function customerFrom(c: Customer): CartCustomer {
  return {
    id: c.id,
    name: c.name,
    priceGroup: c.price_group ?? "umum",
    balance: c.balance,
    creditLimit: c.credit_limit ?? null,
  };
}

/** Isi permintaan ke server untuk menghitung ulang / membayar. Urutan kunci tetap (dipakai untuk tanda tangan Idempotency-Key). */
export function saleItems(state: CartState) {
  return state.lines.map((l) => ({
    product_id: l.productId,
    qty: l.qty,
    ...(l.unitId ? { unit_id: l.unitId } : {}),
    discount: l.discount,
  }));
}

export type PayExtra = {
  method: "cash" | "qris" | "transfer" | "bon";
  received?: number | undefined;
  payment_ref?: string | undefined;
  owner_pin?: string | undefined;
  note?: string | undefined;
};

export function salePayload(state: CartState, extra: PayExtra) {
  const dv = state.discountValue.trim().replace(",", ".");
  return {
    method: extra.method,
    items: saleItems(state),
    ...(state.customer ? { customer_id: state.customer.id } : {}),
    discount_type: state.discountType,
    discount_value: dv === "" ? 0 : dv,
    ...(state.heldId ? { held_id: state.heldId } : {}),
    ...(extra.method === "cash" ? { received: extra.received ?? 0 } : {}),
    ...(extra.payment_ref ? { payment_ref: extra.payment_ref } : {}),
    ...(extra.owner_pin ? { owner_pin: extra.owner_pin } : {}),
    ...(extra.note ? { note: extra.note } : {}),
  };
}

/** Isi permintaan "hitung ulang" (tanpa PIN, tanpa uang diterima). */
export function quotePayload(state: CartState, method: PayExtra["method"] = "cash") {
  const {
    owner_pin: _p,
    received: _r,
    payment_ref: _f,
    note: _n,
    held_id: _h,
    ...rest
  } = salePayload(state, { method }) as Record<string, unknown>;
  void [_p, _r, _f, _n, _h];
  return rest;
}

/** Isi permintaan menahan transaksi. */
export function holdPayload(state: CartState, label: string) {
  const dv = state.discountValue.trim().replace(",", ".");
  return {
    items: saleItems(state),
    ...(state.customer ? { customer_id: state.customer.id } : {}),
    discount_type: state.discountType,
    discount_value: dv === "" ? 0 : dv,
    label,
  };
}

/** Nilai diskon transaksi yang masuk akal sebelum dikirim (server tetap memeriksa). */
export function validDiscountValue(s: string): boolean {
  const v = s.trim().replace(",", ".");
  return v === "" || (/^\d+(\.\d+)?$/.test(v) && Number(v) >= 0);
}
