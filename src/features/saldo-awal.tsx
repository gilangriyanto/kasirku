import { useState } from "react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { rupiah } from "@/lib/format";
import { Button, Field, Modal } from "./ui";
import { FormError, useWrite } from "./ops/kit";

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
