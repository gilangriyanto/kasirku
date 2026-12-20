import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock3, ListChecks, Lock, Printer } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { dateTime, METHOD_LABEL, rupiah } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { SaleResult, ShiftCloseResult, ShiftSummary } from "@/lib/types";
import { Button, Field, Input, Modal } from "../ui";
import { Receipt } from "./receipt";

/** Angka rupiah dari isian: hanya digit. null bila kosong/tidak valid. */
export const parseMoney = (s: string): number | null =>
  /^\d{1,12}$/.test(s.replace(/[.\s]/g, "")) ? Number(s.replace(/[.\s]/g, "")) : null;

export function OpenShift({ onOpened }: { onOpened?: () => void }) {
  const { refresh, user } = useSession();
  const [cash, setCash] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async () => {
    const n = parseMoney(cash);
    if (n === null) return setError("Isi modal awal laci dengan angka (boleh 0).");
    setBusy(true);
    setError("");
    try {
      await api.post("shifts/open", { opening_cash: n });
      await refresh();
      toast.success("Shift dibuka. Selamat berjualan!");
      onOpened?.();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="panel" style={{ maxWidth: 460, margin: "40px auto", padding: 24 }}>
      <div className="panel-heading">
        <h3>
          <Clock3 size={19} />
          Buka shift kasir
        </h3>
      </div>
      <p>
        Halo, {user?.name}. Hitung uang tunai di laci, lalu isi sebagai modal awal. Penjualan baru
        bisa dibuat setelah shift dibuka.
      </p>
      <Field label="Modal awal di laci (Rp)">
        <Input
          autoFocus
          inputMode="numeric"
          aria-label="Modal awal laci"
          value={cash}
          placeholder="0"
          onChange={(e) => setCash(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !busy && void submit()}
        />
      </Field>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <Button className="w-full mt-3" disabled={busy} onClick={submit}>
        {busy ? "Membuka shift…" : "Buka Shift"}
      </Button>
    </div>
  );
}

/** Ringkasan shift berjalan: daftar transaksi kasir ini (cetak ulang struk). Sengaja TANPA uang tunai yang diharapkan. */
export function ShiftSummaryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings } = useSession();
  const [receipt, setReceipt] = useState<SaleResult | null>(null);
  const [loading, setLoading] = useState<number | null>(null);
  const q = useQuery({
    queryKey: ["shift-summary"],
    queryFn: () => api.get<ShiftSummary>("shifts/summary"),
    enabled: open,
    staleTime: 0,
  });
  const show = async (id: number) => {
    setLoading(id);
    try {
      setReceipt(await api.get<SaleResult>(`sales/${id}`));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoading(null);
    }
  };
  return (
    <>
      <Modal title="Transaksi saya di shift ini" open={open && !receipt} onClose={onClose}>
        {q.isPending && <p>Memuat…</p>}
        {q.isError && <p className="form-error">{errorMessage(q.error)}</p>}
        {q.data && !q.data.sales.length && <p>Belum ada transaksi di shift ini.</p>}
        {q.data?.sales.map((s) => (
          <div className="held-row" key={s.id}>
            <div>
              <strong>{s.invoice_no}</strong>
              <p>
                {dateTime(s.sold_at)} · {METHOD_LABEL[s.method] ?? s.method} · {s.item_count} produk
                {s.customer_name ? " · " + s.customer_name : ""}
                {s.status === "void" ? " · DIBATALKAN" : ""}
              </p>
            </div>
            <strong>{rupiah(s.total)}</strong>
            <Button variant="outline" disabled={loading === s.id} onClick={() => void show(s.id)}>
              <Printer size={15} />
              Struk
            </Button>
          </div>
        ))}
        <p className="field-hint">
          Total uang tunai yang diharapkan sengaja tidak ditampilkan: hitung uang di laci lebih dulu
          saat menutup shift.
        </p>
      </Modal>
      <Modal title="Struk" open={!!receipt} onClose={() => setReceipt(null)}>
        {receipt && <Receipt sale={receipt} settings={settings} copy />}
        <div className="modal-actions">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer size={16} />
            Cetak Ulang Struk
          </Button>
          <Button onClick={() => setReceipt(null)}>Kembali</Button>
        </div>
      </Modal>
    </>
  );
}

/** Tutup shift dengan blind count: hitungan fisik diisi lebih dulu; selisih baru tampil setelah dikirim. */
export function CloseShiftDialog({
  open,
  onClose,
  cartHasItems,
}: {
  open: boolean;
  onClose: () => void;
  cartHasItems?: boolean;
}) {
  const { refresh } = useSession();
  const qc = useQueryClient();
  const [counted, setCounted] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ShiftCloseResult | null>(null);
  const reset = () => {
    const closed = result !== null;
    setCounted("");
    setError("");
    setResult(null);
    onClose();
    // Sesi baru dimuat ulang SETELAH hasil tutup shift dibaca: begitu shift dianggap tertutup, halaman kasir
    // diganti layar "Buka Shift" dan dialog hasil ikut hilang sebelum sempat terbaca.
    if (closed) void refresh();
  };
  const submit = async () => {
    const n = parseMoney(counted);
    if (n === null) return setError("Isi jumlah uang fisik di laci dengan angka.");
    setBusy(true);
    setError("");
    try {
      setResult(await api.post<ShiftCloseResult>("shifts/close", { counted_cash: n }));
      void qc.invalidateQueries({ queryKey: ["shift-summary"] });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Tutup shift" open={open} onClose={result ? reset : onClose}>
      {!result ? (
        <>
          <p>
            Hitung semua uang tunai di laci, lalu isi jumlahnya. Selisih terhadap catatan sistem
            baru ditampilkan setelah Anda mengirim hitungan.
          </p>
          {cartHasItems && (
            <p className="form-error">
              Keranjang belum kosong. Selesaikan atau tahan transaksi itu sebelum menutup shift.
            </p>
          )}
          <Field label="Uang fisik di laci (Rp)">
            <Input
              autoFocus
              inputMode="numeric"
              aria-label="Uang fisik di laci"
              value={counted}
              onChange={(e) => setCounted(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !busy && void submit()}
            />
          </Field>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <Button variant="outline" onClick={onClose}>
              Batal
            </Button>
            <Button variant="destructive" disabled={busy} onClick={submit}>
              <Lock size={15} />
              {busy ? "Menutup…" : "Tutup Shift"}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="payment-total">
            <span>Uang fisik Anda</span>
            <strong>{rupiah(result.counted)}</strong>
          </div>
          <div className="total-row">
            <span>Seharusnya menurut sistem</span>
            <strong>{rupiah(result.expected)}</strong>
          </div>
          <div className="total-row">
            <span>Selisih</span>
            <strong>
              {result.difference === 0
                ? "Pas"
                : (result.difference > 0 ? "Lebih " : "Kurang ") +
                  rupiah(Math.abs(result.difference))}
            </strong>
          </div>
          {result.difference !== 0 && (
            <p>Selisih sudah tercatat. Laporkan ke Pemilik bila perlu.</p>
          )}
          <div className="modal-actions">
            <Button onClick={reset}>Selesai</Button>
          </div>
        </>
      )}
    </Modal>
  );
}

/** Halaman /shift: shift berjalan + tombol yang sama dengan di layar Kasir. */
export function ShiftPage() {
  const { shift } = useSession();
  const [summary, setSummary] = useState(false);
  const [close, setClose] = useState(false);
  if (!shift) return <OpenShift />;
  return (
    <div className="panel" style={{ maxWidth: 560, padding: 24 }}>
      <div className="panel-heading">
        <h3>
          <Clock3 size={19} />
          Shift berjalan
        </h3>
      </div>
      <p>
        Dibuka {dateTime(shift.opened_at)} · modal awal {rupiah(shift.opening_cash)}
      </p>
      <div className="modal-actions" style={{ justifyContent: "flex-start" }}>
        <Button variant="outline" onClick={() => setSummary(true)}>
          <ListChecks size={16} />
          Transaksi saya
        </Button>
        <Button variant="destructive" onClick={() => setClose(true)}>
          <Lock size={16} />
          Tutup Shift
        </Button>
      </div>
      <ShiftSummaryDialog open={summary} onClose={() => setSummary(false)} />
      <CloseShiftDialog open={close} onClose={() => setClose(false)} />
    </div>
  );
}
