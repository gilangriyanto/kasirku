import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { dateTime, rupiah } from "@/lib/format";
import type { Page } from "@/lib/types";
import { Add, Button, Field, Heading, Input, Modal, Select, Status } from "./ui";
import { useDebounced } from "./kasir/use-debounced";
import { FormError, ServerTable, toMoney, useWrite } from "./ops/kit";

const PER = 25;

type Entry = {
  id: number;
  entry_at: string;
  direction: "in" | "out";
  category: string;
  note: string;
  amount: number;
  is_system: boolean;
  reversal_of: number | null;
  reversed_by: number | null;
  source_type: string | null;
  source_id: number | null;
  user_name: string;
};
type CashPage = Page<Entry> & {
  summary: { cash_in: number; cash_out: number; net: number };
  balance: number;
};

const SOURCE: Record<string, string> = {
  sale: "Penjualan",
  sale_void: "Void penjualan",
  sale_return: "Retur penjualan",
  purchase: "Pembelian",
  purchase_return: "Retur pembelian",
  customer_payment: "Pembayaran bon pelanggan",
  supplier_payment: "Pembayaran hutang supplier",
  shift: "Shift kasir",
};

export function CashPage() {
  const qc = useQueryClient();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [direction, setDirection] = useState("");
  const [kind, setKind] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<"in" | "out" | null>(null);
  const [reverse, setReverse] = useState<Entry | null>(null);
  const q = useDebounced(term.trim(), 300);
  const query = { from, to, direction, kind, q, page, per_page: PER };
  const list = useQuery({
    queryKey: ["cash", query],
    queryFn: () => api.get<CashPage>("cash", query),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["cash"] });
  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };
  const s = list.data?.summary;
  return (
    <>
      <Heading
        title="Kas"
        description="Buku kas laci: catat kas masuk/keluar manual. Catatan otomatis dari transaksi tidak bisa diubah."
        action={
          <div className="heading-actions">
            <Button variant="outline" onClick={() => setForm("out")}>
              Catat Kas Keluar
            </Button>
            <Add onClick={() => setForm("in")}>Catat Kas Masuk</Add>
          </div>
        }
      />
      <div className="mini-stats">
        <div className="panel mini-stat">
          <span>Saldo kas sekarang</span>
          <strong>{list.data ? rupiah(list.data.balance) : "—"}</strong>
        </div>
        <div className="panel mini-stat">
          <span>Kas masuk (filter)</span>
          <strong>{s ? rupiah(s.cash_in) : "—"}</strong>
        </div>
        <div className="panel mini-stat">
          <span>Kas keluar (filter)</span>
          <strong>{s ? rupiah(s.cash_out) : "—"}</strong>
        </div>
        <div className="panel mini-stat">
          <span>Selisih (filter)</span>
          <strong>{s ? rupiah(s.net) : "—"}</strong>
        </div>
      </div>
      <ServerTable
        headers={[
          "Tanggal",
          "Jenis",
          "Kategori",
          "Keterangan",
          "Sumber",
          "Jumlah",
          "Petugas",
          "Aksi",
        ]}
        total={list.data?.total ?? 0}
        page={page}
        perPage={PER}
        onPage={setPage}
        loading={list.isFetching}
        error={list.isError ? errorMessage(list.error) : ""}
        empty="Belum ada catatan kas pada filter ini."
        tools={
          <>
            <div className="search-box">
              <Search size={17} />
              <Input
                aria-label="Cari catatan kas"
                placeholder="Cari kategori atau keterangan..."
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
              label="Filter jenis kas"
              value={direction}
              onChange={(v) => reset(() => setDirection(v))}
              options={[
                { value: "", label: "Masuk dan keluar" },
                { value: "in", label: "Kas masuk" },
                { value: "out", label: "Kas keluar" },
              ]}
            />
            <Select
              label="Filter asal catatan"
              value={kind}
              onChange={(v) => reset(() => setKind(v))}
              options={[
                { value: "", label: "Manual dan otomatis" },
                { value: "manual", label: "Manual" },
                { value: "system", label: "Otomatis" },
              ]}
            />
          </>
        }
        rows={(list.data?.items ?? []).map((e) => ({
          key: e.id,
          cells: [
            dateTime(e.entry_at),
            e.direction === "in" ? (
              <Status tone="success">Masuk</Status>
            ) : (
              <Status tone="danger">Keluar</Status>
            ),
            e.category,
            <span>
              {e.note}
              {e.reversed_by !== null && (
                <small className="table-sub">Sudah dikoreksi (#{e.reversed_by})</small>
              )}
              {e.reversal_of !== null && (
                <small className="table-sub">Koreksi untuk catatan #{e.reversal_of}</small>
              )}
            </span>,
            e.is_system ? (
              <span title="Dibuat otomatis oleh transaksi; tidak bisa diubah">
                Otomatis · {SOURCE[e.source_type ?? ""] ?? e.source_type ?? "sistem"}
                {e.source_id ? " #" + e.source_id : ""}
              </span>
            ) : (
              "Manual"
            ),
            <strong
              style={{
                color: e.direction === "in" ? "var(--success, #0a7)" : "var(--destructive, #c00)",
              }}
            >
              {e.direction === "in" ? "+" : "−"}
              {rupiah(e.amount)}
            </strong>,
            e.user_name,
            !e.is_system && e.reversal_of === null && e.reversed_by === null ? (
              <Button
                variant="outline"
                aria-label={"Koreksi catatan " + e.id}
                onClick={() => setReverse(e)}
              >
                Koreksi
              </Button>
            ) : (
              "—"
            ),
          ],
        }))}
      />
      {form && <CashForm direction={form} onClose={() => setForm(null)} onSaved={refresh} />}
      {reverse && (
        <ReverseForm entry={reverse} onClose={() => setReverse(null)} onSaved={refresh} />
      )}
    </>
  );
}

function CashForm({
  direction,
  onClose,
  onSaved,
}: {
  direction: "in" | "out";
  onClose: () => void;
  onSaved: () => void;
}) {
  const w = useWrite();
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [local, setLocal] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocal("");
    const n = toMoney(amount);
    if (!category.trim() || !note.trim()) return setLocal("Isi kategori dan keterangan.");
    if (n === null || n <= 0)
      return setLocal("Isi jumlah dengan angka lebih dari 0, contoh 50000.");
    const r = await w.run("cash", {
      direction,
      category: category.trim(),
      note: note.trim(),
      amount: n,
    });
    if (r) {
      toast.success("Catatan kas disimpan.");
      onSaved();
      onClose();
    }
  };
  return (
    <Modal
      title={direction === "in" ? "Catat Kas Masuk" : "Catat Kas Keluar"}
      description="Tidak bisa diubah atau dihapus setelah disimpan; koreksi dilakukan dengan entri pembalik."
      open
      onClose={() => !w.busy && onClose()}
    >
      <form onSubmit={submit}>
        <Field label="Kategori">
          <Input
            aria-label="Kategori kas"
            placeholder={direction === "in" ? "mis. Modal tambahan" : "mis. Listrik toko"}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
        </Field>
        <Field label="Keterangan">
          <Input
            aria-label="Keterangan kas"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        <Field label="Jumlah (Rp)">
          <Input
            aria-label="Jumlah kas"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <FormError message={local || w.error} uncertain={!local && w.uncertain} />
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

function ReverseForm({
  entry,
  onClose,
  onSaved,
}: {
  entry: Entry;
  onClose: () => void;
  onSaved: () => void;
}) {
  const w = useWrite();
  const [reason, setReason] = useState("");
  const [local, setLocal] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocal("");
    if (!reason.trim()) return setLocal("Alasan koreksi wajib diisi.");
    const r = await w.run(`cash/${entry.id}/reverse`, { reason: reason.trim() });
    if (r) {
      toast.success("Koreksi dicatat sebagai entri pembalik.");
      onSaved();
      onClose();
    }
  };
  return (
    <Modal
      title={`Koreksi catatan #${entry.id}`}
      description={`${entry.category}: ${entry.note} (${rupiah(entry.amount)}). Catatan asli tetap ada; dibuat entri pembalik.`}
      open
      onClose={() => !w.busy && onClose()}
    >
      <form onSubmit={submit}>
        <Field label="Alasan koreksi">
          <Input
            aria-label="Alasan koreksi"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            autoFocus
          />
        </Field>
        <FormError message={local || w.error} uncertain={!local && w.uncertain} />
        <div className="modal-actions">
          <Button type="button" variant="outline" disabled={w.busy} onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" disabled={w.busy}>
            {w.busy ? "Menyimpan…" : "Simpan Koreksi"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
