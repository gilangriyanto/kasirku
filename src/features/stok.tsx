import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { dateTime, qtyText } from "@/lib/format";
import type { Page, Product } from "@/lib/types";
import { Add, Button, Confirm, Field, Heading, Input, Modal, Select, Status, TabsBar } from "./ui";
import { useDebounced } from "./kasir/use-debounced";
import { FormError, ServerTable, today, useWrite } from "./ops/kit";

const PER = 15;

export function Stock() {
  const [tab, setTab] = useState("Stok Saat Ini");
  const [adjust, setAdjust] = useState(false);
  const [newCount, setNewCount] = useState(false);
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["stock-now"] });
    void qc.invalidateQueries({ queryKey: ["stock-moves"] });
    void qc.invalidateQueries({ queryKey: ["products-admin"] });
    void qc.invalidateQueries({ queryKey: ["pos-products"] });
  };
  return (
    <>
      <Heading
        title="Stok"
        description="Pastikan stok selalu akurat dan pantau setiap pergerakan barang."
        action={
          <div className="heading-actions">
            <Button variant="outline" onClick={() => setAdjust(true)}>
              Penyesuaian Stok Manual
            </Button>
            {tab === "Stok Opname" && <Add onClick={() => setNewCount(true)}>Sesi Opname Baru</Add>}
          </div>
        }
      />
      <TabsBar
        tabs={["Stok Saat Ini", "Stok Opname", "Mutasi Stok"]}
        active={tab}
        onChange={setTab}
      />
      {tab === "Stok Saat Ini" && <CurrentStock />}
      {tab === "Stok Opname" && (
        <Counts newCount={newCount} onNewClose={() => setNewCount(false)} onChanged={refresh} />
      )}
      {tab === "Mutasi Stok" && <Movements />}
      {adjust && <AdjustDialog onClose={() => setAdjust(false)} onSaved={refresh} />}
    </>
  );
}

// ------------------------------------------------------------------ stok saat ini

type StockProduct = Product & { unit: string | null };

function CurrentStock() {
  const [term, setTerm] = useState("");
  const [low, setLow] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebounced(term.trim(), 300);
  const query = { q, low_stock: low, active: "1", page, per_page: PER };
  const list = useQuery({
    queryKey: ["stock-now", query],
    queryFn: () => api.get<Page<StockProduct>>("products", query),
    placeholderData: keepPreviousData,
    retry: false,
  });
  return (
    <ServerTable
      headers={["Produk", "Kode", "Kategori", "Stok Saat Ini", "Minimum", "Status"]}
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
              aria-label="Cari produk"
              placeholder="Cari nama atau kode..."
              value={term}
              onChange={(e) => {
                setTerm(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            label="Filter stok"
            value={low}
            onChange={(v) => {
              setLow(v);
              setPage(1);
            }}
            options={[
              { value: "", label: "Semua stok" },
              { value: "1", label: "Stok menipis / habis" },
            ]}
          />
        </>
      }
      rows={(list.data?.items ?? []).map((p) => {
        const stock = Number(p.stock);
        const min = Number(p.min_stock);
        return {
          key: p.id,
          cells: [
            <strong>{p.name}</strong>,
            p.code,
            p.category ?? "—",
            <strong>{qtyText(p.stock) + (p.unit ? " " + p.unit : "")}</strong>,
            qtyText(p.min_stock),
            stock <= 0 ? (
              <Status tone="danger">Habis</Status>
            ) : min > 0 && stock <= min ? (
              <Status tone="warning">Menipis</Status>
            ) : (
              <Status tone="success">Aman</Status>
            ),
          ],
        };
      })}
    />
  );
}

// ------------------------------------------------------------------ penyesuaian manual

function AdjustDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const w = useWrite();
  const [term, setTerm] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [local, setLocal] = useState("");
  const q = useDebounced(term.trim(), 250);
  const found = useQuery({
    queryKey: ["adjust-find", q],
    queryFn: () => api.get<Page<StockProduct>>("products", { q, active: "1", per_page: 20 }),
    retry: false,
  });
  const chosen = found.data?.items.find((p) => String(p.id) === productId);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocal("");
    if (!productId) return setLocal("Pilih produk yang stoknya disesuaikan.");
    const n = qty.trim().replace(",", ".");
    if (!/^-?\d+(\.\d{1,3})?$/.test(n) || Number(n) === 0)
      return setLocal(
        "Isi jumlah penyesuaian dengan angka bukan nol. Pakai tanda minus untuk mengurangi, contoh -2.",
      );
    if (!reason.trim())
      return setLocal("Alasan penyesuaian wajib diisi, misalnya barang rusak atau salah hitung.");
    const r = await w.run("stock/adjust", {
      product_id: Number(productId),
      qty: n,
      reason: reason.trim(),
    });
    if (r) {
      toast.success("Stok berhasil disesuaikan.");
      onSaved();
      onClose();
    }
  };
  return (
    <Modal
      title="Penyesuaian Stok Manual"
      description="Tambah atau kurangi stok dengan alasan yang tercatat."
      open
      onClose={() => !w.busy && onClose()}
    >
      <form onSubmit={submit}>
        <Field label="Cari produk">
          <Input
            aria-label="Cari produk untuk disesuaikan"
            placeholder="Ketik nama atau kode..."
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </Field>
        <Select
          label="Produk"
          value={productId}
          onChange={setProductId}
          options={[
            { value: "", label: "Pilih produk" },
            ...(found.data?.items ?? []).map((p) => ({
              value: String(p.id),
              label: `${p.name} (${p.code})`,
            })),
          ]}
        />
        {chosen && (
          <p className="field-hint">
            Stok sekarang: {qtyText(chosen.stock)} {chosen.unit ?? ""}
          </p>
        )}
        <Field label="Jumlah penyesuaian (+ tambah, − kurangi)">
          <Input
            aria-label="Jumlah penyesuaian"
            inputMode="decimal"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </Field>
        <Field label="Alasan">
          <Input
            aria-label="Alasan penyesuaian"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <FormError message={local || w.error} uncertain={!local && w.uncertain} />
        <div className="modal-actions">
          <Button type="button" variant="outline" disabled={w.busy} onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" disabled={w.busy}>
            {w.busy ? "Menyimpan…" : "Simpan Penyesuaian"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ opname

type CountRow = {
  id: number;
  count_no: string;
  status: string;
  created_at: string;
  finalized_at: string | null;
  user_name: string | null;
  row_count: number;
  diff_count: number;
};
type CountDetail = {
  id: number;
  count_no: string;
  status: string;
  rows: {
    product_id: number;
    product_code: string;
    product_name: string;
    unit: string | null;
    allow_decimal: boolean;
    snapshot_qty: string;
    physical_qty: string;
    current_qty: string;
    note: string | null;
  }[];
};

function Counts({
  newCount,
  onNewClose,
  onChanged,
}: {
  newCount: boolean;
  onNewClose: () => void;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<number | null>(null);
  const list = useQuery({
    queryKey: ["stock-counts"],
    queryFn: () => api.get<CountRow[]>("stock/counts"),
    retry: false,
  });
  const w = useWrite();
  const reload = () => void qc.invalidateQueries({ queryKey: ["stock-counts"] });

  const create = async () => {
    const r = await w.run<{ id: number }>("stock/counts", {});
    onNewClose();
    if (r) {
      reload();
      setOpen(r.id);
    } else {
      toast.error(w.error || "Sesi opname belum bisa dibuat. Coba lagi.");
    }
  };

  return (
    <>
      <ServerTable
        headers={["No. Opname", "Tanggal", "Petugas", "Jumlah Produk", "Selisih", "Status", "Aksi"]}
        total={list.data?.length ?? 0}
        page={1}
        perPage={Math.max(list.data?.length ?? 1, 1)}
        onPage={() => undefined}
        loading={list.isFetching}
        error={list.isError ? errorMessage(list.error) : ""}
        empty="Belum ada sesi opname. Tekan Sesi Opname Baru untuk mulai menghitung."
        rows={(list.data ?? []).map((c) => ({
          key: c.id,
          cells: [
            <strong>{c.count_no}</strong>,
            dateTime(c.created_at),
            c.user_name ?? "—",
            c.row_count,
            c.diff_count,
            c.status === "final" ? (
              <Status tone="success">Final</Status>
            ) : (
              <Status tone="warning">Draft</Status>
            ),
            <Button
              variant="outline"
              aria-label={(c.status === "final" ? "Lihat " : "Lanjutkan ") + c.count_no}
              onClick={() => setOpen(c.id)}
            >
              {c.status === "final" ? "Lihat" : "Lanjutkan"}
            </Button>,
          ],
        }))}
      />
      <Modal
        title="Mulai Sesi Opname Baru?"
        description="Stok semua produk aktif dicatat sebagai acuan (snapshot) saat ini."
        open={newCount}
        onClose={onNewClose}
      >
        <p className="field-hint">
          Penjualan yang terjadi saat Anda menghitung tidak akan tertimpa: saat difinalisasi, stok
          disesuaikan hanya sebesar selisih hitungan terhadap acuan.
        </p>
        <FormError message={w.error} uncertain={w.uncertain} />
        <div className="modal-actions">
          <Button variant="outline" onClick={onNewClose}>
            Batal
          </Button>
          <Button disabled={w.busy} onClick={() => void create()}>
            {w.busy ? "Membuat…" : "Mulai Opname"}
          </Button>
        </div>
      </Modal>
      {open !== null && (
        <CountDialog
          id={open}
          onClose={() => setOpen(null)}
          onChanged={() => {
            reload();
            onChanged();
          }}
        />
      )}
    </>
  );
}

function CountDialog({
  id,
  onClose,
  onChanged,
}: {
  id: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const detail = useQuery({
    queryKey: ["stock-count", id],
    queryFn: () => api.get<CountDetail>(`stock/counts/${id}`),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const w = useWrite();
  const [phys, setPhys] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [filter, setFilter] = useState("");
  const [local, setLocal] = useState("");
  const d = detail.data;
  const [reloading, setReloading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const moved = (d?.rows ?? []).filter(
    (r) => Number(r.current_qty) !== Number(r.snapshot_qty),
  ).length;
  const final = d?.status === "final";
  const valueOf = (r: CountDetail["rows"][number]) => phys[r.product_id] ?? qtyText(r.physical_qty);
  const noteOf = (r: CountDetail["rows"][number]) => notes[r.product_id] ?? r.note ?? "";
  const diff = (r: CountDetail["rows"][number]) => {
    const v = Number(valueOf(r).replace(",", "."));
    return Number.isFinite(v) ? Math.round((v - Number(r.snapshot_qty)) * 1000) / 1000 : NaN;
  };

  const save = async (finalize: boolean) => {
    if (!d) return;
    setLocal("");
    for (const r of d.rows) {
      const v = valueOf(r).trim().replace(",", ".");
      if (!/^\d+(\.\d{1,3})?$/.test(v))
        return setLocal(`Hitungan fisik "${r.product_name}" harus angka 0 atau lebih.`);
      if (!r.allow_decimal && v.includes(".") && Number(v) % 1 !== 0)
        return setLocal(
          `"${r.product_name}" dijual per ${r.unit ?? "satuan"} bulat; isi hitungan tanpa pecahan.`,
        );
    }
    const rows = d.rows.map((r) => ({
      product_id: r.product_id,
      physical: valueOf(r).trim().replace(",", "."),
      note: noteOf(r),
    }));
    const r = await w.run("stock/counts/" + id + "/save", { rows, final: finalize });
    if (r) {
      toast.success(
        finalize ? "Opname difinalisasi. Stok sudah disesuaikan." : "Draft opname disimpan.",
      );
      onChanged();
      void detail.refetch();
      if (finalize) onClose();
    }
  };

  const rows = (d?.rows ?? []).filter((r) =>
    (r.product_name + " " + r.product_code).toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    <Modal
      title={d ? "Opname " + d.count_no : "Opname"}
      description={
        final
          ? "Sesi ini sudah final dan tidak bisa diubah."
          : "Isi hitungan fisik tiap produk. Yang tidak diubah dianggap sama dengan acuan."
      }
      wide
      open
      onClose={() => !w.busy && onClose()}
    >
      {detail.isError && <FormError message={errorMessage(detail.error)} />}
      {d && (
        <>
          <Input
            aria-label="Cari produk dalam opname"
            placeholder="Cari produk..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <div className="table-scroll" style={{ maxHeight: 420, overflow: "auto", marginTop: 8 }}>
            <table>
              <thead>
                <tr>
                  <th>Produk</th>
                  <th>Acuan</th>
                  <th>Sekarang</th>
                  <th>Fisik</th>
                  <th>Selisih</th>
                  <th>Catatan</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const df = diff(r);
                  const moved = Number(r.current_qty) !== Number(r.snapshot_qty);
                  return (
                    <tr key={r.product_id}>
                      <td>
                        <strong>{r.product_name}</strong>
                        <small className="table-sub">{r.product_code}</small>
                      </td>
                      <td className="nowrap">{qtyText(r.snapshot_qty)}</td>
                      <td
                        className="nowrap"
                        title={
                          moved ? "Stok berubah sejak sesi dimulai (ada transaksi)" : undefined
                        }
                      >
                        {qtyText(r.current_qty)}
                        {moved && " *"}
                      </td>
                      <td>
                        {final ? (
                          qtyText(r.physical_qty)
                        ) : (
                          <Input
                            aria-label={"Fisik " + r.product_name}
                            inputMode="decimal"
                            style={{ width: 72 }}
                            value={valueOf(r)}
                            onChange={(e) => setPhys({ ...phys, [r.product_id]: e.target.value })}
                          />
                        )}
                      </td>
                      <td
                        className="nowrap"
                        style={{
                          color:
                            df < 0
                              ? "var(--destructive, #c00)"
                              : df > 0
                                ? "var(--success, #0a7)"
                                : undefined,
                        }}
                      >
                        {Number.isNaN(df) ? "—" : df > 0 ? "+" + qtyText(df) : qtyText(df)}
                      </td>
                      <td>
                        {final ? (
                          (r.note ?? "")
                        ) : (
                          <Input
                            aria-label={"Catatan " + r.product_name}
                            style={{ width: 120 }}
                            value={noteOf(r)}
                            onChange={(e) => setNotes({ ...notes, [r.product_id]: e.target.value })}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="field-hint">
            * Stok berubah sejak opname dimulai (ada penjualan/pembelian). Saat final, stok baru =
            stok sekarang + selisih hitungan.
          </p>
        </>
      )}
      <FormError message={local || w.error} uncertain={!local && w.uncertain} />
      <div className="modal-actions">
        <Button variant="outline" disabled={w.busy} onClick={onClose}>
          Tutup
        </Button>
        {d && !final && (
          <>
            <Button
              variant="outline"
              disabled={w.busy || reloading}
              onClick={async () => {
                setReloading(true);
                await detail.refetch();
                setReloading(false);
                toast.success("Data stok sekarang dimuat ulang.");
              }}
            >
              Muat ulang
            </Button>
            <Button variant="outline" disabled={w.busy} onClick={() => void save(false)}>
              Simpan Draft
            </Button>
            <Button
              disabled={w.busy || reloading}
              onClick={async () => {
                setReloading(true);
                await detail.refetch();
                setReloading(false);
                setConfirming(true);
              }}
            >
              {reloading ? "Memuat…" : "Finalisasi"}
            </Button>
          </>
        )}
      </div>
      <Modal
        title="Finalisasi opname?"
        description="Stok akan disesuaikan dan tidak bisa dibatalkan."
        open={confirming}
        onClose={() => setConfirming(false)}
      >
        <p>
          {moved > 0
            ? `${moved} produk berubah stoknya sejak opname dimulai (ada transaksi). Itu aman: stok baru = stok sekarang + selisih hitungan Anda.`
            : "Tidak ada produk yang berubah stoknya sejak opname dimulai."}
        </p>
        <div className="modal-actions">
          <Button variant="outline" onClick={() => setConfirming(false)}>
            Batal
          </Button>
          <Button
            disabled={w.busy}
            onClick={async () => {
              setConfirming(false);
              await save(true);
            }}
          >
            Ya, Finalisasi
          </Button>
        </div>
      </Modal>
    </Modal>
  );
}

// ------------------------------------------------------------------ mutasi

type Move = {
  id: number;
  product_name: string;
  product_code: string;
  qty: string;
  type: string;
  note: string | null;
  created_at: string;
  user_name: string;
};
type MovePage = Page<Move> & { types: string[] };
const TYPE_LABEL: Record<string, string> = {
  sale: "Penjualan",
  sale_void: "Void penjualan",
  sale_return: "Retur penjualan",
  purchase: "Pembelian",
  purchase_return: "Retur pembelian",
  adjustment: "Penyesuaian",
  count: "Opname",
  opening: "Stok awal",
};

function Movements() {
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const query = { from, to, type, page, per_page: PER };
  const list = useQuery({
    queryKey: ["stock-moves", query],
    queryFn: () => api.get<MovePage>("stock/movements", query),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };
  return (
    <ServerTable
      headers={["Tanggal", "Produk", "Jenis", "Jumlah", "Keterangan", "Petugas"]}
      total={list.data?.total ?? 0}
      page={page}
      perPage={PER}
      onPage={setPage}
      loading={list.isFetching}
      error={list.isError ? errorMessage(list.error) : ""}
      empty="Belum ada mutasi stok pada filter ini."
      tools={
        <>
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
            label="Jenis mutasi"
            value={type}
            onChange={(v) => reset(() => setType(v))}
            options={[
              { value: "", label: "Semua jenis" },
              ...(list.data?.types ?? []).map((t) => ({ value: t, label: TYPE_LABEL[t] ?? t })),
            ]}
          />
        </>
      }
      rows={(list.data?.items ?? []).map((m) => ({
        key: m.id,
        cells: [
          dateTime(m.created_at),
          <div>
            <strong>{m.product_name}</strong>
            <small className="table-sub">{m.product_code}</small>
          </div>,
          TYPE_LABEL[m.type] ?? m.type,
          <strong
            style={{
              color: Number(m.qty) < 0 ? "var(--destructive, #c00)" : "var(--success, #0a7)",
            }}
          >
            {Number(m.qty) > 0 ? "+" : ""}
            {qtyText(m.qty)}
          </strong>,
          m.note ?? "—",
          m.user_name,
        ],
      }))}
    />
  );
}
