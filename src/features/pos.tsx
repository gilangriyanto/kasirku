import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Clock3,
  CreditCard,
  ListChecks,
  Lock,
  Minus,
  Package,
  Pause,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { qtyText, rupiah, timeOnly } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Category, Page, Product, SaleResult } from "@/lib/types";
import { Button, Confirm, Field, Heading, Input, Modal, Select, TabsBar } from "./ui";
import {
  addProduct,
  addQty,
  holdPayload,
  parseQty,
  quotePayload,
  removeLine,
  updateLine,
  validDiscountValue,
  type CartLine,
} from "./kasir/cart";
import { useCart } from "./kasir/cart-store";
import { CustomerPicker } from "./kasir/customer-picker";
import { HeldDialog, heldKey } from "./kasir/held-dialog";
import { PaymentDialog } from "./kasir/payment-dialog";
import { Receipt } from "./kasir/receipt";
import { CloseShiftDialog, OpenShift, ShiftSummaryDialog } from "./kasir/shift-panel";
import { useDebounced } from "./kasir/use-debounced";

/** Layar Kasir (POS) tersambung ke API: harga, diskon, PPN, pembulatan, total dan stok SELALU dari server. */
export function POS() {
  const { user, shift, settings, system } = useSession();
  const { cart, setCart, clear } = useCart();
  const qc = useQueryClient();
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState("Semua");
  const [pay, setPay] = useState(false);
  const [held, setHeld] = useState(false);
  const [picker, setPicker] = useState(false);
  const [summary, setSummary] = useState(false);
  const [closing, setClosing] = useState(false);
  const [receipt, setReceipt] = useState<SaleResult | null>(null);
  const [heldWarnings, setHeldWarnings] = useState<string[]>([]);
  const [holding, setHolding] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const needShift = settings.require_shift !== "0" && !shift;

  // ---- katalog (dari server)
  const search = useDebounced(term.trim(), 250);
  const categories = useQuery({
    queryKey: ["categories"],
    queryFn: () => api.get<Category[]>("categories"),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const catId = categories.data?.find((c) => c.name === category)?.id;
  const products = useQuery({
    queryKey: ["pos-products", search, catId ?? 0],
    queryFn: ({ signal }) =>
      api.get<Page<Product>>(
        "products",
        { q: search, category_id: catId, per_page: 30 },
        { signal },
      ),
    placeholderData: keepPreviousData,
    retry: false,
  });

  // ---- hitung ulang di server (sumber angka final)
  const qp = useMemo(() => quotePayload(cart, "cash"), [cart]);
  const debouncedQp = useDebounced(JSON.stringify(qp), 250);
  const quote = useQuery({
    queryKey: ["quote", debouncedQp],
    queryFn: ({ signal }) =>
      api.post<SaleResult>("sales/quote", JSON.parse(debouncedQp), { noIdempotency: true, signal }),
    enabled: cart.lines.length > 0 && !needShift,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 0,
  });
  const stale = quote.isPlaceholderData || debouncedQp !== JSON.stringify(qp);
  const q = cart.lines.length ? quote.data : undefined;
  const heldCount = useQuery({
    queryKey: heldKey,
    queryFn: () => api.get<unknown[]>("held"),
    staleTime: 30_000,
    retry: false,
    enabled: !needShift,
  });

  const add = (p: Product) => {
    setCart((c) => addProduct(c, p));
  };

  const onEnter = async () => {
    const t = term.trim();
    if (!t) return;
    try {
      const page = await api.get<Page<Product>>("products", { q: t, per_page: 5 });
      const exact = page.items.filter(
        (p) => p.barcode === t || p.code.toLowerCase() === t.toLowerCase(),
      );
      const pick =
        exact.length === 1 ? exact[0] : page.items.length === 1 ? page.items[0] : undefined;
      if (pick) {
        add(pick);
        setTerm("");
      } else if (!page.items.length)
        toast.error(
          "Barcode atau kode tidak ditemukan. Periksa angkanya atau cari dengan nama produk.",
        );
      else toast.info("Ada beberapa produk yang cocok. Pilih dari daftar.");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const startPay = () => {
    if (!cart.lines.length) {
      toast.error("Tambahkan produk terlebih dahulu.");
      return;
    }
    if (!validDiscountValue(cart.discountValue)) {
      toast.error("Diskon transaksi tidak valid.");
      return;
    }
    setPay(true);
  };

  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        input.current?.focus();
      }
      if (e.key === "F9") {
        e.preventDefault();
        if (!needShift) startPay();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  });

  const hold = async () => {
    if (!cart.lines.length || holding) return;
    setHolding(true);
    try {
      const created = await api.post<{ id: number }>(
        "held",
        holdPayload(cart, cart.customer?.name ?? ""),
      );
      if (cart.heldId) {
        try {
          await api.post(`held/${cart.heldId}/discard`, {});
        } catch {
          toast.info(
            "Transaksi ini sudah ditahan lagi, tetapi tahanan lama belum terhapus. Hapus manual di daftar tahanan.",
          );
        }
      }
      clear();
      setHeldWarnings([]);
      void qc.invalidateQueries({ queryKey: heldKey });
      toast.success("Transaksi berhasil ditahan (#" + created.id + ").");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setHolding(false);
    }
  };

  if (needShift)
    return (
      <>
        <Heading title="Kasir" description="Buka shift untuk mulai berjualan." />
        <OpenShift />
      </>
    );

  const itemOf = (l: CartLine) => q?.items.find((i) => i.product_id === l.productId);

  return (
    <>
      <Heading
        title="Kasir"
        description="Transaksi cepat, pelanggan senang."
        action={
          <div className="heading-actions">
            {shift && (
              <span className="soft-tag" title="Shift berjalan">
                <Clock3 size={13} /> Shift sejak {timeOnly(shift.opened_at)}
              </span>
            )}
            <Button variant="outline" onClick={() => setSummary(true)}>
              <ListChecks size={16} />
              Transaksi saya
            </Button>
            <Button variant="outline" onClick={() => setHeld(true)}>
              <Pause size={16} />
              Transaksi Ditahan ({heldCount.data?.length ?? 0})
            </Button>
            {shift && (
              <Button variant="outline" onClick={() => setClosing(true)}>
                <Lock size={16} />
                Tutup shift
              </Button>
            )}
          </div>
        }
      />
      {heldWarnings.length > 0 && (
        <div className="panel" role="status" style={{ padding: 12, marginBottom: 12 }}>
          <strong>Periksa perubahan sejak transaksi ini ditahan:</strong>
          <ul>
            {heldWarnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
          <Button variant="outline" size="sm" onClick={() => setHeldWarnings([])}>
            <X size={14} /> Mengerti
          </Button>
        </div>
      )}
      <div className="pos-layout">
        <div className="pos-catalog panel">
          <div className="search-box pos-search">
            <Search size={18} />
            <Input
              ref={input}
              aria-label="Cari produk atau barcode"
              value={term}
              placeholder="Cari nama, kode, atau scan barcode… (F2)"
              onChange={(e) => setTerm(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void onEnter()}
            />
          </div>
          <TabsBar
            tabs={["Semua", ...(categories.data?.map((c) => c.name) ?? [])]}
            active={category}
            onChange={setCategory}
          />
          {products.isError && (
            <p className="form-error" role="alert">
              {errorMessage(products.error)}
            </p>
          )}
          {products.data && !products.data.items.length && (
            <div className="empty">Produk tidak ditemukan.</div>
          )}
          <div className="product-grid">
            {products.data?.items.map((p) => {
              const out = Number(p.stock) <= 0;
              return (
                <button key={p.id} className="product-card" onClick={() => add(p)} disabled={out}>
                  <div className="product-picture">
                    <Package size={34} />
                    <span>{out ? "Habis" : qtyText(p.stock) + (p.unit ? " " + p.unit : "")}</span>
                  </div>
                  <small>{p.category ?? "Tanpa kategori"}</small>
                  <strong>{p.name}</strong>
                  <div>
                    <b>{rupiah(p.price)}</b>
                    <span className="product-add">
                      <Plus size={16} />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
          {products.data && products.data.total > products.data.items.length && (
            <p className="field-hint">
              Menampilkan {products.data.items.length} dari {products.data.total} produk. Ketik nama
              atau scan barcode untuk mempersempit.
            </p>
          )}
        </div>

        <section className="panel cart-panel">
          <div className="panel-heading">
            <h3>
              <ShoppingCart size={19} />
              Keranjang
            </h3>
            <span className="soft-tag">{cart.lines.length} produk</span>
          </div>
          <div className="cart-customer">
            <Field label="Pelanggan">
              <div style={{ display: "flex", gap: 6 }}>
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => setPicker(true)}
                  aria-label="Pilih pelanggan"
                >
                  <UserRound size={15} />
                  {cart.customer ? cart.customer.name : "Umum"}
                  {cart.customer && cart.customer.priceGroup !== "umum"
                    ? " · " + cart.customer.priceGroup
                    : ""}
                </Button>
                {cart.customer && (
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Lepas pelanggan"
                    onClick={() => setCart((c) => ({ ...c, customer: null }))}
                  >
                    <X size={15} />
                  </Button>
                )}
              </div>
            </Field>
          </div>
          <div className="cart-items">
            {!cart.lines.length && (
              <div className="cart-empty">
                <ShoppingCart size={42} />
                <h3>Keranjang masih kosong</h3>
                <p>Klik produk atau scan barcode untuk mulai berjualan.</p>
              </div>
            )}
            {cart.lines.map((l) => {
              const it = itemOf(l);
              return (
                <div className="cart-item" key={l.productId}>
                  <div className="cart-item-name">
                    <div className="product-thumb">
                      <Package size={18} />
                    </div>
                    <div>
                      <strong>{l.name}</strong>
                      <small>
                        {rupiah(it?.unit_price ?? l.listPrice)}
                        {l.baseUnit ? " / " + l.baseUnit : ""}
                        {it?.price_source === "tier" ? " · harga grosir" : ""}
                        {it?.price_source === "group" ? " · diskon grup" : ""}
                      </small>
                    </div>
                    <Confirm
                      title={"Hapus " + l.name + " dari keranjang?"}
                      onConfirm={() => setCart((c) => removeLine(c, l.productId))}
                    >
                      <button aria-label={"Hapus " + l.name}>
                        <Trash2 size={15} />
                      </button>
                    </Confirm>
                  </div>
                  <div className="cart-item-controls">
                    <QtyBox
                      line={l}
                      onChange={(qty) => setCart((c) => updateLine(c, l.productId, { qty }))}
                    />
                    {l.sellUnits.length > 0 ? (
                      <Select
                        label={"Satuan " + l.name}
                        value={l.unitId ? String(l.unitId) : ""}
                        onChange={(v) =>
                          setCart((c) =>
                            updateLine(c, l.productId, { unitId: v ? Number(v) : null }),
                          )
                        }
                        options={[
                          { value: "", label: l.baseUnit || "satuan" },
                          ...l.sellUnits.map((u) => ({
                            value: String(u.id),
                            label: `${u.name} (=${qtyText(u.factor)} ${l.baseUnit})`,
                          })),
                        ]}
                      />
                    ) : (
                      <span>{l.baseUnit}</span>
                    )}
                    <strong style={{ opacity: stale ? 0.5 : 1 }}>
                      {it ? rupiah(it.line_total) : "…"}
                    </strong>
                  </div>
                  <label className="item-discount">
                    Diskon item (Rp)
                    <input
                      aria-label={"Diskon " + l.name}
                      inputMode="numeric"
                      value={l.discount ? String(l.discount) : ""}
                      placeholder="0"
                      onChange={(e) => {
                        const n = e.target.value.replace(/\D/g, "");
                        setCart((c) =>
                          updateLine(c, l.productId, {
                            discount: n === "" ? 0 : Math.min(Number(n), 999_999_999_999),
                          }),
                        );
                      }}
                    />
                  </label>
                </div>
              );
            })}
          </div>
          <div className="cart-bottom">
            <div className="discount-row">
              <span>Diskon transaksi</span>
              <Input
                aria-label="Diskon transaksi"
                inputMode="decimal"
                value={cart.discountValue}
                placeholder="0"
                onChange={(e) =>
                  setCart((c) => ({ ...c, discountValue: e.target.value.replace(/[^\d.,]/g, "") }))
                }
              />
              <Select
                label="Jenis diskon"
                value={cart.discountType === "percent" ? "%" : "Rp"}
                onChange={(v) =>
                  setCart((c) => ({ ...c, discountType: v === "%" ? "percent" : "rp" }))
                }
                options={[
                  { value: "Rp", label: "Rp" },
                  { value: "%", label: "%" },
                ]}
              />
            </div>
            {quote.isError && cart.lines.length > 0 && (
              <p className="form-error" role="alert">
                {errorMessage(quote.error)}
              </p>
            )}
            {q?.needs_pin?.map((n, i) => (
              <p key={i} className="field-hint">
                🔒 {n.message}
              </p>
            ))}
            <div className="total-row">
              <span>Subtotal</span>
              <strong>{q ? rupiah(q.subtotal) : "—"}</strong>
            </div>
            <div className="total-row">
              <span>Diskon</span>
              <span>{q ? "− " + rupiah(q.discount) : "—"}</span>
            </div>
            {q && q.tax > 0 && (
              <div className="total-row">
                <span>PPN {settings.tax_rate ?? ""}%</span>
                <strong>{rupiah(q.tax)}</strong>
              </div>
            )}
            {q && q.rounding !== 0 && (
              <div className="total-row">
                <span>Pembulatan</span>
                <span>{rupiah(q.rounding)}</span>
              </div>
            )}
            <div className="total-pay" style={{ opacity: stale && q ? 0.6 : 1 }}>
              <span>Total Pembayaran</span>
              <strong>{q ? rupiah(q.total) : "Rp 0"}</strong>
            </div>
            <Button
              className="pay-button"
              onClick={startPay}
              disabled={!cart.lines.length || !q || quote.isError || stale || system.ok === false}
            >
              <CreditCard size={18} />
              BAYAR<span>F9</span>
            </Button>
            <Button
              variant="outline"
              className="w-full mt-2"
              disabled={!cart.lines.length || holding}
              onClick={() => void hold()}
            >
              <Pause size={16} />
              {holding ? "Menahan…" : "Tahan Transaksi"}
            </Button>
            {user && cart.lines.length > 0 && (
              <Confirm
                title="Kosongkan keranjang?"
                onConfirm={() => (clear(), setHeldWarnings([]))}
              >
                <Button variant="outline" className="w-full mt-2">
                  <Trash2 size={16} />
                  Kosongkan
                </Button>
              </Confirm>
            )}
          </div>
        </section>
      </div>

      <PaymentDialog
        open={pay}
        onClose={() => setPay(false)}
        cart={cart}
        onPickCustomer={() => setPicker(true)}
        onPaid={(sale) => {
          setPay(false);
          setHeldWarnings([]);
          setReceipt(sale);
          void qc.invalidateQueries({ queryKey: heldKey });
          void qc.invalidateQueries({ queryKey: ["pos-products"] });
          void qc.invalidateQueries({ queryKey: ["shift-summary"] });
          toast.success("Pembayaran berhasil. Transaksi tersimpan.");
        }}
      />
      <CustomerPicker
        open={picker}
        onClose={() => setPicker(false)}
        onPick={(c) => setCart((s) => ({ ...s, customer: c }))}
      />
      <HeldDialog
        open={held}
        onClose={() => setHeld(false)}
        cartHasItems={cart.lines.length > 0}
        onResume={(c, warnings) => {
          setCart(c);
          setHeldWarnings(warnings);
        }}
      />
      <ShiftSummaryDialog open={summary} onClose={() => setSummary(false)} />
      <CloseShiftDialog
        open={closing}
        onClose={() => setClosing(false)}
        cartHasItems={cart.lines.length > 0}
      />
      <Modal title="Pembayaran Berhasil" open={!!receipt} onClose={() => setReceipt(null)}>
        {receipt && (
          <>
            {receipt.warnings.map((w, i) => (
              <p key={i} className="form-error">
                ⚠ {w}
              </p>
            ))}
            <Receipt sale={receipt} settings={settings} />
          </>
        )}
        <div className="modal-actions">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer size={16} />
            Cetak Struk
          </Button>
          <Button onClick={() => setReceipt(null)}>Transaksi Baru</Button>
        </div>
      </Modal>
    </>
  );
}

/** Kotak jumlah: boleh desimal hanya untuk produk yang mengizinkan; salah ketik ditolak dengan pesan jelas. */
function QtyBox({ line, onChange }: { line: CartLine; onChange: (qty: string) => void }) {
  const [text, setText] = useState(line.qty.replace(".", ","));
  const [error, setError] = useState("");
  useEffect(() => {
    setText(line.qty.replace(".", ","));
    setError("");
  }, [line.qty]);
  const commit = () => {
    const r = parseQty(text, line.allowDecimal, line.name);
    if (r.ok) {
      setError("");
      if (r.qty !== line.qty) onChange(r.qty);
      else setText(line.qty.replace(".", ","));
    } else {
      setError(r.error);
    }
  };
  return (
    <div>
      <div className="quantity">
        <button
          aria-label={"Kurangi " + line.name}
          disabled={Number(line.qty) <= 1}
          onClick={() => {
            const dec = Number(line.qty) - 1;
            const r = parseQty(String(Math.max(dec, 1)), line.allowDecimal, line.name);
            if (r.ok) onChange(r.qty);
          }}
        >
          <Minus size={13} />
        </button>
        <input
          inputMode="decimal"
          aria-label={"Jumlah " + line.name}
          aria-invalid={!!error}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
        />
        <button aria-label={"Tambah " + line.name} onClick={() => onChange(addQty(line.qty, "1"))}>
          <Plus size={13} />
        </button>
      </div>
      {error && (
        <small className="form-error" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}
