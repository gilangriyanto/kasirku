import { useEffect, useRef, useState } from "react";
import {
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Pause,
  CreditCard,
  Banknote,
  QrCode,
  Check,
  Printer,
  Store,
} from "lucide-react";
import { toast } from "sonner";
import { useDemo } from "./store";
import {
  cartTotal,
  checkout,
  day,
  returnSale,
  rupiah,
  uid,
  today,
  type CartItem,
  type Sale,
} from "@/lib/demo";
import {
  Heading,
  Button,
  Input,
  Field,
  Modal,
  Select,
  TabsBar,
  DataTable,
  Export,
  Print,
  Status,
  Confirm,
  useFilters,
} from "./ui";
export function POS() {
  const { data, setData } = useDemo();
  const user = data.users.find((u) => u.id === data.session) ?? { name: "Kasir", role: "Kasir" };
  const f = useFilters("Semua");
  const [items, setItems] = useState<CartItem[]>([]);
  const [customer, setCustomer] = useState("");
  const [discount, setDiscount] = useState(0);
  const [percent, setPercent] = useState(false);
  const [pay, setPay] = useState(false);
  const [method, setMethod] = useState("Tunai");
  const [received, setReceived] = useState(0);
  const [held, setHeld] = useState(false);
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  let totals = { subtotal: 0, discount: 0, tax: 0, total: 0, cost: 0 };
  try {
    totals = cartTotal(data.products, items, discount, percent, data.settings.tax);
  } catch {
    /* keranjang demo tidak valid: total tetap nol */
  }
  const add = (id: string) => {
    const p = data.products.find((p) => p.id === id)!;
    const existing = items.find((i) => i.productId === id);
    if (p.stock < 1 || (existing?.qty ?? 0) >= p.stock) {
      toast.error("Stok " + p.name + " tidak mencukupi.");
      return;
    }
    setItems((old) =>
      existing
        ? old.map((i) => (i.productId === id ? { ...i, qty: i.qty + 1 } : i))
        : [...old, { productId: id, qty: 1, wholesale: false, discount: 0, returned: 0 }],
    );
  };
  const change = (id: string, values: Partial<CartItem>) =>
    setItems((old) => old.map((i) => (i.productId === id ? { ...i, ...values } : i)));
  const startPay = () => {
    try {
      cartTotal(data.products, items, discount, percent, data.settings.tax);
      if (!items.length) throw new Error("Tambahkan produk terlebih dahulu.");
      setError("");
      setReceived(0);
      setPay(true);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        input.current?.focus();
      }
      if (e.key === "F9") {
        e.preventDefault();
        startPay();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [items, discount, percent, data]);
  const submit = () => {
    try {
      const result = checkout(data, items, customer, method, received, discount, percent);
      setData(result.data);
      setReceipt(result.sale);
      setPay(false);
      setItems([]);
      setDiscount(0);
      setCustomer("");
      toast.success("Pembayaran berhasil. Transaksi tersimpan.");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <>
      <Heading
        title="Kasir"
        description="Transaksi cepat, pelanggan senang."
        action={
          <Button variant="outline" onClick={() => setHeld(true)}>
            <Pause size={16} />
            Transaksi Ditahan ({data.held.length})
          </Button>
        }
      />
      <div className="pos-layout">
        <div className="pos-catalog panel">
          <div className="search-box pos-search">
            <Search size={18} />
            <Input
              ref={input}
              aria-label="Cari produk atau barcode"
              value={f.q ?? ""}
              placeholder="Cari nama, kode, atau scan barcode… (F2)"
              onChange={(e) => f.update({ q: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const p = data.products.find((p) => p.code === (f.q ?? ""));
                  if (p) {
                    add(p.id);
                    f.update({ q: "" });
                  } else toast.error("Barcode tidak ditemukan.");
                }
              }}
            />
          </div>
          <TabsBar
            tabs={["Semua", ...data.categories]}
            active={f.tab}
            onChange={(v) => f.update({ tab: v })}
          />
          <div className="product-grid">
            {data.products
              .filter(
                (p) =>
                  (f.tab === "Semua" || p.category === f.tab) &&
                  (p.name + " " + p.code).toLowerCase().includes((f.q ?? "").toLowerCase()),
              )
              .map((p) => (
                <button
                  key={p.id}
                  className="product-card"
                  onClick={() => add(p.id)}
                  disabled={p.stock === 0}
                >
                  <div className="product-picture">
                    {p.emoji}
                    <span>{p.stock === 0 ? "Habis" : p.stock + " " + p.unit}</span>
                  </div>
                  <small>{p.category}</small>
                  <strong>{p.name}</strong>
                  <div>
                    <b>{rupiah(p.price)}</b>
                    <span className="product-add">
                      <Plus size={16} />
                    </span>
                  </div>
                </button>
              ))}
          </div>
        </div>
        <section className="panel cart-panel">
          <div className="panel-heading">
            <h3>
              <ShoppingCart size={19} />
              Keranjang
            </h3>
            <span className="soft-tag">{items.length} produk</span>
          </div>
          <div className="cart-customer">
            <Field label="Pelanggan">
              <Select
                label="Pelanggan transaksi"
                value={customer}
                onChange={setCustomer}
                options={[
                  { value: "", label: "Umum" },
                  ...data.customers.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            </Field>
          </div>
          <div className="cart-items">
            {!items.length && (
              <div className="cart-empty">
                <ShoppingCart size={42} />
                <h3>Keranjang masih kosong</h3>
                <p>Klik produk atau scan barcode untuk mulai berjualan.</p>
              </div>
            )}
            {items.map((i) => {
              const p = data.products.find((p) => p.id === i.productId)!;
              return (
                <div className="cart-item" key={i.productId}>
                  <div className="cart-item-name">
                    <div className="product-thumb">{p.emoji}</div>
                    <div>
                      <strong>{p.name}</strong>
                      <small>
                        {rupiah(i.wholesale && i.qty >= p.minimum ? p.wholesale : p.price)}
                      </small>
                    </div>
                    <Confirm
                      title={"Hapus " + p.name + " dari keranjang?"}
                      onConfirm={() => {
                        setItems(items.filter((a) => a.productId !== i.productId));
                        toast.success("Produk dihapus dari keranjang.");
                      }}
                    >
                      <button aria-label={"Hapus " + p.name}>
                        <Trash2 size={15} />
                      </button>
                    </Confirm>
                  </div>
                  <div className="cart-item-controls">
                    <div className="quantity">
                      <button
                        aria-label={"Kurangi " + p.name}
                        disabled={i.qty <= 1}
                        onClick={() => change(i.productId, { qty: i.qty - 1 })}
                      >
                        <Minus size={13} />
                      </button>
                      <input
                        type="number"
                        min="1"
                        max={p.stock}
                        aria-label={"Jumlah " + p.name}
                        value={i.qty}
                        onChange={(e) => {
                          const qty = Number(e.target.value);
                          if (qty >= 1 && qty <= p.stock) change(i.productId, { qty });
                        }}
                      />
                      <button
                        aria-label={"Tambah " + p.name}
                        disabled={i.qty >= p.stock}
                        onClick={() => change(i.productId, { qty: i.qty + 1 })}
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                    {user.role === "Pemilik" ? (
                      <select
                        aria-label={"Harga " + p.name}
                        value={i.wholesale ? "grosir" : "eceran"}
                        onChange={(e) =>
                          change(i.productId, { wholesale: e.target.value === "grosir" })
                        }
                      >
                        <option value="eceran">Eceran</option>
                        <option value="grosir">Grosir (min. {p.minimum})</option>
                      </select>
                    ) : (
                      <span>Eceran</span>
                    )}
                    <strong>
                      {rupiah(
                        (i.wholesale && i.qty >= p.minimum ? p.wholesale : p.price) * i.qty -
                          i.discount,
                      )}
                    </strong>
                  </div>
                  {user.role === "Pemilik" && (
                    <label className="item-discount">
                      Diskon item (Rp)
                      <input
                        aria-label={"Diskon " + p.name}
                        type="number"
                        min="0"
                        value={i.discount}
                        onChange={(e) => change(i.productId, { discount: Number(e.target.value) })}
                      />
                    </label>
                  )}
                </div>
              );
            })}
          </div>
          <div className="cart-bottom">
            {user.role === "Pemilik" && (
              <div className="discount-row">
                <span>Diskon transaksi</span>
                <Input
                  aria-label="Diskon transaksi"
                  type="number"
                  min="0"
                  value={discount}
                  onChange={(e) => setDiscount(Number(e.target.value))}
                />
                <Select
                  label="Jenis diskon"
                  value={percent ? "%" : "Rp"}
                  onChange={(v) => setPercent(v === "%")}
                  options={[
                    { value: "Rp", label: "Rp" },
                    { value: "%", label: "%" },
                  ]}
                />
              </div>
            )}
            <div className="total-row">
              <span>Subtotal</span>
              <strong>{rupiah(totals.subtotal)}</strong>
            </div>
            <div className="total-row">
              <span>Diskon</span>
              <span>− {rupiah(totals.discount)}</span>
            </div>
            {data.settings.tax && (
              <div className="total-row">
                <span>PPN 11%</span>
                <strong>{rupiah(totals.tax)}</strong>
              </div>
            )}
            <div className="total-pay">
              <span>Total Pembayaran</span>
              <strong>{rupiah(totals.total)}</strong>
            </div>
            <Button className="pay-button" onClick={startPay}>
              <CreditCard size={18} />
              BAYAR<span>F9</span>
            </Button>
            <Button
              variant="outline"
              className="w-full mt-2"
              disabled={!items.length}
              onClick={() => {
                setData((d) => ({
                  ...d,
                  held: [
                    ...d.held,
                    { id: uid("HOLD"), items, customerId: customer, discount, percent },
                  ],
                }));
                setItems([]);
                setDiscount(0);
                setPercent(false);
                setCustomer("");
                toast.success("Transaksi berhasil ditahan.");
              }}
            >
              <Pause size={16} />
              Tahan Transaksi
            </Button>
          </div>
        </section>
      </div>
      <Modal title="Pembayaran" open={pay} onClose={() => setPay(false)}>
        <div className="payment-total">
          <span>Total pembayaran</span>
          <strong>{rupiah(totals.total)}</strong>
        </div>
        <TabsBar
          tabs={["Tunai", "QRIS", "Transfer", "Bon"]}
          active={method}
          onChange={(v) => {
            setMethod(v);
            setError("");
          }}
        />
        {method === "Tunai" ? (
          <>
            <Field label="Uang diterima">
              <Input
                autoFocus
                aria-label="Uang diterima"
                type="number"
                min="0"
                value={received || ""}
                onChange={(e) => setReceived(Number(e.target.value))}
              />
            </Field>
            <div className="quick-cash">
              {[50000, 100000, totals.total].map((n, i) => (
                <Button key={i} variant="outline" onClick={() => setReceived(n)}>
                  {i === 2 ? "Uang Pas" : rupiah(n)}
                </Button>
              ))}
            </div>
            <div className="total-row">
              <span>Kembalian</span>
              <strong>{rupiah(Math.max(0, received - totals.total))}</strong>
            </div>
          </>
        ) : method === "QRIS" ? (
          <div className="qris-demo">
            <QrCode size={130} />
            <strong>QRIS DEMO — {data.settings.name}</strong>
            <p>Simulasi saja. Jangan transfer uang sungguhan.</p>
          </div>
        ) : method === "Transfer" ? (
          <div className="payment-info">
            <Banknote size={32} />
            <h3>Transfer Bank Demo</h3>
            <p>BCA · 000 123 4567 · Toko Margo</p>
            <p>Konfirmasi setelah pembayaran diterima. Ini simulasi.</p>
          </div>
        ) : (
          <>
            <Field label="Pelanggan wajib untuk bon">
              <Select
                label="Pelanggan bon"
                value={customer}
                onChange={setCustomer}
                options={[
                  { value: "", label: "Pilih pelanggan" },
                  ...data.customers.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            </Field>
            <p>Nominal transaksi ditambahkan ke piutang pelanggan.</p>
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <Button className="pay-button" onClick={submit}>
          <Check size={18} />
          {method === "Bon"
            ? "Simpan Bon"
            : method === "Tunai"
              ? "Selesaikan Pembayaran"
              : "Konfirmasi Lunas"}
        </Button>
      </Modal>
      <Modal title="Transaksi Ditahan" open={held} onClose={() => setHeld(false)}>
        {!data.held.length && <p>Belum ada transaksi yang ditahan.</p>}
        {data.held.map((h) => (
          <div className="held-row" key={h.id}>
            <div>
              <strong>{h.id}</strong>
              <p>{h.items.length} produk</p>
            </div>
            <Button
              disabled={items.length > 0}
              onClick={() => {
                setItems(h.items);
                setCustomer(h.customerId);
                setDiscount(h.discount);
                setPercent(h.percent ?? false);
                setData((d) => ({ ...d, held: d.held.filter((a) => a.id !== h.id) }));
                setHeld(false);
                toast.success("Transaksi dilanjutkan.");
              }}
            >
              Lanjutkan
            </Button>
            <Confirm
              title="Hapus transaksi ditahan?"
              onConfirm={() => {
                setData((d) => ({ ...d, held: d.held.filter((a) => a.id !== h.id) }));
                toast.success("Transaksi ditahan dihapus.");
              }}
            >
              <Button variant="outline" size="icon" aria-label={"Hapus " + h.id}>
                <Trash2 size={16} />
              </Button>
            </Confirm>
          </div>
        ))}
        {items.length > 0 && <p>Kosongkan atau tahan keranjang saat ini sebelum melanjutkan.</p>}
      </Modal>
      <Modal title="Pembayaran Berhasil" open={!!receipt} onClose={() => setReceipt(null)}>
        {receipt && <Receipt sale={receipt} />}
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
export function Receipt({ sale }: { sale: Sale }) {
  const { data } = useDemo();
  return (
    <div className={"thermal-receipt paper-" + data.settings.paper}>
      <div className="receipt-header">
        {data.settings.showLogo &&
          (data.settings.logo ? (
            <img src={data.settings.logo} width="50" height="50" alt="Logo toko" />
          ) : (
            <Store size={26} />
          ))}
        <h3>{data.settings.name}</h3>
        <p>{data.settings.address}</p>
        <p>{data.settings.phone}</p>
      </div>
      <div className="receipt-rule" />
      <p>{sale.id}</p>
      <p>
        {day(sale.date)} ·{" "}
        {new Date(sale.date).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}
      </p>
      <p>Kasir: {sale.cashier}</p>
      <div className="receipt-rule" />
      {sale.items.map((i) => {
        const p = data.products.find((p) => p.id === i.productId);
        const price =
          i.unitPrice ?? (p ? (i.wholesale && i.qty >= p.minimum ? p.wholesale : p.price) : 0);
        return (
          <div key={i.productId}>
            <p>{i.productName ?? p?.name ?? "Produk dihapus"}</p>
            <div className="total-row">
              <span>
                {i.qty} × {rupiah(price)}
              </span>
              <span>{rupiah(price * i.qty - i.discount)}</span>
            </div>
            {i.returned > 0 && <p>Diretur: {i.returned}</p>}
          </div>
        );
      })}
      <div className="receipt-rule" />
      <div className="total-row">
        <span>Diskon</span>
        <span>{rupiah(sale.discount)}</span>
      </div>
      {sale.tax > 0 && (
        <div className="total-row">
          <span>PPN</span>
          <span>{rupiah(sale.tax)}</span>
        </div>
      )}
      <div className="total-row">
        <strong>TOTAL</strong>
        <strong>{rupiah(sale.total - sale.returned)}</strong>
      </div>
      <div className="total-row">
        <span>{sale.method}</span>
        <span>{rupiah(sale.received)}</span>
      </div>
      {sale.method === "Tunai" && (
        <div className="total-row">
          <span>Kembali</span>
          <span>{rupiah(Math.max(0, sale.received - sale.total))}</span>
        </div>
      )}
      <div className="receipt-rule" />
      <p className="receipt-footer">{data.settings.footer}</p>
    </div>
  );
}
export function SaleDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, setData } = useDemo();
  const sale = data.sales.find((s) => s.id === id);
  const [retur, setRetur] = useState(false);
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState(1);
  const [error, setError] = useState("");
  return (
    <Modal
      title="Detail Transaksi"
      open={!!sale}
      onClose={() => {
        onClose();
        setRetur(false);
      }}
    >
      {sale && (
        <>
          <Receipt sale={sale} />
          <div className="modal-actions">
            <Button variant="outline" onClick={() => window.print()}>
              <Printer size={16} />
              Cetak Ulang Struk
            </Button>
            <Button onClick={() => setRetur(!retur)}>Retur Penjualan</Button>
          </div>
          {retur && (
            <div className="return-form">
              <Field label="Produk yang diretur">
                <Select
                  label="Produk retur"
                  value={productId}
                  onChange={setProductId}
                  options={[
                    { value: "", label: "Pilih produk" },
                    ...sale.items
                      .filter((i) => i.qty > i.returned)
                      .map((i) => ({
                        value: i.productId,
                        label:
                          (data.products.find((p) => p.id === i.productId)?.name ?? i.productId) +
                          " (maks. " +
                          (i.qty - i.returned) +
                          ")",
                      })),
                  ]}
                />
              </Field>
              <Field label="Jumlah retur">
                <Input
                  aria-label="Jumlah retur"
                  type="number"
                  min="1"
                  value={qty}
                  onChange={(e) => setQty(Number(e.target.value))}
                />
              </Field>
              {error && <p className="form-error">{error}</p>}
              <Confirm
                title="Konfirmasi retur penjualan?"
                onConfirm={() => {
                  try {
                    setData(returnSale(data, id, productId, qty));
                    setRetur(false);
                    setError("");
                    toast.success("Retur berhasil. Stok dikembalikan.");
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                <Button>Simpan Retur</Button>
              </Confirm>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
export function History() {
  const { data } = useDemo();
  const f = useFilters();
  const [detail, setDetail] = useState("");
  const sales = data.sales.filter(
    (s) =>
      (!f.from || s.date.slice(0, 10) >= f.from) &&
      (!f.until || s.date.slice(0, 10) <= f.until) &&
      (!f.filter || s.method === f.filter) &&
      (!f.cashier || s.cashier === f.cashier),
  );
  return (
    <>
      <Heading
        title="Riwayat Transaksi"
        description="Telusuri setiap transaksi, cetak struk, dan kelola retur."
        action={
          <div className="heading-actions">
            <Export
              rows={sales
                .filter((s) =>
                  (
                    s.id +
                    " " +
                    s.cashier +
                    " " +
                    (data.customers.find((c) => c.id === s.customerId)?.name ?? "Umum")
                  )
                    .toLowerCase()
                    .includes((f.q ?? "").toLowerCase()),
                )
                .map((s) => ({
                  Nomor: s.id,
                  Tanggal: day(s.date),
                  Kasir: s.cashier,
                  Metode: s.method,
                  Total: s.total - s.returned,
                }))}
              name="riwayat-transaksi"
            />
            <Print />
          </div>
        }
      />
      <div className="filter-panel">
        <Field label="Dari tanggal">
          <Input
            aria-label="Dari tanggal"
            type="date"
            value={f.from ?? ""}
            onChange={(e) => f.update({ from: e.target.value })}
          />
        </Field>
        <Field label="Sampai tanggal">
          <Input
            aria-label="Sampai tanggal"
            type="date"
            value={f.until ?? ""}
            onChange={(e) => f.update({ until: e.target.value })}
          />
        </Field>
        <Field label="Metode bayar">
          <Select
            label="Metode bayar"
            value={f.filter ?? ""}
            onChange={(v) => f.update({ filter: v })}
            options={[
              { value: "", label: "Semua metode" },
              ...["Tunai", "QRIS", "Transfer", "Bon"].map((m) => ({ value: m, label: m })),
            ]}
          />
        </Field>
        <Field label="Kasir">
          <Select
            label="Filter kasir"
            value={f.cashier ?? ""}
            onChange={(v) => f.update({ cashier: v })}
            options={[
              { value: "", label: "Semua kasir" },
              ...data.users.map((u) => ({ value: u.name, label: u.name })),
            ]}
          />
        </Field>
      </div>
      <DataTable
        headers={[
          "No. Transaksi",
          "Tanggal",
          "Pelanggan",
          "Kasir",
          "Metode Bayar",
          "Total",
          "Status",
        ]}
        onRow={setDetail}
        rows={sales.map((s) => ({
          key: s.id,
          search:
            s.id +
            " " +
            s.cashier +
            " " +
            (data.customers.find((c) => c.id === s.customerId)?.name ?? "Umum"),
          cells: [
            <strong>{s.id}</strong>,
            day(s.date),
            data.customers.find((c) => c.id === s.customerId)?.name ?? "Umum",
            s.cashier,
            <span className="method-tag">{s.method}</span>,
            <strong>{rupiah(s.total - s.returned)}</strong>,
            <Status tone={s.returned ? "warning" : s.method === "Bon" ? "warning" : "success"}>
              {s.returned ? "Retur" : s.method === "Bon" ? "Bon" : "Lunas"}
            </Status>,
          ],
        }))}
      />
      <SaleDetail id={detail} onClose={() => setDetail("")} />
    </>
  );
}
