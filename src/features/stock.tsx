import { useState } from "react";
import { toast } from "sonner";
import { useDemo } from "./store";
import { day, uid, type Count } from "@/lib/demo";
import { adjustStock, saveCount as storeCount } from "@/lib/operations";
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
export function Stock() {
  const { data, setData } = useDemo();
  const f = useFilters("Stok Saat Ini");
  const [adjust, setAdjust] = useState(false);
  const [product, setProduct] = useState("");
  const [qty, setQty] = useState(0);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [count, setCount] = useState<Count | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const newCount = () => {
    setReadOnly(false);
    setCount({
      id: uid("OP"),
      date: new Date().toISOString(),
      status: "Draft",
      rows: data.products.map((p) => ({
        productId: p.id,
        system: p.stock,
        physical: p.stock,
        note: "",
      })),
    });
  };
  const saveCount = (final: boolean) => {
    if (!count) return;
    try {
      setData(storeCount(data, count, final));
    } catch (e) {
      toast.error((e as Error).message);
      return;
    }
    setCount(null);
    toast.success(
      final ? "Opname difinalisasi. Stok sudah disesuaikan." : "Draft opname disimpan.",
    );
  };
  const movements = data.movements.filter(
    (m) =>
      (!f.filter || m.productId === f.filter) &&
      (!f.from || m.date.slice(0, 10) >= f.from) &&
      (!f.until || m.date.slice(0, 10) <= f.until),
  );
  return (
    <>
      <Heading
        title="Stok"
        description="Pastikan stok selalu akurat dan pantau setiap pergerakan barang."
        action={
          <div className="heading-actions">
            <Button
              variant="outline"
              onClick={() => {
                setAdjust(true);
                setError("");
              }}
            >
              Penyesuaian Stok Manual
            </Button>
            {f.tab === "Stok Opname" ? (
              <Add onClick={newCount}>Sesi Opname Baru</Add>
            ) : (
              <Export
                rows={
                  f.tab === "Mutasi Stok"
                    ? movements.map((m) => ({
                        Tanggal: day(m.date),
                        Produk: data.products.find((p) => p.id === m.productId)?.name,
                        Jumlah: m.qty,
                        Jenis: m.type,
                        Keterangan: m.note,
                      }))
                    : data.products
                        .filter((p) =>
                          (p.name + " " + p.code).toLowerCase().includes((f.q ?? "").toLowerCase()),
                        )
                        .map((p) => ({
                          Kode: p.code,
                          Produk: p.name,
                          Stok: p.stock,
                          Satuan: p.unit,
                          "Stok Minimum": p.low,
                        }))
                }
                name="stok"
              />
            )}
          </div>
        }
      />
      <TabsBar
        tabs={["Stok Saat Ini", "Stok Opname", "Mutasi Stok"]}
        active={f.tab}
        onChange={(v) => f.update({ tab: v, q: "", filter: "" })}
      />
      {f.tab === "Stok Saat Ini" ? (
        <DataTable
          headers={["Produk", "Kode", "Kategori", "Stok Saat Ini", "Minimum", "Status"]}
          tools={
            <Select
              label="Status stok"
              value={f.filter ?? ""}
              onChange={(v) => f.update({ filter: v })}
              options={[
                { value: "", label: "Semua status" },
                { value: "Aman", label: "Aman" },
                { value: "Menipis", label: "Menipis" },
                { value: "Habis", label: "Habis" },
              ]}
            />
          }
          rows={data.products
            .filter(
              (p) =>
                !f.filter ||
                (p.stock === 0 ? "Habis" : p.stock <= p.low ? "Menipis" : "Aman") === f.filter,
            )
            .map((p) => ({
              key: p.id,
              search: p.name + " " + p.code,
              cells: [
                <strong>{p.name}</strong>,
                p.code,
                p.category,
                <strong>
                  {p.stock} {p.unit}
                </strong>,
                p.low,
                <Status tone={p.stock === 0 ? "danger" : p.stock <= p.low ? "warning" : "success"}>
                  {p.stock === 0 ? "Habis" : p.stock <= p.low ? "Menipis" : "Aman"}
                </Status>,
              ],
            }))}
        />
      ) : f.tab === "Stok Opname" ? (
        <DataTable
          headers={["No. Sesi", "Tanggal", "Produk Dihitung", "Selisih Total", "Status"]}
          onRow={(id) => {
            const c = data.counts.find((c) => c.id === id)!;
            setCount(structuredClone(c));
            setReadOnly(c.status === "Final");
          }}
          rows={data.counts.map((c) => ({
            key: c.id,
            search: c.id + " " + c.status,
            cells: [
              <strong>{c.id}</strong>,
              day(c.date),
              c.rows.length,
              c.rows.reduce((n, r) => n + r.physical - r.system, 0),
              <Status tone={c.status === "Draft" ? "warning" : "success"}>{c.status}</Status>,
            ],
          }))}
        />
      ) : (
        <>
          <div className="filter-panel">
            <Field label="Produk">
              <Select
                label="Filter produk mutasi"
                value={f.filter ?? ""}
                onChange={(v) => f.update({ filter: v })}
                options={[
                  { value: "", label: "Semua produk" },
                  ...data.products.map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
            </Field>
            <Field label="Dari tanggal">
              <Input
                type="date"
                aria-label="Dari tanggal mutasi"
                value={f.from ?? ""}
                onChange={(e) => f.update({ from: e.target.value })}
              />
            </Field>
            <Field label="Sampai tanggal">
              <Input
                type="date"
                aria-label="Sampai tanggal mutasi"
                value={f.until ?? ""}
                onChange={(e) => f.update({ until: e.target.value })}
              />
            </Field>
          </div>
          <DataTable
            headers={["Tanggal", "Produk", "Jenis Mutasi", "Jumlah", "Keterangan"]}
            rows={movements.map((m) => ({
              key: m.id,
              search:
                m.note + " " + m.type + " " + data.products.find((p) => p.id === m.productId)?.name,
              cells: [
                day(m.date),
                data.products.find((p) => p.id === m.productId)?.name ?? "Produk",
                m.type,
                <span className={m.qty < 0 ? "negative" : "positive"}>
                  {m.qty > 0 ? "+" : ""}
                  {m.qty}
                </span>,
                m.note,
              ],
            }))}
          />
        </>
      )}
      <Modal title="Penyesuaian Stok Manual" open={adjust} onClose={() => setAdjust(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            try {
              setData(adjustStock(data, product, qty, reason));
            } catch (e) {
              setError((e as Error).message);
              return;
            }
            toast.success("Stok disesuaikan dan mutasi tercatat.");
            setAdjust(false);
          }}
        >
          <Field label="Produk">
            <Select
              label="Produk penyesuaian"
              value={product}
              onChange={setProduct}
              options={[
                { value: "", label: "Pilih produk" },
                ...data.products.map((p) => ({
                  value: p.id,
                  label: p.name + " (stok " + p.stock + ")",
                })),
              ]}
            />
          </Field>
          <Field label="Perubahan stok (contoh: -2 untuk barang rusak)">
            <Input
              aria-label="Perubahan stok"
              type="number"
              value={qty}
              onChange={(e) => setQty(Number(e.target.value))}
            />
          </Field>
          <Field label="Alasan">
            <Input
              aria-label="Alasan penyesuaian"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Barang rusak, hilang, atau koreksi"
            />
          </Field>
          {error && <p className="form-error">{error}</p>}
          <Button>Simpan Penyesuaian</Button>
        </form>
      </Modal>
      <Modal
        title={readOnly ? "Detail Stok Opname" : "Sesi Stok Opname"}
        open={!!count}
        onClose={() => setCount(null)}
      >
        {count && (
          <>
            <p>
              {count.id} · {day(count.date)}
            </p>
            <div className="opname-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Produk</th>
                    <th>Sistem</th>
                    <th>Fisik</th>
                    <th>Selisih</th>
                    <th>Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  {count.rows.map((r, i) => (
                    <tr key={r.productId}>
                      <td>{data.products.find((p) => p.id === r.productId)?.name}</td>
                      <td>{r.system}</td>
                      <td>
                        <Input
                          aria-label={"Stok fisik " + r.productId}
                          type="number"
                          min="0"
                          disabled={readOnly}
                          value={r.physical}
                          onChange={(e) =>
                            setCount({
                              ...count,
                              rows: count.rows.map((v, j) =>
                                j === i ? { ...v, physical: Number(e.target.value) } : v,
                              ),
                            })
                          }
                        />
                      </td>
                      <td className={r.physical - r.system < 0 ? "negative" : "positive"}>
                        {r.physical - r.system}
                      </td>
                      <td>
                        <Input
                          aria-label={"Keterangan " + r.productId}
                          disabled={readOnly}
                          value={r.note}
                          onChange={(e) =>
                            setCount({
                              ...count,
                              rows: count.rows.map((v, j) =>
                                j === i ? { ...v, note: e.target.value } : v,
                              ),
                            })
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!readOnly && (
              <div className="modal-actions">
                <Button variant="outline" onClick={() => saveCount(false)}>
                  Simpan Draft
                </Button>
                <Confirm title="Finalisasi opname?" onConfirm={() => saveCount(true)}>
                  <Button>Finalisasi</Button>
                </Confirm>
              </div>
            )}
          </>
        )}
      </Modal>
    </>
  );
}
