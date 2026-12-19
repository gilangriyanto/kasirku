import { useEffect, useRef, useState } from "react";
import { Barcode, Upload, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import JsBarcode from "jsbarcode";
import { useDemo } from "./store";
import { rupiah, uid, parseCSV, type Product } from "@/lib/demo";
import {
  Heading,
  Add,
  Button,
  Input,
  Field,
  Modal,
  Select,
  TabsBar,
  DataTable,
  Export,
  Confirm,
  Status,
  useFilters,
} from "./ui";
export function Products() {
  const { data, setData } = useDemo();
  const f = useFilters("Produk");
  const [edit, setEdit] = useState<Product | null>(null);
  const [labels, setLabels] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const [term, setTerm] = useState("");
  const [termEdit, setTermEdit] = useState("");
  const [newTerm, setNewTerm] = useState("");
  const openNew = () => {
    setError("");
    setEdit({
      id: "",
      code: "",
      name: "",
      category: data.categories[0] ?? "Sembako",
      unit: data.units[0] ?? "Pcs",
      cost: 0,
      price: 0,
      wholesale: 0,
      minimum: 6,
      stock: 0,
      low: 10,
      emoji: "📦",
    });
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    if (!edit.name.trim() || !edit.code.trim()) {
      setError("Nama dan kode produk wajib diisi.");
      return;
    }
    if (data.products.some((p) => p.code === edit.code && p.id !== edit.id)) {
      setError("Kode/barcode sudah digunakan.");
      return;
    }
    if (
      [edit.cost, edit.price, edit.wholesale, edit.stock, edit.low].some(
        (n) => !Number.isFinite(n) || n < 0,
      ) ||
      !Number.isInteger(edit.stock) ||
      edit.minimum < 1
    ) {
      setError("Harga dan stok tidak boleh minus; stok harus bilangan bulat.");
      return;
    }
    const original = data.products.find((p) => p.id === edit.id);
    const saved = { ...edit, id: edit.id || uid("P") };
    const change = edit.stock - (original?.stock ?? 0);
    setData((d) => ({
      ...d,
      products: edit.id
        ? d.products.map((p) => (p.id === edit.id ? saved : p))
        : [...d.products, saved],
      movements: change
        ? [
            {
              id: uid("M"),
              date: new Date().toISOString(),
              productId: saved.id,
              qty: change,
              type: "Penyesuaian Manual",
              note: original ? "Koreksi stok melalui produk" : "Stok awal produk",
            },
            ...d.movements,
          ]
        : d.movements,
    }));
    setEdit(null);
    toast.success("Produk berhasil disimpan.");
  };
  const importFile = async (file: File) => {
    try {
      const rows = parseCSV(await file.text());
      if (!rows.length) throw new Error("File CSV kosong.");
      const products = rows.map((r, i): Product => {
        const name = r["Nama"] ?? r["name"] ?? "";
        const code = r["Kode"] ?? r["code"] ?? "";
        const price = Number(r["Harga Eceran"] ?? r["price"] ?? 0);
        const stock = Number(r["Stok"] ?? r["stock"] ?? 0);
        if (
          !name ||
          !code ||
          !Number.isFinite(price) ||
          price < 0 ||
          !Number.isInteger(stock) ||
          stock < 0
        )
          throw new Error("Baris " + (i + 2) + ": nama/kode wajib, harga dan stok harus valid.");
        return {
          id: uid("P"),
          name,
          code,
          category: r["Kategori"] ?? "Lainnya",
          unit: r["Satuan"] ?? "Pcs",
          cost: Number(r["Harga Beli"] ?? 0),
          price,
          wholesale: Number(r["Harga Grosir"] ?? price),
          minimum: 6,
          stock,
          low: 10,
          emoji: "📦",
        };
      });
      if (
        products.some(
          (p, i) =>
            data.products.some((a) => a.code === p.code) ||
            products.some((a, j) => j !== i && a.code === p.code),
        )
      )
        throw new Error("Ada kode/barcode duplikat. Periksa file CSV.");
      if (
        products.some(
          (p) =>
            !Number.isFinite(p.cost) ||
            p.cost < 0 ||
            !Number.isFinite(p.wholesale) ||
            p.wholesale < 0,
        )
      )
        throw new Error("Harga beli/grosir harus angka positif.");
      setData((d) => ({
        ...d,
        products: [...d.products, ...products],
        categories: [...new Set([...d.categories, ...products.map((p) => p.category)])],
        units: [...new Set([...d.units, ...products.map((p) => p.unit)])],
      }));
      toast.success(products.length + " produk berhasil diimpor.");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const exportRows = data.products
    .filter(
      (p) =>
        (p.name + " " + p.code).toLowerCase().includes((f.q ?? "").toLowerCase()) &&
        (!f.filter || p.category === f.filter),
    )
    .map((p) => ({
      Kode: p.code,
      Nama: p.name,
      Kategori: p.category,
      Satuan: p.unit,
      "Harga Beli": p.cost,
      "Harga Eceran": p.price,
      "Harga Grosir": p.wholesale,
      Stok: p.stock,
    }));
  const list = f.tab === "Kategori" ? data.categories : data.units;
  const updateTerm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTerm.trim()) {
      toast.error("Nama wajib diisi.");
      return;
    }
    if (list.includes(newTerm) && newTerm !== termEdit) {
      toast.error("Nama sudah ada.");
      return;
    }
    const kind = f.tab === "Kategori" ? "categories" : "units";
    setData((d) => ({
      ...d,
      [kind]: termEdit ? d[kind].map((v) => (v === termEdit ? newTerm : v)) : [...d[kind], newTerm],
      products: termEdit
        ? d.products.map((p) =>
            f.tab === "Kategori" && p.category === termEdit
              ? { ...p, category: newTerm }
              : f.tab === "Satuan" && p.unit === termEdit
                ? { ...p, unit: newTerm }
                : p,
          )
        : d.products,
    }));
    setTerm("");
    toast.success("Data berhasil disimpan.");
  };
  return (
    <>
      <Heading
        title="Produk"
        description="Kelola katalog, harga, kategori, dan satuan produk."
        action={
          <div className="heading-actions">
            {f.tab === "Produk" ? (
              <>
                <input
                  className="hidden"
                  ref={file}
                  type="file"
                  accept=".csv"
                  onChange={(e) => {
                    const picked = e.target.files?.[0];
                    if (picked) importFile(picked);
                    e.target.value = "";
                  }}
                />
                <Button variant="outline" onClick={() => file.current?.click()}>
                  <Upload size={15} />
                  Import CSV
                </Button>
                <Export rows={exportRows} name="produk" />
                <Add onClick={openNew}>Tambah Produk</Add>
              </>
            ) : (
              <Add
                onClick={() => {
                  setTerm("Tambah " + f.tab);
                  setTermEdit("");
                  setNewTerm("");
                }}
              >
                Tambah {f.tab}
              </Add>
            )}
          </div>
        }
      />
      <TabsBar
        tabs={["Produk", "Kategori", "Satuan"]}
        active={f.tab}
        onChange={(v) => f.update({ tab: v, q: "" })}
      />
      {f.tab === "Produk" ? (
        <DataTable
          searchPlaceholder="Cari nama atau kode produk..."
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
          tools={
            <>
              <Select
                label="Filter kategori produk"
                value={f.filter ?? ""}
                onChange={(v) => f.update({ filter: v })}
                options={[
                  { value: "", label: "Semua kategori" },
                  ...data.categories.map((c) => ({ value: c, label: c })),
                ]}
              />
              <Button
                variant="outline"
                onClick={() => {
                  if (!selected.length) {
                    toast.error("Pilih produk yang akan dicetak.");
                    return;
                  }
                  setLabels(true);
                }}
              >
                <Barcode size={16} />
                Cetak Label Barcode
              </Button>
            </>
          }
          rows={data.products
            .filter((p) => !f.filter || p.category === f.filter)
            .map((p) => ({
              key: p.id,
              search: p.name + " " + p.code,
              cells: [
                <input
                  type="checkbox"
                  aria-label={"Pilih " + p.name}
                  checked={selected.includes(p.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked ? [...selected, p.id] : selected.filter((id) => id !== p.id),
                    )
                  }
                />,
                <div className="product-table-name">
                  <div className="product-thumb">{p.emoji}</div>
                  <div>
                    <strong>{p.name}</strong>
                    <small className="table-sub">{p.code}</small>
                  </div>
                </div>,
                p.category,
                rupiah(p.cost),
                <strong>{rupiah(p.price)}</strong>,
                p.stock + " " + p.unit,
                <Status tone={p.stock === 0 ? "danger" : p.stock <= p.low ? "warning" : "success"}>
                  {p.stock === 0 ? "Habis" : p.stock <= p.low ? "Menipis" : "Aman"}
                </Status>,
                <div className="row-actions">
                  <Button
                    variant="outline"
                    aria-label={"Edit " + p.name}
                    onClick={() => {
                      setError("");
                      setEdit({ ...p });
                    }}
                  >
                    <Pencil size={13} />
                  </Button>
                  <Confirm
                    title={"Hapus " + p.name + "?"}
                    onConfirm={() => {
                      if (data.sales.some((s) => s.items.some((i) => i.productId === p.id))) {
                        toast.error(
                          "Produk memiliki riwayat transaksi. Produk tidak dapat dihapus agar struk tetap utuh.",
                        );
                        return;
                      }
                      setData((d) => ({ ...d, products: d.products.filter((a) => a.id !== p.id) }));
                      toast.success("Produk dihapus.");
                    }}
                  >
                    <Button variant="outline" aria-label={"Hapus produk " + p.name}>
                      <Trash2 size={13} />
                    </Button>
                  </Confirm>
                </div>,
              ],
            }))}
        />
      ) : (
        <DataTable
          headers={["Nama " + f.tab, "Jumlah Produk", "Aksi"]}
          rows={list.map((v) => ({
            key: v,
            search: v,
            cells: [
              <strong>{v}</strong>,
              data.products.filter((p) => (f.tab === "Kategori" ? p.category === v : p.unit === v))
                .length,
              <div className="row-actions">
                <Button
                  variant="outline"
                  onClick={() => {
                    setTerm("Edit " + f.tab);
                    setTermEdit(v);
                    setNewTerm(v);
                  }}
                >
                  Edit
                </Button>
                <Confirm
                  title={"Hapus " + v + "?"}
                  onConfirm={() => {
                    if (
                      data.products.some((p) =>
                        f.tab === "Kategori" ? p.category === v : p.unit === v,
                      )
                    ) {
                      toast.error("Masih digunakan oleh produk. Ubah produk terlebih dahulu.");
                      return;
                    }
                    const kind = f.tab === "Kategori" ? "categories" : "units";
                    setData((d) => ({ ...d, [kind]: d[kind].filter((a) => a !== v) }));
                    toast.success("Data dihapus.");
                  }}
                >
                  <Button variant="outline">Hapus</Button>
                </Confirm>
              </div>,
            ],
          }))}
        />
      )}
      <Modal
        title={edit?.id ? "Edit Produk" : "Tambah Produk"}
        open={!!edit}
        onClose={() => setEdit(null)}
      >
        {edit && (
          <form onSubmit={save}>
            <div className="form-grid">
              {[
                ["name", "Nama produk"],
                ["code", "Kode / Barcode"],
              ].map(([key, label]) => (
                <Field key={key} label={label!}>
                  <Input
                    aria-label={label}
                    value={edit[key as "name" | "code"]}
                    onChange={(e) => setEdit({ ...edit, [key!]: e.target.value })}
                  />
                </Field>
              ))}
              <Field label="Kategori">
                <Select
                  label="Kategori produk"
                  value={edit.category}
                  onChange={(v) => setEdit({ ...edit, category: v })}
                  options={data.categories.map((c) => ({ value: c, label: c }))}
                />
              </Field>
              <Field label="Satuan">
                <Select
                  label="Satuan produk"
                  value={edit.unit}
                  onChange={(v) => setEdit({ ...edit, unit: v })}
                  options={data.units.map((c) => ({ value: c, label: c }))}
                />
              </Field>
              {(
                [
                  ["cost", "Harga beli"],
                  ["price", "Harga jual eceran"],
                  ["wholesale", "Harga grosir"],
                  ["minimum", "Minimal qty grosir"],
                  ["stock", "Stok awal"],
                  ["low", "Stok minimum"],
                ] as const
              ).map(([key, label]) => (
                <Field label={label} key={key}>
                  <Input
                    aria-label={label}
                    type="number"
                    min={key === "minimum" ? 1 : 0}
                    value={edit[key]}
                    onChange={(e) => setEdit({ ...edit, [key]: Number(e.target.value) })}
                  />
                </Field>
              ))}
            </div>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="modal-actions">
              <Button type="button" variant="outline" onClick={() => setEdit(null)}>
                Batal
              </Button>
              <Button type="submit">Simpan Produk</Button>
            </div>
          </form>
        )}
      </Modal>
      <Modal title="Label Barcode" open={labels} onClose={() => setLabels(false)}>
        <div className="barcode-labels">
          {data.products
            .filter((p) => selected.includes(p.id))
            .map((p) => (
              <div className="barcode-label" key={p.id}>
                <strong>{p.name}</strong>
                <BarcodeImage code={p.code} />
                {p.code}
                <b>{rupiah(p.price)}</b>
              </div>
            ))}
        </div>
        <Button onClick={() => window.print()}>Cetak Label</Button>
      </Modal>
      <Modal title={term} open={!!term} onClose={() => setTerm("")}>
        <form onSubmit={updateTerm}>
          <Field label="Nama">
            <Input
              aria-label="Nama kategori atau satuan"
              value={newTerm}
              onChange={(e) => setNewTerm(e.target.value)}
            />
          </Field>
          <Button>Simpan</Button>
        </form>
      </Modal>
    </>
  );
}

function BarcodeImage({ code }: { code: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (ref.current)
      JsBarcode(ref.current, code, {
        format: "CODE128",
        width: 1,
        height: 38,
        displayValue: false,
        margin: 5,
      });
  }, [code]);
  return <svg ref={ref} role="img" aria-label={"Barcode " + code} className="barcode-svg" />;
}
