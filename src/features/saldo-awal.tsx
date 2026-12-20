import { useState } from "react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { rupiah } from "@/lib/format";
import { Button, Field, Input, Modal, Select } from "./ui";
import { FormError, PinField, toMoney, useWrite } from "./ops/kit";

type Preview = {
  total_rows: number;
  valid: number;
  creates: number;
  existing: number;
  opening_count: number;
  opening_total: number;
  errors: { row: number; code: string; reason: string }[];
  sample: { row: number; action: string; nama: string; saldo_awal: number; jatuh_tempo: string }[];
  confirm_token: string | null;
  committed: boolean;
};

/** Impor CSV pelanggan (bon awal) atau supplier (hutang awal), dua tahap seperti impor produk. Hanya Pemilik. */
export function OpeningImportDialog({
  supplier,
  onClose,
  onDone,
}: {
  supplier: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const path = supplier ? "suppliers/import" : "customers/import";
  const label = supplier ? "Supplier dan Hutang Awal" : "Pelanggan dan Bon Awal";
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busyPreview, setBusyPreview] = useState(false);
  const [error, setError] = useState("");
  const commit = useWrite();

  const doPreview = async (text: string) => {
    setBusyPreview(true);
    setError("");
    setPreview(null);
    try {
      setPreview(await api.post<Preview>(path, { csv: text, mode: "preview" }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusyPreview(false);
    }
  };
  const save = async () => {
    if (!preview?.confirm_token) return;
    const r = await commit.run<Preview>(path, {
      csv,
      mode: "commit",
      confirm_token: preview.confirm_token,
    });
    if (r) {
      toast.success(
        `${r.creates} baru, ${r.existing} sudah ada. Saldo awal ${r.opening_count} faktur senilai ${rupiah(r.opening_total)}.`,
      );
      onDone();
      onClose();
    }
  };

  return (
    <Modal
      title={`Impor ${label} dari CSV`}
      description="Unggah file CSV, periksa pratinjau, lalu simpan."
      open
      onClose={() => !commit.busy && onClose()}
    >
      <p className="field-hint">
        Dua tahap: pratinjau dulu (tidak menyimpan apa pun), lalu simpan. Satu baris salah = tidak
        ada yang tersimpan. Saldo awal menjadi faktur terbuka biasa, tidak masuk laporan
        penjualan/laba dan tidak mengubah kas. Template ada di docs/template-data.
      </p>
      <Field label="File CSV">
        <input
          type="file"
          accept=".csv,text/csv"
          aria-label={supplier ? "File CSV supplier" : "File CSV pelanggan"}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const text = await file.text();
            setCsv(text);
            setFileName(file.name);
            void doPreview(text);
          }}
        />
      </Field>
      {busyPreview && <p>Memeriksa {fileName}…</p>}
      <FormError message={error} />
      {preview && (
        <div aria-live="polite">
          <p>
            <strong>{preview.total_rows}</strong> baris: <strong>{preview.valid}</strong> valid (
            {preview.creates} baru, {preview.existing} sudah ada),{" "}
            <strong>{preview.errors.length} bermasalah</strong>. Saldo awal:{" "}
            <strong>{preview.opening_count}</strong> faktur senilai{" "}
            <strong>{rupiah(preview.opening_total)}</strong>.
          </p>
          {preview.errors.length > 0 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Baris</th>
                    <th>Nama</th>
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
                    <th>Nama</th>
                    <th>Saldo awal</th>
                    <th>Jatuh tempo</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.sample.map((x) => (
                    <tr key={x.row}>
                      <td>{x.row}</td>
                      <td>{x.action}</td>
                      <td>{x.nama}</td>
                      <td>{rupiah(x.saldo_awal)}</td>
                      <td>{x.jatuh_tempo || "-"}</td>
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
          {commit.busy ? "Menyimpan…" : preview ? `Simpan ${preview.valid} baris` : "Simpan"}
        </Button>
      </div>
    </Modal>
  );
}

export type OpeningInvoice = {
  id: number;
  document: string;
  total: number;
  due_date: string | null;
};

/** Koreksi saldo awal (ubah nominal/jatuh tempo atau batalkan). Hanya Pemilik, wajib alasan dan PIN. */
export function CorrectOpeningDialog({
  supplier,
  invoice,
  onClose,
  onDone,
}: {
  supplier: boolean;
  invoice: OpeningInvoice;
  onClose: () => void;
  onDone: () => void;
}) {
  const [action, setAction] = useState("update");
  const [amount, setAmount] = useState(String(invoice.total));
  const [due, setDue] = useState(invoice.due_date ? invoice.due_date.slice(0, 10) : "");
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [local, setLocal] = useState("");
  const w = useWrite();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocal("");
    const body: {
      action: string;
      reason: string;
      pin: string;
      amount?: number;
      due_date?: string;
    } = {
      action,
      reason: reason.trim(),
      pin,
    };
    if (action === "update") {
      const n = toMoney(amount);
      if (n === null || n <= 0)
        return setLocal("Isi nominal dengan angka lebih dari 0, contoh 250000.");
      body.amount = n;
      body.due_date = due;
    }
    if (!reason.trim()) return setLocal("Isi alasan koreksi, supaya tercatat di riwayat.");
    if (pin.length !== 6) return setLocal("Isi PIN Pemilik 6 angka.");
    const r = await w.run(
      `openings/${supplier ? "suppliers" : "customers"}/${invoice.id}/correct`,
      body,
    );
    if (r) {
      toast.success(action === "cancel" ? "Saldo awal dibatalkan." : "Saldo awal diperbarui.");
      onDone();
      onClose();
    }
  };

  return (
    <Modal
      title={`Koreksi saldo awal ${invoice.document}`}
      description="Hanya bisa selama belum ada pembayaran untuk faktur ini."
      open
      onClose={() => !w.busy && onClose()}
    >
      <form onSubmit={(e) => void submit(e)}>
        <p className="field-hint">
          Saldo sekarang {rupiah(invoice.total)}. Koreksi tidak mengubah kas dan stok, dan tercatat
          di Audit Log.
        </p>
        <Select
          label="Tindakan"
          value={action}
          onChange={setAction}
          options={[
            { value: "update", label: "Ubah nominal / jatuh tempo" },
            { value: "cancel", label: "Batalkan saldo awal ini" },
          ]}
        />
        {action === "update" && (
          <>
            <Field label="Nominal baru (Rp)">
              <Input
                aria-label="Nominal baru"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
            <Field label="Jatuh tempo baru">
              <Input
                aria-label="Jatuh tempo baru"
                type="date"
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </Field>
          </>
        )}
        <Field label="Alasan koreksi">
          <Input
            aria-label="Alasan koreksi"
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <PinField value={pin} onChange={setPin} />
        <FormError message={local || w.error} uncertain={w.uncertain} />
        <div className="modal-actions">
          <Button variant="outline" type="button" disabled={w.busy} onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" disabled={w.busy}>
            {w.busy ? "Menyimpan…" : action === "cancel" ? "Batalkan saldo awal" : "Simpan koreksi"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
