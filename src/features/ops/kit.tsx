import { useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { ApiError, IdempotentAttempt, api, download, errorMessage } from "@/lib/api";
import { Button, Field, Input, Status } from "../ui";

/**
 * Aksi tulis dengan Idempotency-Key yang benar: kunci SAMA selama isi permintaan sama dan belum berhasil
 * (koneksi putus lalu coba lagi = tidak tercatat ganda); kunci BARU setelah berhasil atau bila isinya berubah.
 * Tombol dinonaktifkan selama `busy`.
 */
export function useWrite() {
  const attempt = useRef(new IdempotentAttempt());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [code, setCode] = useState("");
  const run = async <T,>(path: string, body: unknown): Promise<T | undefined> => {
    if (busy) return undefined;
    const key = attempt.current.keyFor({ path, body });
    setBusy(true);
    setError("");
    setCode("");
    try {
      const r = await api.post<T>(path, body, { idempotencyKey: key });
      attempt.current.done();
      setUncertain(false);
      return r;
    } catch (e) {
      setUncertain(e instanceof ApiError && e.uncertain);
      setCode(e instanceof ApiError ? (e.code ?? "") : "");
      setError(errorMessage(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error, setError, uncertain, code };
}

/** Pilihan sumber uang yang dikembalikan ke pelanggan bila shift asal transaksi sudah ditutup. */
export function CashSourcePicker({
  value,
  onChange,
  allowOwnerCash,
}: {
  value: string;
  onChange: (v: string) => void;
  allowOwnerCash: boolean;
}) {
  const opts = [
    { v: "active_shift", label: "Laci shift saya yang sedang aktif" },
    ...(allowOwnerCash
      ? [{ v: "owner_cash", label: "Kas Pemilik di luar laci (tercatat di buku kas)" }]
      : []),
  ];
  return (
    <fieldset className="field" style={{ border: 0, padding: 0, margin: "8px 0" }}>
      <legend>Sumber uang yang dikembalikan</legend>
      <p className="field-hint">
        Shift asal transaksi ini sudah ditutup, jadi pilih dari mana uangnya diambil.
      </p>
      {opts.map((o) => (
        <div className="checkbox-label" key={o.v}>
          <input
            type="radio"
            style={{ width: "auto", flex: "none" }}
            id={"cash-source-" + o.v}
            name="cash-source"
            checked={value === o.v}
            onChange={() => onChange(o.v)}
          />
          <label htmlFor={"cash-source-" + o.v}>{o.label}</label>
        </div>
      ))}
    </fieldset>
  );
}

export function FormError({ message, uncertain }: { message: string; uncertain?: boolean }) {
  if (!message) return null;
  return (
    <>
      <p className="form-error" role="alert">
        {message}
      </p>
      {uncertain && (
        <p className="field-hint">
          Belum diketahui apakah sudah tercatat. Tekan tombol yang sama sekali lagi: sistem mencegah
          data tercatat dua kali.
        </p>
      )}
    </>
  );
}

/** Tabel dengan paginasi dari server (tampilan sama dengan tabel demo). */
export function ServerTable({
  headers,
  rows,
  total,
  page,
  perPage,
  onPage,
  tools,
  loading,
  error,
  empty = "Tidak ada data yang ditemukan.",
  onRow,
  footer,
}: {
  headers: string[];
  rows: { key: string | number; cells: ReactNode[] }[];
  total: number;
  page: number;
  perPage: number;
  onPage: (p: number) => void;
  tools?: ReactNode;
  loading?: boolean;
  error?: string;
  empty?: string;
  onRow?: (key: string | number) => void;
  footer?: ReactNode;
}) {
  return (
    <div className="panel table-panel">
      {tools && <div className="table-tools">{tools}</div>}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody style={{ opacity: loading ? 0.55 : 1 }}>
            {rows.map((r) => (
              <tr
                key={r.key}
                className={onRow ? "clickable" : ""}
                onClick={() => onRow?.(r.key)}
                tabIndex={onRow ? 0 : undefined}
                onKeyDown={(e) => e.key === "Enter" && onRow?.(r.key)}
              >
                {r.cells.map((c, i) => (
                  <td key={i}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {error && (
          <div className="empty form-error" role="alert">
            {error}
          </div>
        )}
        {!error && !loading && !rows.length && <div className="empty">{empty}</div>}
      </div>
      <div className="table-footer">
        <span>
          Menampilkan {total ? (page - 1) * perPage + 1 : 0}–{Math.min(page * perPage, total)} dari{" "}
          {total} data
        </span>
        {footer}
        <div>
          <Button
            variant="outline"
            size="icon"
            aria-label="Halaman sebelumnya"
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft size={16} />
          </Button>
          <span className="page-number">{page}</span>
          <Button
            variant="outline"
            size="icon"
            aria-label="Halaman berikutnya"
            disabled={page * perPage >= total}
            onClick={() => onPage(page + 1)}
          >
            <ChevronRight size={16} />
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Status faktur dari server (lunas / sebagian / belum / lewat_tempo / void). */
export function PayStatus({ value }: { value: string }) {
  const map: Record<string, [string, string]> = {
    lunas: ["success", "Lunas"],
    sebagian: ["warning", "Dibayar sebagian"],
    belum: ["warning", "Belum dibayar"],
    lewat_tempo: ["danger", "Lewat tempo"],
    void: ["danger", "Dibatalkan"],
  };
  const [tone, label] = map[value] ?? ["info", value];
  return <Status tone={tone}>{label}</Status>;
}

export function PinField({
  value,
  onChange,
  hint,
}: {
  value: string;
  onChange: (v: string) => void;
  hint?: string;
}) {
  return (
    <div className="pin-box">
      {hint && <p className="form-error">{hint}</p>}
      <Field label="PIN Pemilik (6 angka)">
        <Input
          aria-label="PIN Pemilik"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        />
      </Field>
    </div>
  );
}

/** Tombol unduh CSV dari server (kesalahan tampil sebagai pesan, bukan berkas rusak). */
export function DownloadButton({
  path,
  query,
  children,
}: {
  path: string;
  query?: Record<string, string>;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await download(path, query);
          toast.success("File CSV berhasil diunduh.");
        } catch (e) {
          toast.error(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
    </Button>
  );
}

/** Angka rupiah/kuantitas dari kotak isian: "12.500" atau "12500" -> 12500, selain itu null. */
export const toMoney = (s: string): number | null =>
  /^\d{1,12}$/.test(s.replace(/[.\s]/g, "")) ? Number(s.replace(/[.\s]/g, "")) : null;
/** Kuantitas "2,5" / "2.5" -> "2.5" bila valid (maks 3 desimal), selain itu null. */
export const toQty = (s: string): string | null => {
  const v = s.trim().replace(",", ".");
  return /^\d{1,9}(\.\d{1,3})?$/.test(v) && Number(v) > 0 ? v : null;
};
export const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
