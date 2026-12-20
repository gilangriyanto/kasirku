import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { dateTime, METHOD_LABEL, qtyText, rupiah } from "@/lib/format";
import type { Page, Product } from "@/lib/types";
import { Add, Button, Field, Heading, Input, Modal, Select } from "./ui";
import { useDebounced } from "./kasir/use-debounced";
import { FormError, PayStatus, ServerTable, useWrite } from "./ops/kit";

const PER = 15;

type Party = { id: number; name: string; active: boolean };
type PurchaseRow = {
  id: number;
  po_no: string;
  supplier_name: string;
  purchased_at: string;
  status: "paid" | "tempo";
  pay_method: string | null;
  due_date: string | null;
  total: number;
  paid_total: number;
  returned_total: number;
  open: number;
  pay_status: string;
  note: string | null;
  user_name: string | null;
  item_count: number;
};
type PurchaseItem = {
  id: number;
  product_name: string;
  product_code: string;
  qty: string;
  unit_cost: string;
  line_total: number;
  returned_qty: string;
  returned_amount: number;
  buy_unit: string | null;
  buy_factor: string | null;
  buy_qty: string | null;
  buy_unit_cost: string | null;
};
type PurchaseDetail = PurchaseRow & {
  items: PurchaseItem[];
  payments: {
    id: number;
    amount: number;
    method: string;
    paid_at: string;
    user_name: string | null;
  }[];
};

const dueText = (d: string | null) =>
  d
    ? new Date(d + "T00:00:00").toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "—";

export function Purchases() {
  const qc = useQueryClient();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [supplier, setSupplier] = useState("");
  const [status, setStatus] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(false);
  const [detail, setDetail] = useState<number | null>(null);
  const q = useDebounced(term.trim(), 300);
  const suppliers = useQuery({
    queryKey: ["suppliers-all"],
    queryFn: () => api.get<Page<Party>>("suppliers", { active: "all", per_page: 100 }),
    retry: false,
  });
  const query = { from, to, supplier_id: supplier, status, q, page, per_page: PER };
  const list = useQuery({
    queryKey: ["purchases", query],
    queryFn: () => api.get<Page<PurchaseRow>>("purchases", query),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["purchases"] });
    void qc.invalidateQueries({ queryKey: ["purchase"] });
    void qc.invalidateQueries({ queryKey: ["stock-now"] });
    void qc.invalidateQueries({ queryKey: ["products-admin"] });
    void qc.invalidateQueries({ queryKey: ["pos-products"] });
    void qc.invalidateQueries({ queryKey: ["suppliers-all"] });
  };
  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };
  return (
    <>
      <Heading
        title="Pembelian"
        description="Catat barang masuk dari supplier, tunai atau tempo."
        action={<Add onClick={() => setForm(true)}>Catat Pembelian</Add>}
      />
      <ServerTable
        headers={[
          "No. PO",
          "Tanggal",
          "Supplier",
          "Total",
          "Retur",
          "Sisa Hutang",
          "Jatuh Tempo",
          "Status",
        ]}
        total={list.data?.total ?? 0}
        page={page}
        perPage={PER}
        onPage={setPage}
        loading={list.isFetching}
        error={list.isError ? errorMessage(list.error) : ""}
        empty="Belum ada pembelian pada filter ini."
        onRow={(key) => setDetail(Number(key))}
        tools={
          <>
            <div className="search-box">
              <Search size={17} />
              <Input
                aria-label="Cari pembelian"
                placeholder="Cari nomor PO atau supplier..."
                value={term}
                onChange={(e) => reset(() => setTerm(e.target.value))}
              />
            </div>
            <Field label="Dari">
              <Input
                aria-label="Dari tanggal"
                type="date"
                value={from}
                onChange={(e) => reset(() => setFrom(e.target.value))}
              />
            </Field>
            <Field label="Sampai">
              <Input
                aria-label="Sampai tanggal"
                type="date"
                value={to}
                onChange={(e) => reset(() => setTo(e.target.value))}
              />
            </Field>
            <Select
              label="Filter supplier"
              value={supplier}
              onChange={(v) => reset(() => setSupplier(v))}
              options={[
                { value: "", label: "Semua supplier" },
                ...(suppliers.data?.items ?? []).map((s) => ({
                  value: String(s.id),
                  label: s.name,
                })),
              ]}
            />
            <Select
              label="Filter status bayar"
              value={status}
              onChange={(v) => reset(() => setStatus(v))}
              options={[
                { value: "", label: "Semua status" },
                { value: "paid", label: "Lunas (tunai)" },
                { value: "tempo", label: "Tempo" },
              ]}
            />
          </>
        }
        rows={(list.data?.items ?? []).map((p) => ({
          key: p.id,
          cells: [
            <strong>{p.po_no}</strong>,
            dateTime(p.purchased_at),
            p.supplier_name,
            rupiah(p.total),
            p.returned_total ? rupiah(p.returned_total) : "—",
            p.status === "tempo" ? rupiah(p.open) : "—",
            p.status === "tempo" ? dueText(p.due_date) : "—",
            <PayStatus value={p.pay_status} />,
          ],
        }))}
      />
      {form && (
        <PurchaseForm
          suppliers={(suppliers.data?.items ?? []).filter((s) => s.active)}
          onClose={() => setForm(false)}
          onSaved={refresh}
        />
      )}
      {detail !== null && (
        <PurchaseDialog id={detail} onClose={() => setDetail(null)} onChanged={refresh} />
      )}
    </>
  );
}

// ------------------------------------------------------------------ form

type BuyProduct = Product & { unit: string | null };
type Line = { product: BuyProduct | null; term: string; unitId: string; qty: string; cost: string };
const emptyLine = (): Line => ({ product: null, term: "", unitId: "", qty: "", cost: "" });

function LineEditor({
  index,
  line,
  onChange,
  onRemove,
}: {
  index: number;
  line: Line;
  onChange: (l: Line) => void;
  onRemove: () => void;
}) {
  const q = useDebounced(line.term.trim(), 250);
  const found = useQuery({
    queryKey: ["buy-find", q],
    queryFn: () => api.get<Page<BuyProduct>>("products", { q, active: "1", per_page: 15 }),
    enabled: !line.product && q.length > 0,
    retry: false,
  });
  const n = index + 1;
  if (!line.product) {
    return (
      <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
        <Input
          aria-label={"Cari produk baris " + n}
          placeholder="Ketik nama atau kode produk..."
          value={line.term}
          onChange={(e) => onChange({ ...line, term: e.target.value })}
          style={{ flex: 2, minWidth: 200 }}
        />
        <select
          aria-label={"Produk baris " + n}
          style={{ flex: 2, minWidth: 200 }}
          value=""
          onChange={(e) => {
            const p = found.data?.items.find((x) => String(x.id) === e.target.value);
            if (p) onChange({ ...line, product: p, unitId: "" });
          }}
        >
          <option value="">{q ? "Pilih hasil pencarian" : "Cari dulu"}</option>
          {(found.data?.items ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.code})
            </option>
          ))}
        </select>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={"Hapus baris " + n}
          onClick={onRemove}
        >
          <Trash2 size={14} />
        </Button>
      </div>
    );
  }
  const p = line.product;
  const unitName = line.unitId
    ? (p.sell_units.find((u) => String(u.id) === line.unitId)?.name ?? "")
    : (p.unit ?? "satuan dasar");
  return (
    <div
      style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap", alignItems: "center" }}
    >
      <div style={{ flex: 2, minWidth: 180 }}>
        <strong>{p.name}</strong>
        <small className="table-sub">
          {p.code} · stok {qtyText(p.stock)} {p.unit ?? ""}
        </small>
      </div>
      <select
        aria-label={"Satuan beli baris " + n}
        value={line.unitId}
        onChange={(e) => onChange({ ...line, unitId: e.target.value })}
      >
        <option value="">{p.unit ?? "Satuan dasar"} (dasar)</option>
        {p.sell_units.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name} (isi {qtyText(u.factor)})
          </option>
        ))}
      </select>
      <Input
        aria-label={"Jumlah baris " + n}
        placeholder={"Jumlah (" + unitName + ")"}
        inputMode="decimal"
        style={{ width: 110 }}
        value={line.qty}
        onChange={(e) => onChange({ ...line, qty: e.target.value })}
      />
      <Input
        aria-label={"Harga beli baris " + n}
        placeholder={"Harga per " + unitName}
        inputMode="decimal"
        style={{ width: 140 }}
        value={line.cost}
        onChange={(e) => onChange({ ...line, cost: e.target.value })}
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={"Hapus baris " + n}
        onClick={onRemove}
      >
        <Trash2 size={14} />
      </Button>
    </div>
  );
}

function PurchaseForm({
  suppliers,
  onClose,
  onSaved,
}: {
  suppliers: Party[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const w = useWrite();
  const [supplier, setSupplier] = useState("");
  const [status, setStatus] = useState<"paid" | "tempo">("paid");
  const [method, setMethod] = useState("cash");
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [local, setLocal] = useState("");
  const preview = lines.reduce((s, l) => {
    const qn = Number(l.qty.replace(",", "."));
    const cn = Number(l.cost.replace(",", "."));
    return s + (Number.isFinite(qn) && Number.isFinite(cn) ? Math.round(qn * cn) : 0);
  }, 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocal("");
    if (!supplier) return setLocal("Pilih supplier terlebih dahulu.");
    const filled = lines.filter((l) => l.product);
    if (!filled.length) return setLocal("Tambahkan minimal satu produk yang dibeli.");
    if (lines.some((l) => !l.product))
      return setLocal("Ada baris yang belum memilih produk. Pilih produknya atau hapus barisnya.");
    for (const l of filled) {
      if (!/^\d+([.,]\d{1,3})?$/.test(l.qty.trim()) || Number(l.qty.replace(",", ".")) <= 0)
        return setLocal(`Isi jumlah untuk ${l.product!.name} dengan angka lebih dari 0.`);
      if (!/^\d+([.,]\d{1,2})?$/.test(l.cost.trim()))
        return setLocal(`Isi harga beli untuk ${l.product!.name} dengan angka (contoh 52000).`);
    }
    if (status === "tempo" && !/^\d{4}-\d{2}-\d{2}$/.test(due))
      return setLocal("Pembelian tempo wajib punya tanggal jatuh tempo.");
    const body = {
      supplier_id: Number(supplier),
      status,
      ...(status === "tempo" ? { due_date: due } : { pay_method: method }),
      note: note.trim(),
      items: filled.map((l) => ({
        product_id: l.product!.id,
        qty: l.qty.trim().replace(",", "."),
        unit_cost: l.cost.trim().replace(",", "."),
        ...(l.unitId ? { unit_id: Number(l.unitId) } : {}),
      })),
    };
    const r = await w.run("purchases", body);
    if (r) {
      toast.success("Pembelian dicatat. Stok dan harga beli sudah diperbarui.");
      onSaved();
      onClose();
    }
  };

  return (
    <Modal
      title="Catat Pembelian"
      description="Barang masuk dari supplier. Stok dan harga beli rata-rata diperbarui otomatis."
      wide
      open
      onClose={() => !w.busy && onClose()}
    >
      <form onSubmit={submit}>
        <div className="form-grid">
          <Field label="Supplier">
            <Select
              label="Supplier"
              value={supplier}
              onChange={setSupplier}
              options={[
                { value: "", label: "Pilih supplier" },
                ...suppliers.map((s) => ({ value: String(s.id), label: s.name })),
              ]}
            />
          </Field>
          <Field label="Pembayaran">
            <Select
              label="Pembayaran"
              value={status}
              onChange={(v) => setStatus(v as "paid" | "tempo")}
              options={[
                { value: "paid", label: "Lunas sekarang" },
                { value: "tempo", label: "Tempo (hutang ke supplier)" },
              ]}
            />
          </Field>
          {status === "paid" ? (
            <Field label="Metode bayar">
              <Select
                label="Metode bayar"
                value={method}
                onChange={setMethod}
                options={[
                  { value: "cash", label: "Tunai (dicatat di kas)" },
                  { value: "transfer", label: "Transfer" },
                  { value: "qris", label: "QRIS" },
                ]}
              />
            </Field>
          ) : (
            <Field label="Jatuh tempo">
              <Input
                aria-label="Tanggal jatuh tempo"
                type="date"
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </Field>
          )}
          <Field label="Catatan">
            <Input
              aria-label="Catatan pembelian"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
        </div>
        <h4 style={{ margin: "8px 0" }}>Barang yang dibeli</h4>
        {lines.map((l, i) => (
          <LineEditor
            key={i}
            index={i}
            line={l}
            onChange={(nl) => setLines(lines.map((x, j) => (j === i ? nl : x)))}
            onRemove={() =>
              setLines(lines.length > 1 ? lines.filter((_, j) => j !== i) : [emptyLine()])
            }
          />
        ))}
        <Button type="button" variant="outline" onClick={() => setLines([...lines, emptyLine()])}>
          <Plus size={14} />
          Tambah baris
        </Button>
        <p className="field-hint">
          Perkiraan total: {rupiah(preview)} (angka resmi dihitung server saat disimpan).
        </p>
        <FormError message={local || w.error} uncertain={!local && w.uncertain} />
        <div className="modal-actions">
          <Button type="button" variant="outline" disabled={w.busy} onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" disabled={w.busy}>
            {w.busy ? "Menyimpan…" : "Simpan Pembelian"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ detail + retur

function PurchaseDialog({
  id,
  onClose,
  onChanged,
}: {
  id: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const detail = useQuery({
    queryKey: ["purchase", id],
    queryFn: () => api.get<PurchaseDetail>(`purchases/${id}`),
    retry: false,
  });
  const [ret, setRet] = useState<PurchaseItem | null>(null);
  const d = detail.data;
  return (
    <Modal
      title={d ? "Pembelian " + d.po_no : "Pembelian"}
      description="Rincian barang, pembayaran, dan retur."
      wide
      open
      onClose={onClose}
    >
      {detail.isError && <FormError message={errorMessage(detail.error)} />}
      {d && (
        <>
          <p>
            <strong>{d.supplier_name}</strong> · {dateTime(d.purchased_at)} · oleh{" "}
            {d.user_name ?? "—"} <PayStatus value={d.pay_status} />
          </p>
          <p className="field-hint">
            Total {rupiah(d.total)}
            {d.returned_total ? ` · retur ${rupiah(d.returned_total)}` : ""}
            {d.status === "tempo"
              ? ` · terbayar ${rupiah(d.paid_total)} · sisa hutang ${rupiah(d.open)} · jatuh tempo ${dueText(d.due_date)}`
              : ` · dibayar ${METHOD_LABEL[d.pay_method ?? "cash"] ?? d.pay_method}`}
          </p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Produk</th>
                  <th>Dibeli</th>
                  <th>Harga</th>
                  <th>Subtotal</th>
                  <th>Diretur</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((it) => {
                  const left = Number(it.qty) - Number(it.returned_qty);
                  return (
                    <tr key={it.id}>
                      <td>
                        <strong>{it.product_name}</strong>
                        <small className="table-sub">{it.product_code}</small>
                      </td>
                      <td className="nowrap">
                        {it.buy_unit
                          ? `${qtyText(it.buy_qty ?? "0")} ${it.buy_unit} (${qtyText(it.qty)})`
                          : qtyText(it.qty)}
                      </td>
                      <td className="nowrap">{rupiah(Number(it.buy_unit_cost ?? it.unit_cost))}</td>
                      <td className="nowrap">{rupiah(it.line_total)}</td>
                      <td className="nowrap">
                        {Number(it.returned_qty) > 0
                          ? `${qtyText(it.returned_qty)} (${rupiah(it.returned_amount)})`
                          : "—"}
                      </td>
                      <td>
                        {left > 0 && (
                          <Button
                            variant="outline"
                            aria-label={"Retur " + it.product_name}
                            onClick={() => setRet(it)}
                          >
                            Retur
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {d.payments.length > 0 && (
            <>
              <h4 style={{ margin: "12px 0 4px" }}>Pembayaran</h4>
              {d.payments.map((p) => (
                <p key={p.id} className="field-hint">
                  {dateTime(p.paid_at)} · {rupiah(p.amount)} · {METHOD_LABEL[p.method] ?? p.method}
                </p>
              ))}
            </>
          )}
        </>
      )}
      <div className="modal-actions">
        <Button variant="outline" onClick={onClose}>
          Tutup
        </Button>
      </div>
      {ret && (
        <ReturnDialog
          item={ret}
          onClose={() => setRet(null)}
          onDone={() => {
            setRet(null);
            void detail.refetch();
            onChanged();
          }}
        />
      )}
    </Modal>
  );
}

function ReturnDialog({
  item,
  onClose,
  onDone,
}: {
  item: PurchaseItem;
  onClose: () => void;
  onDone: () => void;
}) {
  const w = useWrite();
  const [qty, setQty] = useState("");
  const [local, setLocal] = useState("");
  const inBuy = item.buy_unit !== null;
  const unit = inBuy ? item.buy_unit! : "satuan dasar";
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocal("");
    const n = qty.trim().replace(",", ".");
    if (!/^\d+(\.\d{1,3})?$/.test(n) || Number(n) <= 0)
      return setLocal("Isi jumlah retur dengan angka lebih dari 0.");
    const r = await w.run<{ amount: number; debt_reduction: number; cash_in: number }>(
      `purchases/items/${item.id}/return`,
      { qty: n, ...(inBuy ? { unit: "buy" } : {}) },
    );
    if (r) {
      toast.success(
        `Retur dicatat: ${rupiah(r.amount)} (mengurangi hutang ${rupiah(r.debt_reduction)}, uang kembali ${rupiah(r.cash_in)}).`,
      );
      onDone();
    }
  };
  return (
    <Modal
      title={"Retur " + item.product_name}
      description="Barang dikembalikan ke supplier; stok berkurang."
      open
      onClose={() => !w.busy && onClose()}
    >
      <form onSubmit={submit}>
        <Field label={"Jumlah retur (" + unit + ")"}>
          <Input
            aria-label="Jumlah retur pembelian"
            inputMode="decimal"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            autoFocus
          />
        </Field>
        <FormError message={local || w.error} uncertain={!local && w.uncertain} />
        <div className="modal-actions">
          <Button type="button" variant="outline" disabled={w.busy} onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" disabled={w.busy}>
            {w.busy ? "Menyimpan…" : "Simpan Retur"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
