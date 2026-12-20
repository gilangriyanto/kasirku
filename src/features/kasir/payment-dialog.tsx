import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Banknote, Check, QrCode, RefreshCw } from "lucide-react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { METHOD_LABEL, rupiah } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { SaleResult } from "@/lib/types";
import { Button, Field, Input, Modal, TabsBar } from "../ui";
import { quotePayload, salePayload, type CartState } from "./cart";
import { useCart } from "./cart-store";
import { parseMoney } from "./shift-panel";

type Method = "cash" | "qris" | "transfer" | "bon";
const TABS: { m: Method; label: string }[] = [
  { m: "cash", label: "Tunai" },
  { m: "qris", label: "QRIS" },
  { m: "transfer", label: "Transfer" },
  { m: "bon", label: "Bon" },
];

/**
 * Pembayaran. Semua angka (total, diskon, PPN, pembulatan) datang dari server lewat "hitung ulang" untuk metode yang dipilih;
 * kembalian di sini hanya pratinjau (struk memakai angka dari server). Tombol bayar nonaktif selama proses. Bila koneksi putus
 * saat membayar, hasilnya TIDAK pasti: tombol "Coba lagi" memakai Idempotency-Key yang sama sehingga tidak bisa tercatat ganda.
 */
export function PaymentDialog({
  open,
  onClose,
  cart,
  onPaid,
  onPickCustomer,
}: {
  open: boolean;
  onClose: () => void;
  cart: CartState;
  onPaid: (sale: SaleResult) => void;
  onPickCustomer: () => void;
}) {
  const { user, settings } = useSession();
  const { attempt, persistAttempt, clear } = useCart();
  const [method, setMethod] = useState<Method>("cash");
  const [received, setReceived] = useState("");
  const [ref, setRef] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);

  useEffect(() => {
    if (open) {
      setError("");
      setPin("");
    }
  }, [open]);

  const qp = quotePayload(cart, method);
  const quote = useQuery({
    queryKey: ["quote-pay", JSON.stringify(qp)],
    queryFn: ({ signal }) =>
      api.post<SaleResult>("sales/quote", qp, { noIdempotency: true, signal }),
    enabled: open && cart.lines.length > 0,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 0,
  });
  const q = quote.data;
  const total = q?.total ?? 0;
  const needsPin = user?.role !== "owner" && (q?.needs_pin?.length ?? 0) > 0;
  const recv = parseMoney(received);
  const refRequired = method === "transfer" && settings.require_transfer_ref !== "0";
  const blocked =
    !q ||
    quote.isError ||
    quote.isPlaceholderData ||
    (method === "cash" && (recv === null || recv < total)) ||
    (method === "bon" && !cart.customer) ||
    (refRequired && !ref.trim()) ||
    (needsPin && !/^\d{6}$/.test(pin));

  const pay = async () => {
    if (busy || blocked) return;
    const payload = salePayload(cart, {
      method,
      received: recv ?? 0,
      payment_ref: method === "qris" || method === "transfer" ? ref.trim() : undefined,
      owner_pin: needsPin ? pin : undefined,
    });
    const key = attempt.keyFor(payload);
    persistAttempt();
    setBusy(true);
    setError("");
    try {
      const sale = await api.post<SaleResult>("sales", payload, { idempotencyKey: key });
      attempt.done();
      clear();
      setUncertain(false);
      setReceived("");
      setRef("");
      setPin("");
      onPaid(sale);
    } catch (e) {
      if (e instanceof ApiError && e.uncertain) {
        setUncertain(true);
        setError(e.message);
      } else {
        setUncertain(false);
        setError(errorMessage(e));
        if (e instanceof ApiError && e.kind === "pin") setPin("");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Pembayaran" open={open} onClose={() => !busy && onClose()}>
      <div className="payment-total">
        <span>Total pembayaran</span>
        <strong>{q ? rupiah(total) : "…"}</strong>
      </div>
      {q && (q.discount > 0 || q.tax > 0 || q.rounding !== 0) && (
        <p className="field-hint">
          Subtotal {rupiah(q.subtotal)}
          {q.discount > 0 ? ` − diskon ${rupiah(q.discount)}` : ""}
          {q.tax > 0 ? ` + PPN ${rupiah(q.tax)}` : ""}
          {q.rounding !== 0
            ? ` ${q.rounding > 0 ? "+" : "−"} pembulatan ${rupiah(Math.abs(q.rounding))}`
            : ""}
        </p>
      )}
      {quote.isError && (
        <p className="form-error" role="alert">
          {errorMessage(quote.error)}
        </p>
      )}
      <TabsBar
        tabs={TABS.map((t) => t.label)}
        active={TABS.find((t) => t.m === method)!.label}
        onChange={(v) => {
          setMethod(TABS.find((t) => t.label === v)!.m);
          setError("");
        }}
      />
      {method === "cash" && (
        <>
          <Field label="Uang diterima (Rp)">
            <Input
              autoFocus
              inputMode="numeric"
              aria-label="Uang diterima"
              value={received}
              placeholder={q ? String(total) : ""}
              onChange={(e) => setReceived(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void pay()}
            />
          </Field>
          <div className="quick-cash">
            {[50000, 100000].map((n) => (
              <Button key={n} variant="outline" onClick={() => setReceived(String(n))}>
                {rupiah(n)}
              </Button>
            ))}
            <Button variant="outline" disabled={!q} onClick={() => setReceived(String(total))}>
              Uang Pas
            </Button>
          </div>
          <div className="total-row">
            <span>Kembalian (pratinjau)</span>
            <strong>{recv !== null && q ? rupiah(Math.max(0, recv - total)) : "—"}</strong>
          </div>
          {recv !== null && q && recv < total && (
            <p className="field-hint">Uang diterima masih kurang {rupiah(total - recv)}.</p>
          )}
        </>
      )}
      {method === "qris" && (
        <>
          <div className="payment-info">
            <QrCode size={32} />
            <h3>QRIS</h3>
            <p>Minta pelanggan memindai QRIS toko. Tekan konfirmasi hanya setelah dana masuk.</p>
          </div>
          <Field label="Nomor referensi (opsional)">
            <Input
              aria-label="Nomor referensi QRIS"
              maxLength={60}
              value={ref}
              onChange={(e) => setRef(e.target.value)}
            />
          </Field>
        </>
      )}
      {method === "transfer" && (
        <>
          <div className="payment-info">
            <Banknote size={32} />
            <h3>Transfer bank</h3>
            <p>Cek bukti transfer pelanggan, lalu isi nomor referensinya.</p>
          </div>
          <Field
            label={refRequired ? "Nomor referensi transfer (wajib)" : "Nomor referensi transfer"}
          >
            <Input
              aria-label="Nomor referensi transfer"
              maxLength={60}
              value={ref}
              onChange={(e) => setRef(e.target.value)}
            />
          </Field>
        </>
      )}
      {method === "bon" && (
        <>
          <Field label="Pelanggan bon">
            <Button variant="outline" className="w-full" onClick={onPickCustomer}>
              {cart.customer ? cart.customer.name : "Pilih pelanggan"}
            </Button>
          </Field>
          {cart.customer && (
            <p className="field-hint">
              Saldo bon sekarang {rupiah(cart.customer.balance)}
              {cart.customer.creditLimit !== null
                ? ` · batas bon ${rupiah(cart.customer.creditLimit)}`
                : ""}
              . Nominal transaksi ditambahkan ke piutang pelanggan.
            </p>
          )}
          {!cart.customer && <p className="form-error">Pilih pelanggan untuk pembayaran bon.</p>}
        </>
      )}
      {q?.warnings.map((w, i) => (
        <p key={i} className="form-error" role="status">
          ⚠ {w}
        </p>
      ))}
      {needsPin && (
        <div className="pin-box">
          {q?.needs_pin?.map((n, i) => (
            <p key={i} className="form-error">
              {n.message}
            </p>
          ))}
          <Field label="PIN Pemilik (6 angka)">
            <Input
              aria-label="PIN Pemilik"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {uncertain && (
        <p className="form-error" role="status">
          Belum diketahui apakah pembayaran ini sudah tercatat. Tekan "Coba lagi": sistem memakai
          kunci transaksi yang sama, jadi tidak akan tercatat dua kali. Jangan membuat transaksi
          baru dulu; bila ragu, cek di "Transaksi saya".
        </p>
      )}
      <Button className="pay-button" disabled={busy || blocked} onClick={() => void pay()}>
        {uncertain ? <RefreshCw size={18} /> : <Check size={18} />}
        {busy
          ? "Memproses…"
          : uncertain
            ? "Coba lagi (kunci sama)"
            : method === "bon"
              ? "Simpan Bon"
              : method === "cash"
                ? "Selesaikan Pembayaran"
                : `Konfirmasi ${METHOD_LABEL[method]} Lunas`}
      </Button>
    </Modal>
  );
}
