import { useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { useDemo } from "./store";
import { day, rupiah } from "@/lib/demo";
import { makePurchases, returnPurchase } from "@/lib/operations";
import {
  Heading,
  Add,
  Button,
  Input,
  Field,
  Modal,
  Select,
  DataTable,
  Export,
  Confirm,
  Status,
  useFilters,
} from "./ui";
export function Purchases() {
  const { data, setData } = useDemo();
  const f = useFilters();
  const [open, setOpen] = useState(false);
  const [supplier, setSupplier] = useState("");
  const [lines, setLines] = useState([{ productId: "", qty: 1, cost: 0 }]);
  const [status, setStatus] = useState("Lunas");
  const [due, setDue] = useState("");
  const [detail, setDetail] = useState("");
  const [retur, setRetur] = useState(false);
  const [qty, setQty] = useState(1);
  const [error, setError] = useState("");
  const purchase = data.purchases.find((p) => p.id === detail);
  const total = lines.reduce((n, l) => n + l.qty * l.cost, 0);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setData(makePurchases(data, lines, supplier, status, due));
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    setOpen(false);
    toast.success("Pembelian disimpan. Stok dan harga beli diperbarui.");
  };
  return (
    <>
      <Heading
        title="Pembelian / Barang Masuk"
        description="Catat barang masuk dan kelola pembelian dari supplier."
        action={
          <div className="heading-actions">
            <Export
              rows={data.purchases
                .filter((p) =>
                  (
                    p.id +
                    " " +
                    data.suppliers.find((s) => s.id === p.supplierId)?.name +
                    " " +
                    data.products.find((a) => a.id === p.productId)?.name
                  )
                    .toLowerCase()
                    .includes((f.q ?? "").toLowerCase()),
                )
                .map((p) => ({
                  Nomor: p.id,
                  Tanggal: day(p.date),
                  Supplier: data.suppliers.find((s) => s.id === p.supplierId)?.name,
                  Produk: data.products.find((a) => a.id === p.productId)?.name,
                  Jumlah: p.qty,
                  Total: p.total,
                  Status: p.status,
                }))}
              name="pembelian"
            />
            <Add
              onClick={() => {
                setOpen(true);
                setError("");
                setLines([{ productId: "", qty: 1, cost: 0 }]);
              }}
            >
              Buat Pembelian
            </Add>
          </div>
        }
      />
      <DataTable
        headers={["No. Pembelian", "Tanggal", "Supplier", "Produk", "Qty", "Total", "Pembayaran"]}
        onRow={(id) => {
          setDetail(id);
          setRetur(false);
          setError("");
        }}
        rows={data.purchases.map((p) => ({
          key: p.id,
          search:
            p.id +
            " " +
            data.suppliers.find((s) => s.id === p.supplierId)?.name +
            " " +
            data.products.find((a) => a.id === p.productId)?.name,
          cells: [
            <strong>{p.id}</strong>,
            day(p.date),
            data.suppliers.find((s) => s.id === p.supplierId)?.name ?? "Supplier",
            data.products.find((a) => a.id === p.productId)?.name ?? "Produk",
            p.qty - p.returned,
            rupiah(p.total - p.returned * p.cost),
            <Status tone={p.status === "Tempo" ? "warning" : "success"}>{p.status}</Status>,
          ],
        }))}
      />
      <Modal title="Buat Pembelian" open={open} onClose={() => setOpen(false)}>
        <form onSubmit={save}>
          <Field label="Supplier">
            <Select
              label="Supplier pembelian"
              value={supplier}
              onChange={setSupplier}
              options={[
                { value: "", label: "Pilih supplier" },
                ...data.suppliers.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </Field>
          {lines.map((l, i) => (
            <div className="purchase-line" key={i}>
              <Field label="Produk">
                <Select
                  label={"Produk pembelian " + (i + 1)}
                  value={l.productId}
                  onChange={(v) =>
                    setLines(
                      lines.map((a, j) =>
                        j === i
                          ? {
                              ...a,
                              productId: v,
                              cost: data.products.find((p) => p.id === v)?.cost ?? 0,
                            }
                          : a,
                      ),
                    )
                  }
                  options={[
                    { value: "", label: "Pilih produk" },
                    ...data.products.map((p) => ({ value: p.id, label: p.name })),
                  ]}
                />
              </Field>
              <Field label="Qty">
                <Input
                  aria-label={"Qty pembelian " + (i + 1)}
                  type="number"
                  min="1"
                  value={l.qty}
                  onChange={(e) =>
                    setLines(
                      lines.map((a, j) => (j === i ? { ...a, qty: Number(e.target.value) } : a)),
                    )
                  }
                />
              </Field>
              <Field label="Harga beli">
                <Input
                  aria-label={"Harga beli pembelian " + (i + 1)}
                  type="number"
                  min="0"
                  value={l.cost}
                  onChange={(e) =>
                    setLines(
                      lines.map((a, j) => (j === i ? { ...a, cost: Number(e.target.value) } : a)),
                    )
                  }
                />
              </Field>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={"Hapus baris " + (i + 1)}
                disabled={lines.length === 1}
                onClick={() => setLines(lines.filter((_, j) => j !== i))}
              >
                <Trash2 size={15} />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            onClick={() => setLines([...lines, { productId: "", qty: 1, cost: 0 }])}
          >
            <Plus size={15} />
            Tambah Produk
          </Button>
          <div className="form-grid mt-4">
            <Field label="Status pembayaran">
              <Select
                label="Status bayar pembelian"
                value={status}
                onChange={setStatus}
                options={[
                  { value: "Lunas", label: "Lunas" },
                  { value: "Tempo", label: "Tempo" },
                ]}
              />
            </Field>
            {status === "Tempo" && (
              <Field label="Jatuh tempo">
                <Input
                  aria-label="Jatuh tempo pembelian"
                  type="date"
                  value={due}
                  onChange={(e) => setDue(e.target.value)}
                />
              </Field>
            )}
          </div>
          <div className="total-pay">
            <span>Total Pembelian</span>
            <strong>{rupiah(total)}</strong>
          </div>
          {error && <p className="form-error">{error}</p>}
          <div className="modal-actions">
            <Button variant="outline" type="button" onClick={() => setOpen(false)}>
              Batal
            </Button>
            <Button>Simpan Pembelian</Button>
          </div>
        </form>
      </Modal>
      <Modal title="Detail Pembelian" open={!!purchase} onClose={() => setDetail("")}>
        {purchase && (
          <>
            <h3>{purchase.id}</h3>
            <p>
              {day(purchase.date)} ·{" "}
              {data.suppliers.find((s) => s.id === purchase.supplierId)?.name}
            </p>
            <div className="detail-amount">
              <span>{data.products.find((p) => p.id === purchase.productId)?.name}</span>
              <strong>{rupiah(purchase.total - purchase.returned * purchase.cost)}</strong>
              <p>
                {purchase.qty} produk · Diretur {purchase.returned} · {purchase.status}
              </p>
            </div>
            <div className="modal-actions">
              <Button variant="outline" onClick={() => window.print()}>
                Cetak
              </Button>
              <Button onClick={() => setRetur(!retur)}>Retur Pembelian</Button>
            </div>
            {retur && (
              <>
                <Field label="Jumlah retur">
                  <Input
                    aria-label="Jumlah retur pembelian"
                    type="number"
                    min="1"
                    value={qty}
                    onChange={(e) => setQty(Number(e.target.value))}
                  />
                </Field>
                {error && <p className="form-error">{error}</p>}
                <Confirm
                  title="Konfirmasi retur pembelian?"
                  onConfirm={() => {
                    try {
                      setData(returnPurchase(data, detail, qty));
                    } catch (e) {
                      setError((e as Error).message);
                      return;
                    }
                    setRetur(false);
                    toast.success("Retur pembelian tercatat. Stok dan hutang disesuaikan.");
                  }}
                >
                  <Button>Simpan Retur</Button>
                </Confirm>
              </>
            )}
          </>
        )}
      </Modal>
    </>
  );
}
