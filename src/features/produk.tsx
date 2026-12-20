import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import JsBarcode from "jsbarcode";
import {
  Barcode,
  Download,
  Pencil,
  Plus,
  Power,
  Search,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { qtyText, rupiah } from "@/lib/format";
import type { Category, Page, Product } from "@/lib/types";
import { Add, Button, Confirm, Field, Heading, Input, Modal, Select, Status, TabsBar } from "./ui";
import { useDebounced } from "./kasir/use-debounced";
import { DownloadButton, FormError, ServerTable, toMoney, useWrite } from "./ops/kit";

type Unit = { id: number; name: string; active: boolean; products: number };
type CatRow = Category & { active: boolean; products: number };
type FullProduct = Product & { cost?: string; unit_id: number | null; has_history?: boolean };

const PER = 15;

export function Products() {
  const [tab, setTab] = useState("Produk");
  return (
    <>
      <Heading
        title="Produk"
        description="Kelola katalog, harga, kategori, dan satuan produk."
        action={undefined}
      />
      <TabsBar tabs={["Produk", "Kategori", "Satuan"]} active={tab} onChange={setTab} />
      {tab === "Produk" ? (
        <ProductTab />
      ) : (
        <SimpleTab kind={tab === "Kategori" ? "categories" : "units"} label={tab} />
      )}
    </>
  );
}

// ------------------------------------------------------------------ tab Produk

function ProductTab() {
  const qc = useQueryClient();
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState("");
  const [active, setActive] = useState("1");
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<FullProduct | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [selected, setSelected] = useState<Record<number, FullProduct>>({});
  const [labels, setLabels] = useState(false);
  const q = useDebounced(term.trim(), 300);

  const cats = useQuery({
    queryKey: ["categories-all"],
    queryFn: () => api.get<CatRow[]>("categories", { active: "all" }),
    retry: false,
  });
  const query = { q, category_id: category, active, page, per_page: PER };
  const list = useQuery({
    queryKey: ["products-admin", query],
    queryFn: () => api.get<Page<FullProduct>>("products", query),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["products-admin"] });
    void qc.invalidateQueries({ queryKey: ["pos-products"] });
  };
  const setActiveOf = async (p: FullProduct, value: boolean) => {
    try {
      await api.post(`products/${p.id}/active`, { active: value });
      toast.success(
        value
          ? "Produk diaktifkan."
          : "Produk dinonaktifkan: hilang dari kasir, riwayat dan struk lama tetap utuh.",
      );
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <>
      <div className="heading-actions" style={{ marginBottom: 12 }}>
        <Button variant="outline" onClick={() => setImporting(true)}>
          <Upload size={15} />
          Import CSV
        </Button>
        <DownloadButton path="products/export">
          <Download size={15} />
          Export CSV
        </DownloadButton>
        <Add onClick={() => setEdit("new")}>Tambah Produk</Add>
      </div>
      <ServerTable
        headers={[
          "Pilih",
          "Produk",
          "Kategori",
          "Harga Beli",
          "Harga Jual",
          "Stok",
          "Status",
          "Aksi",
        ]}
        total={list.data?.total ?? 0}
        page={page}
        perPage={PER}
        onPage={setPage}
        loading={list.isFetching}
        error={list.isError ? errorMessage(list.error) : ""}
        tools={
          <>
            <div className="search-box">
              <Search size={17} />
              <Input
                aria-label="Cari nama atau kode produk"
                placeholder="Cari nama, kode, atau barcode..."
                value={term}
                onChange={(e) => reset(() => setTerm(e.target.value))}
              />
            </div>
            <Select
              label="Filter kategori produk"
              value={category}
              onChange={(v) => reset(() => setCategory(v))}
              options={[
                { value: "", label: "Semua kategori" },
                ...(cats.data ?? []).map((c) => ({ value: String(c.id), label: c.name })),
              ]}
            />
            <Select
              label="Filter status produk"
              value={active}
              onChange={(v) => reset(() => setActive(v))}
              options={[
                { value: "1", label: "Aktif" },
                { value: "0", label: "Nonaktif" },
                { value: "all", label: "Semua" },
              ]}
            />
            <Button
              variant="outline"
              onClick={() => {
                if (!Object.keys(selected).length)
                  return void toast.error("Pilih produk yang akan dicetak.");
                setLabels(true);
              }}
            >
              <Barcode size={16} />
              Cetak Label Barcode
            </Button>
          </>
        }
        rows={(list.data?.items ?? []).map((p) => {
          const stock = Number(p.stock);
          const min = Number(p.min_stock);
          return {
            key: p.id,
            cells: [
              <input
                type="checkbox"
                aria-label={"Pilih " + p.name}
                checked={!!selected[p.id]}
                onChange={(e) =>
                  setSelected((s) => {
                    const n = { ...s };
                    if (e.target.checked) n[p.id] = p;
                    else delete n[p.id];
                    return n;
                  })
                }
              />,
              <div className="product-table-name">
                <div>
                  <strong>{p.name}</strong>
                  <small className="table-sub">
                    {p.code}
                    {p.barcode ? " · " + p.barcode : ""}
                  </small>
                </div>
              </div>,
              p.category ?? "—",
              p.cost !== undefined ? rupiah(Number(p.cost)) : "—",
              <strong>{rupiah(p.price)}</strong>,
              qtyText(p.stock) + (p.unit ? " " + p.unit : ""),
              !p.active ? (
                <Status tone="danger">Nonaktif</Status>
              ) : stock <= 0 ? (
                <Status tone="danger">Habis</Status>
              ) : min > 0 && stock <= min ? (
                <Status tone="warning">Menipis</Status>
              ) : (
                <Status tone="success">Aman</Status>
              ),
              <div className="row-actions">
                <Button variant="outline" aria-label={"Edit " + p.name} onClick={() => setEdit(p)}>
                  <Pencil size={13} />
                </Button>
                {p.active ? (
                  <Confirm
                    title={"Nonaktifkan " + p.name + "?"}
                    onConfirm={() => void setActiveOf(p, false)}
                  >
                    <Button variant="outline" aria-label={"Nonaktifkan " + p.name}>
                      <Power size={13} />
                    </Button>
                  </Confirm>
                ) : (
                  <Button
                    variant="outline"
                    aria-label={"Aktifkan " + p.name}
                    onClick={() => void setActiveOf(p, true)}
                  >
                    <Power size={13} />
                    Aktifkan
                  </Button>
                )}
              </div>,
            ],
          };
        })}
      />
      {edit && (
        <ProductForm
          product={edit === "new" ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={refresh}
        />
      )}
      {importing && <ImportDialog onClose={() => setImporting(false)} onDone={refresh} />}
      <Modal
        title="Label Barcode"
        description="Pratinjau label; tekan Cetak Label untuk mencetak."
        open={labels}
        onClose={() => setLabels(false)}
      >
        <div className="barcode-labels">
          {Object.values(selected).map((p) => (
            <div className="barcode-label" key={p.id}>
              <strong>{p.name}</strong>
              <BarcodeImage code={p.barcode ?? p.code} />
              {p.barcode ?? p.code}
              <b>{rupiah(p.price)}</b>
            </div>
          ))}
        </div>
        <Button onClick={() => window.print()}>Cetak Label</Button>
      </Modal>
    </>
  );
}

function BarcodeImage({ code }: { code: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const base = { width: 1, height: 38, displayValue: false, margin: 5 };
    try {
      JsBarcode(ref.current, code, {
        ...base,
        format: /^\d{13}$/.test(code) ? "EAN13" : "CODE128",
      });
    } catch {
      JsBarcode(ref.current, code, { ...base, format: "CODE128" });
    }
  }, [code]);
  return <svg ref={ref} role="img" aria-label={"Barcode " + code} className="barcode-svg" />;
}

// ------------------------------------------------------------------ form produk

type TierRow = { min: string; price: string };
type UnitRow = { name: string; factor: string };

function ProductForm({
  product,
  onClose,
  onSaved,
}: {
  product: FullProduct | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const w = useWrite();
  const cats = useQuery({
    queryKey: ["categories-all"],
    queryFn: () => api.get<CatRow[]>("categories", { active: "all" }),
    retry: false,
  });
  const units = useQuery({
    queryKey: ["units-all"],
    queryFn: () => api.get<Unit[]>("units", { active: "all" }),
    retry: false,
  });
  const [f, setF] = useState({
    name: product?.name ?? "",
    code: product?.code ?? "",
    barcode: product?.barcode ?? "",
    category_id: product?.category_id ? String(product.category_id) : "",
    unit_id: product?.unit_id ? String(product.unit_id) : "",
    cost: product?.cost !== undefined ? String(Number(product.cost)) : "",
    price: product ? String(product.price) : "",
    stock: "",
    min_stock: product ? qtyText(product.min_stock).replace(/\./g, "") : "",
    allow_decimal: product?.allow_decimal ?? false,
  });
  const [tiers, setTiers] = useState<TierRow[]>(
    (product?.tiers ?? []).map((t) => ({ min: qtyText(t.min_qty), price: String(t.price) })),
  );
  const [sells, setSells] = useState<UnitRow[]>(
    (product?.sell_units ?? []).map((u) => ({ name: u.name, factor: qtyText(u.factor) })),
  );
  const [local, setLocal] = useState("");
  const set = (k: keyof typeof f, v: string | boolean) => setF((s) => ({ ...s, [k]: v }));
  const num = (s: string) => s.trim().replace(",", ".");

  const genBarcode = async () => {
    try {
      const r = await api.post<{ barcode: string }>("products/barcode", {});
      set("barcode", r.barcode);
    } catch (e) {
      setLocal(errorMessage(e));
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocal("");
    if (!f.name.trim()) return setLocal("Nama produk wajib diisi.");
    if (toMoney(f.price) === null || Number(f.price) <= 0)
      return setLocal("Isi harga jual dengan angka lebih dari 0.");
    if (f.cost.trim() !== "" && !/^\d+([.,]\d{1,2})?$/.test(f.cost.trim()))
      return setLocal("Harga beli harus angka (maksimal 2 angka di belakang koma).");
    for (const t of tiers)
      if (!/^\d+([.,]\d{1,3})?$/.test(t.min.trim()) || toMoney(t.price) === null)
        return setLocal("Harga bertingkat: isi jumlah minimal dan harga dengan angka.");
    for (const u of sells)
      if (!u.name.trim() || !/^\d+([.,]\d{1,3})?$/.test(u.factor.trim()))
        return setLocal("Satuan jual: isi nama dan isi per satuan (konversi) dengan angka.");
    const body = {
      name: f.name.trim(),
      code: f.code.trim(),
      barcode: f.barcode.trim() || null,
      category_id: f.category_id ? Number(f.category_id) : null,
      unit_id: f.unit_id ? Number(f.unit_id) : null,
      cost: num(f.cost) || "0",
      price: Number(f.price.replace(/[.\s]/g, "")),
      allow_decimal: f.allow_decimal,
      min_stock: num(f.min_stock) || "0",
      ...(product ? {} : { stock: num(f.stock) || "0" }),
      tiers: tiers.map((t) => ({
        min_qty: num(t.min),
        price: Number(t.price.replace(/[.\s]/g, "")),
      })),
      sell_units: sells.map((u) => ({ name: u.name.trim(), factor: num(u.factor) })),
    };
    const r = await w.run(product ? `products/${product.id}` : "products", body);
    if (r) {
      toast.success("Produk berhasil disimpan.");
      onSaved();
      onClose();
    }
  };

  return (
    <Modal
      title={product ? "Edit Produk" : "Tambah Produk"}
      description="Isi data produk, harga, dan satuan jualnya."
      open
      onClose={() => !w.busy && onClose()}
    >
      <form onSubmit={submit}>
        <div className="form-grid">
          <Field label="Nama produk">
            <Input
              aria-label="Nama produk"
              value={f.name}
              onChange={(e) => set("name", e.target.value)}
            />
          </Field>
          <Field label="Kode produk (kosong = otomatis)">
            <Input
              aria-label="Kode produk"
              value={f.code}
              onChange={(e) => set("code", e.target.value)}
            />
          </Field>
          <Field label="Barcode">
            <div style={{ display: "flex", gap: 6 }}>
              <Input
                aria-label="Barcode"
                value={f.barcode}
                onChange={(e) => set("barcode", e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => void genBarcode()}
                aria-label="Buat barcode internal"
              >
                <Wand2 size={14} />
                Buat
              </Button>
            </div>
          </Field>
          <Field label="Kategori">
            <Select
              label="Kategori produk"
              value={f.category_id}
              onChange={(v) => set("category_id", v)}
              options={[
                { value: "", label: "Tanpa kategori" },
                ...(cats.data ?? [])
                  .filter((c) => c.active || String(c.id) === f.category_id)
                  .map((c) => ({ value: String(c.id), label: c.name })),
              ]}
            />
          </Field>
          <Field label="Satuan dasar">
            <Select
              label="Satuan dasar"
              value={f.unit_id}
              onChange={(v) => set("unit_id", v)}
              options={[
                { value: "", label: "Tanpa satuan" },
                ...(units.data ?? [])
                  .filter((c) => c.active || String(c.id) === f.unit_id)
                  .map((c) => ({ value: String(c.id), label: c.name })),
              ]}
            />
          </Field>
          <Field label="Harga beli (HPP awal)">
            <Input
              aria-label="Harga beli"
              inputMode="decimal"
              value={f.cost}
              onChange={(e) => set("cost", e.target.value)}
            />
          </Field>
          <Field label="Harga jual eceran">
            <Input
              aria-label="Harga jual"
              inputMode="numeric"
              value={f.price}
              onChange={(e) => set("price", e.target.value)}
            />
          </Field>
          {!product && (
            <Field label="Stok awal">
              <Input
                aria-label="Stok awal"
                inputMode="decimal"
                value={f.stock}
                onChange={(e) => set("stock", e.target.value)}
              />
            </Field>
          )}
          <Field label="Stok minimum">
            <Input
              aria-label="Stok minimum"
              inputMode="decimal"
              value={f.min_stock}
              onChange={(e) => set("min_stock", e.target.value)}
            />
          </Field>
        </div>
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            justifyContent: "flex-start",
            fontSize: 14,
            margin: "10px 0",
          }}
        >
          <input
            type="checkbox"
            aria-label="Boleh dijual desimal"
            checked={f.allow_decimal}
            onChange={(e) => set("allow_decimal", e.target.checked)}
          />
          Boleh dijual desimal (kabel per meter, paku per kg)
        </div>

        <h4 style={{ margin: "12px 0 4px" }}>Harga bertingkat (grosir)</h4>
        {tiers.map((t, i) => (
          <div key={i} style={{ display: "flex", gap: 6, marginBottom: 6 }}>
            <Input
              aria-label={"Minimal jumlah tingkat " + (i + 1)}
              placeholder="Minimal jumlah"
              value={t.min}
              onChange={(e) =>
                setTiers(tiers.map((x, j) => (j === i ? { ...x, min: e.target.value } : x)))
              }
            />
            <Input
              aria-label={"Harga tingkat " + (i + 1)}
              placeholder="Harga per satuan"
              value={t.price}
              onChange={(e) =>
                setTiers(tiers.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))
              }
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={"Hapus tingkat " + (i + 1)}
              onClick={() => setTiers(tiers.filter((_, j) => j !== i))}
            >
              <Trash2 size={14} />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          onClick={() => setTiers([...tiers, { min: "", price: "" }])}
        >
          <Plus size={14} />
          Tambah harga bertingkat
        </Button>

        <h4 style={{ margin: "12px 0 4px" }}>Satuan jual dan konversi</h4>
        {sells.map((u, i) => (
          <div key={i} style={{ display: "flex", gap: 6, marginBottom: 6 }}>
            <Input
              aria-label={"Nama satuan jual " + (i + 1)}
              placeholder="mis. roll, dus"
              value={u.name}
              onChange={(e) =>
                setSells(sells.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
              }
            />
            <Input
              aria-label={"Isi per satuan " + (i + 1)}
              placeholder="isi (satuan dasar)"
              value={u.factor}
              onChange={(e) =>
                setSells(sells.map((x, j) => (j === i ? { ...x, factor: e.target.value } : x)))
              }
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={"Hapus satuan jual " + (i + 1)}
              onClick={() => setSells(sells.filter((_, j) => j !== i))}
            >
              <Trash2 size={14} />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          onClick={() => setSells([...sells, { name: "", factor: "" }])}
        >
          <Plus size={14} />
          Tambah satuan jual
        </Button>
        <p className="field-hint">
          Contoh: 1 roll = 100 (meter). Stok selalu dihitung dalam satuan dasar.
        </p>

        <FormError message={local || w.error} uncertain={!local && w.uncertain} />
        <div className="modal-actions">
          <Button type="button" variant="outline" disabled={w.busy} onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" disabled={w.busy}>
            {w.busy ? "Menyimpan…" : "Simpan Produk"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ impor CSV dua tahap

type Preview = {
  total_rows: number;
  valid: number;
  creates: number;
  updates: number;
  new_categories: string[];
  new_units: string[];
  errors: { row: number; code: string; reason: string }[];
  warnings: (string | { row: number; reason: string })[];
  sample: { row: number; action: string; kode: string; nama: string; harga_jual: string }[];
  confirm_token: string | null;
  committed: boolean;
};

function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [update, setUpdate] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busyPreview, setBusyPreview] = useState(false);
  const [error, setError] = useState("");
  const commit = useWrite();

  const doPreview = async (text: string, upd: boolean) => {
    setBusyPreview(true);
    setError("");
    setPreview(null);
    try {
      setPreview(
        await api.post<Preview>("products/import", {
          csv: text,
          mode: "preview",
          update_existing: upd,
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusyPreview(false);
    }
  };
  const save = async () => {
    if (!preview?.confirm_token) return;
    const r = await commit.run<Preview>("products/import", {
      csv,
      mode: "commit",
      update_existing: update,
      confirm_token: preview.confirm_token,
    });
    if (r) {
      toast.success(`${r.creates} produk baru dan ${r.updates} produk diperbarui.`);
      onDone();
      onClose();
    }
  };
  const warn = (w: Preview["warnings"][number]) =>
    typeof w === "string" ? w : `Baris ${w.row}: ${w.reason}`;

  return (
    <Modal
      title="Impor Produk dari CSV"
      description="Unggah file CSV, periksa pratinjau, lalu simpan."
      open
      onClose={() => !commit.busy && onClose()}
    >
      <p className="field-hint">
        Dua tahap: pratinjau dulu (tidak menyimpan apa pun), lalu simpan. Satu baris salah = tidak
        ada produk yang tersimpan. Gunakan Export CSV sebagai contoh format kolom.
      </p>
      <Field label="File CSV">
        <input
          type="file"
          accept=".csv,text/csv"
          aria-label="File CSV produk"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const text = await file.text();
            setCsv(text);
            setFileName(file.name);
            void doPreview(text, update);
          }}
        />
      </Field>
      <div
        style={{
          display: "flex",
          gap: 8,
          alignItems: "center",
          justifyContent: "flex-start",
          fontSize: 14,
          margin: "10px 0",
        }}
      >
        <input
          type="checkbox"
          aria-label="Perbarui produk yang kodenya sudah ada"
          checked={update}
          onChange={(e) => {
            setUpdate(e.target.checked);
            if (csv) void doPreview(csv, e.target.checked);
          }}
        />
        Perbarui produk yang kodenya sudah ada
      </div>
      {busyPreview && <p>Memeriksa {fileName}…</p>}
      <FormError message={error} />
      {preview && (
        <div aria-live="polite">
          <p>
            <strong>{preview.total_rows}</strong> baris: <strong>{preview.valid}</strong> valid (
            {preview.creates} baru, {preview.updates} diperbarui),{" "}
            <strong
              style={{ color: preview.errors.length ? "var(--destructive, #c00)" : undefined }}
            >
              {preview.errors.length} bermasalah
            </strong>
            .
          </p>
          {(preview.new_categories.length > 0 || preview.new_units.length > 0) && (
            <p className="field-hint">
              Akan dibuat:{" "}
              {preview.new_categories.length ? "kategori " + preview.new_categories.join(", ") : ""}
              {preview.new_categories.length && preview.new_units.length ? "; " : ""}
              {preview.new_units.length ? "satuan " + preview.new_units.join(", ") : ""}.
            </p>
          )}
          {preview.warnings.map((w, i) => (
            <p key={i} className="field-hint">
              ⚠ {warn(w)}
            </p>
          ))}
          {preview.errors.length > 0 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Baris</th>
                    <th>Kode</th>
                    <th>Masalah</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.errors.slice(0, 50).map((x, i) => (
                    <tr key={i}>
                      <td>{x.row}</td>
                      <td>{x.code}</td>
                      <td>{x.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {preview.errors.length === 0 && preview.sample.length > 0 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Baris</th>
                    <th>Aksi</th>
                    <th>Kode</th>
                    <th>Nama</th>
                    <th>Harga jual</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.sample.map((x) => (
                    <tr key={x.row}>
                      <td>{x.row}</td>
                      <td>{x.action}</td>
                      <td>{x.kode}</td>
                      <td>{x.nama}</td>
                      <td>{x.harga_jual}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {preview.errors.length > 0 && (
            <p className="form-error">
              Perbaiki baris di atas pada file CSV, lalu pilih file lagi. Belum ada yang disimpan.
            </p>
          )}
        </div>
      )}
      <FormError message={commit.error} uncertain={commit.uncertain} />
      <div className="modal-actions">
        <Button variant="outline" disabled={commit.busy} onClick={onClose}>
          Batal
        </Button>
        <Button
          disabled={
            commit.busy ||
            !preview ||
            preview.errors.length > 0 ||
            !preview.confirm_token ||
            preview.valid === 0
          }
          onClick={() => void save()}
        >
          {commit.busy ? "Menyimpan…" : preview ? `Simpan ${preview.valid} produk` : "Simpan"}
        </Button>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ tab Kategori / Satuan

function SimpleTab({ kind, label }: { kind: "categories" | "units"; label: string }) {
  const qc = useQueryClient();
  const [term, setTerm] = useState("");
  const [edit, setEdit] = useState<{ id: number | null; name: string } | null>(null);
  const list = useQuery({
    queryKey: [kind + "-all"],
    queryFn: () => api.get<(CatRow | Unit)[]>(kind, { active: "all" }),
    retry: false,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: [kind + "-all"] });
    void qc.invalidateQueries({ queryKey: ["categories"] });
  };
  const rows = (list.data ?? []).filter((r) => r.name.toLowerCase().includes(term.toLowerCase()));
  const act = async (path: string, body: unknown, ok: string) => {
    try {
      await api.post(path, body);
      toast.success(ok);
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <>
      <div className="heading-actions" style={{ marginBottom: 12 }}>
        <Add onClick={() => setEdit({ id: null, name: "" })}>Tambah {label}</Add>
      </div>
      <ServerTable
        headers={["Nama " + label, "Jumlah Produk", "Status", "Aksi"]}
        total={rows.length}
        page={1}
        perPage={Math.max(rows.length, 1)}
        onPage={() => undefined}
        loading={list.isFetching}
        error={list.isError ? errorMessage(list.error) : ""}
        tools={
          <div className="search-box">
            <Search size={17} />
            <Input
              aria-label={"Cari " + label}
              placeholder={"Cari " + label.toLowerCase() + "..."}
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
          </div>
        }
        rows={rows.map((r) => ({
          key: r.id,
          cells: [
            <strong>{r.name}</strong>,
            r.products,
            r.active ? (
              <Status tone="success">Aktif</Status>
            ) : (
              <Status tone="danger">Nonaktif</Status>
            ),
            <div className="row-actions">
              <Button
                variant="outline"
                aria-label={"Edit " + r.name}
                onClick={() => setEdit({ id: r.id, name: r.name })}
              >
                Edit
              </Button>
              <Button
                variant="outline"
                aria-label={(r.active ? "Nonaktifkan " : "Aktifkan ") + r.name}
                onClick={() =>
                  void act(`${kind}/${r.id}/active`, { active: !r.active }, "Status diperbarui.")
                }
              >
                {r.active ? "Nonaktifkan" : "Aktifkan"}
              </Button>
              <Confirm
                title={"Hapus " + r.name + "?"}
                onConfirm={() => void act(`${kind}/${r.id}/delete`, {}, label + " dihapus.")}
              >
                <Button variant="outline" aria-label={"Hapus " + r.name}>
                  Hapus
                </Button>
              </Confirm>
            </div>,
          ],
        }))}
      />
      {edit && (
        <SimpleForm
          kind={kind}
          label={label}
          state={edit}
          onClose={() => setEdit(null)}
          onSaved={refresh}
        />
      )}
    </>
  );
}

function SimpleForm({
  kind,
  label,
  state,
  onClose,
  onSaved,
}: {
  kind: string;
  label: string;
  state: { id: number | null; name: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const w = useWrite();
  const [name, setName] = useState(state.name);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return w.setError("Nama wajib diisi.");
    const r = await w.run(state.id ? `${kind}/${state.id}` : kind, { name: name.trim() });
    if (r) {
      toast.success("Data berhasil disimpan.");
      onSaved();
      onClose();
    }
  };
  return (
    <Modal
      title={(state.id ? "Edit " : "Tambah ") + label}
      description="Nama harus unik."
      open
      onClose={() => !w.busy && onClose()}
    >
      <form onSubmit={submit}>
        <Field label="Nama">
          <Input
            aria-label={"Nama " + label.toLowerCase()}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        </Field>
        <FormError message={w.error} uncertain={w.uncertain} />
        <div className="modal-actions">
          <Button type="button" variant="outline" disabled={w.busy} onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" disabled={w.busy}>
            {w.busy ? "Menyimpan…" : "Simpan"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
