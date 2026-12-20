import { useEffect, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Printer, RotateCcw, Search, Ban } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { dateTime, METHOD_LABEL, qtyText, rupiah } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { SaleItem, SaleResult, SalesPage } from "@/lib/types";
import { Button, Field, Heading, Input, Modal, Select, Status } from "./ui";
import { Receipt } from "./kasir/receipt";
import { useDebounced } from "./kasir/use-debounced";
import {
  CashSourcePicker,
  DownloadButton,
  FormError,
  PayStatus,
  PinField,
  ServerTable,
  useWrite,
} from "./ops/kit";

type User = { id: number; name: string; role: string; active: boolean };

/** Riwayat Transaksi: semua angka dari server; retur/void lewat API dengan PIN sesuai pengaturan Pemilik. */
export function History() {
  const { user } = useSession();
  const owner = user?.role === "owner";
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [method, setMethod] = useState("");
  const [cashier, setCashier] = useState("");
  const [status, setStatus] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<number | null>(null);
  const q = useDebounced(term.trim(), 300);

  const users = useQuery({
    queryKey: ["users-all"],
    queryFn: () => api.get<User[]>("users"),
    enabled: owner,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const query = { from, to, method, cashier_id: cashier, status, q, page, per_page: 15 };
  const list = useQuery({
    queryKey: ["sales", query],
    queryFn: () => api.get<SalesPage>("sales", query),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };
  const s = list.data?.summary;

  return (
    <>
      <Heading
        title="Riwayat Transaksi"
        description="Telusuri setiap transaksi, cetak ulang struk, dan kelola retur."
        action={
          owner ? (
            <div className="heading-actions">
              <DownloadButton
                path="sales"
                query={{ format: "csv", from, to, method, cashier_id: cashier, status, q }}
              >
                <Download size={15} />
                Export CSV
              </DownloadButton>
            </div>
          ) : undefined
        }
      />
      <div className="filter-panel">
        <Field label="Dari tanggal">
          <Input
            aria-label="Dari tanggal"
            type="date"
            value={from}
            onChange={(e) => reset(() => setFrom(e.target.value))}
          />
        </Field>
        <Field label="Sampai tanggal">
          <Input
            aria-label="Sampai tanggal"
            type="date"
            value={to}
            onChange={(e) => reset(() => setTo(e.target.value))}
          />
        </Field>
        <Field label="Metode bayar">
          <Select
            label="Metode bayar"
            value={method}
            onChange={(v) => reset(() => setMethod(v))}
            options={[
              { value: "", label: "Semua metode" },
              ...Object.entries(METHOD_LABEL).map(([value, label]) => ({ value, label })),
            ]}
          />
        </Field>
        {owner && (
          <Field label="Kasir">
            <Select
              label="Filter kasir"
              value={cashier}
              onChange={(v) => reset(() => setCashier(v))}
              options={[
                { value: "", label: "Semua kasir" },
                ...(users.data ?? []).map((u) => ({ value: String(u.id), label: u.name })),
              ]}
            />
          </Field>
        )}
        <Field label="Status">
          <Select
            label="Status transaksi"
            value={status}
            onChange={(v) => reset(() => setStatus(v))}
            options={[
              { value: "", label: "Semua status" },
              { value: "completed", label: "Selesai" },
              { value: "void", label: "Dibatalkan" },
            ]}
          />
        </Field>
      </div>
      {s && (
        <p className="field-hint" aria-live="polite">
          {s.completed} transaksi selesai · total {rupiah(s.gross)} · retur {rupiah(s.returned)} ·{" "}
          <strong>bersih {rupiah(s.net)}</strong>
          {s.voided > 0 ? ` · ${s.voided} dibatalkan (tidak dihitung)` : ""}
        </p>
      )}
      <ServerTable
        headers={[
          "No. Transaksi",
          "Tanggal",
          "Pelanggan",
          "Kasir",
          "Metode Bayar",
          "Total",
          "Status",
        ]}
        total={list.data?.total ?? 0}
        page={page}
        perPage={15}
        onPage={setPage}
        loading={list.isFetching}
        error={list.isError ? errorMessage(list.error) : ""}
        onRow={(id) => setDetail(Number(id))}
        tools={
          <div className="search-box">
            <Search size={17} />
            <Input
              aria-label="Cari transaksi"
              placeholder="Cari faktur atau pelanggan..."
              value={term}
              onChange={(e) => reset(() => setTerm(e.target.value))}
            />
          </div>
        }
        rows={(list.data?.items ?? []).map((r) => ({
          key: r.id,
          cells: [
            <strong>{r.invoice_no}</strong>,
            dateTime(r.sold_at),
            r.customer_name ?? "Umum",
            r.cashier_name,
            <span className="method-tag">{METHOD_LABEL[r.method] ?? r.method}</span>,
            <strong>{rupiah(r.net_total)}</strong>,
            r.status === "void" ? (
              <PayStatus value="void" />
            ) : r.returned_total > 0 ? (
              <Status tone="warning">Retur</Status>
            ) : r.method === "bon" ? (
              <PayStatus value={r.pay_status} />
            ) : (
              <Status tone="success">Lunas</Status>
            ),
          ],
        }))}
      />
      <SaleDetail id={detail} onClose={() => setDetail(null)} />
    </>
  );
}

function SaleDetail({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { settings, user } = useSession();
  const [returning, setReturning] = useState<SaleItem | null>(null);
  const [voiding, setVoiding] = useState(false);
  const q = useQuery({
    queryKey: ["sale", id],
    queryFn: () => api.get<SaleResult>(`sales/${id}`),
    enabled: id !== null,
    staleTime: 0,
    retry: false,
  });
  const sale = q.data;
  const owner = user?.role === "owner";
  const returnMode = settings["cashier_return"] ?? "pin";
  const voidMode = settings["cashier_void"] ?? "pin";
  const completed = sale?.status === "completed";
  const canReturn = completed && (owner || returnMode !== "off");
  const canVoid = completed && (owner || (voidMode !== "off" && !sale?.shift_closed));

  return (
    <>
      <Modal
        title={sale?.invoice_no ? "Detail " + sale.invoice_no : "Detail Transaksi"}
        open={id !== null && !returning && !voiding}
        onClose={onClose}
      >
        {q.isPending && <p>Memuat…</p>}
        {q.isError && <p className="form-error">{errorMessage(q.error)}</p>}
        {sale && (
          <>
            {sale.status === "void" && (
              <p className="form-error" role="status">
                Transaksi ini DIBATALKAN{sale.voided_by_name ? " oleh " + sale.voided_by_name : ""}.
                Alasan: {sale.void_reason}
              </p>
            )}
            <Receipt sale={sale} settings={settings} copy />
            {sale.method === "bon" && completed && (
              <p className="field-hint">
                Bon: dibayar {rupiah(sale.paid_total ?? 0)} dari{" "}
                {rupiah(sale.total - (sale.returned_total ?? 0))} ·{" "}
                <PayStatus value={sale.pay_status ?? ""} />
              </p>
            )}
            {completed && (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Barang</th>
                      <th>Terjual</th>
                      <th>Sudah diretur</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {sale.items.map((i) => {
                      const left = Number(i.qty) - Number(i.returned_qty ?? 0);
                      return (
                        <tr key={i.id}>
                          <td>{i.product_name}</td>
                          <td>{qtyText(i.qty)}</td>
                          <td>{qtyText(i.returned_qty ?? "0")}</td>
                          <td>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={!canReturn || left <= 0}
                              onClick={() => setReturning(i)}
                              aria-label={"Retur " + i.product_name}
                            >
                              <RotateCcw size={14} />
                              Retur
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {completed && !owner && returnMode === "off" && (
              <p className="field-hint">Retur hanya dapat dilakukan Pemilik.</p>
            )}
            {completed && !owner && sale.shift_closed && (
              <p className="field-hint">
                Shift transaksi ini sudah ditutup, jadi pembatalan hanya dapat dilakukan Pemilik.
              </p>
            )}
            <div className="modal-actions">
              <Button variant="outline" onClick={() => window.print()}>
                <Printer size={16} />
                Cetak Ulang (SALINAN)
              </Button>
              {completed && (
                <Button variant="destructive" disabled={!canVoid} onClick={() => setVoiding(true)}>
                  <Ban size={16} />
                  Batalkan Transaksi
                </Button>
              )}
            </div>
          </>
        )}
      </Modal>
      {sale && returning && (
        <ReturnDialog sale={sale} item={returning} onClose={() => setReturning(null)} />
      )}
      {sale && voiding && (
        <VoidDialog sale={sale} onClose={() => setVoiding(false)} onDone={onClose} />
      )}
    </>
  );
}

function useRefresh() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["sales"] });
    void qc.invalidateQueries({ queryKey: ["sale"] });
    void qc.invalidateQueries({ queryKey: ["pos-products"] });
    void qc.invalidateQueries({ queryKey: ["shift-summary"] });
  };
}

function ReturnDialog({
  sale,
  item,
  onClose,
}: {
  sale: SaleResult;
  item: SaleItem;
  onClose: () => void;
}) {
  const { user, settings } = useSession();
  const refresh = useRefresh();
  const w = useWrite();
  const left = Number(item.qty) - Number(item.returned_qty ?? 0);
  const [qty, setQty] = useState(qtyText(String(left)));
  const [note, setNote] = useState("");
  const [pin, setPin] = useState("");
  const [cashSource, setCashSource] = useState("");
  const needPin = user?.role !== "owner" && (settings["cashier_return"] ?? "pin") === "pin";
  const askSource = w.code === "cash_source_required";
  useEffect(() => {
    if (w.code === "pin_invalid" || w.code === "pin_required") setPin("");
  }, [w.code]);
  const v = qty.trim().replace(",", ".");
  const qtyOk = /^\d+(\.\d{1,3})?$/.test(v) && Number(v) > 0 && Number(v) <= left + 1e-9;
  const submit = async () => {
    if (!qtyOk)
      return w.setError(
        `Isi jumlah retur lebih dari 0 dan paling banyak ${qtyText(String(left))}.`,
      );
    if (needPin && !/^\d{6}$/.test(pin)) return w.setError("Isi PIN Pemilik 6 angka.");
    const r = await w.run<{ refund: number; debt_reduction: number; cash_refund: number }>(
      `sales/items/${item.id}/return`,
      {
        qty: v,
        note: note.trim(),
        ...(needPin ? { owner_pin: pin } : {}),
        ...(cashSource ? { cash_source: cashSource } : {}),
      },
    );
    if (r) {
      toast.success(
        r.debt_reduction > 0
          ? `Retur dicatat. Bon pelanggan berkurang ${rupiah(r.debt_reduction)}${r.cash_refund > 0 ? `, tunai kembali ${rupiah(r.cash_refund)}` : ""}.`
          : `Retur dicatat. Nilai retur ${rupiah(r.refund)}.`,
      );
      refresh();
      onClose();
    }
  };
  return (
    <Modal title={"Retur " + item.product_name} open onClose={() => !w.busy && onClose()}>
      <p className="field-hint">
        {sale.invoice_no}: terjual {qtyText(item.qty)}, bisa diretur {qtyText(String(left))}. Stok
        bertambah dan uang/bon disesuaikan otomatis oleh sistem.
      </p>
      <Field label="Jumlah retur">
        <Input
          aria-label="Jumlah retur"
          inputMode="decimal"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
        />
      </Field>
      <Field label="Catatan (opsional)">
        <Input
          aria-label="Catatan retur"
          maxLength={255}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
      {needPin && (
        <PinField value={pin} onChange={setPin} hint="Retur oleh kasir memerlukan PIN Pemilik." />
      )}
      {askSource && (
        <CashSourcePicker
          value={cashSource}
          onChange={setCashSource}
          allowOwnerCash={user?.role === "owner" || needPin}
        />
      )}
      <FormError message={w.error} uncertain={w.uncertain} />
      <div className="modal-actions">
        <Button variant="outline" disabled={w.busy} onClick={onClose}>
          Batal
        </Button>
        <Button disabled={w.busy} onClick={() => void submit()}>
          {w.busy ? "Memproses…" : "Simpan Retur"}
        </Button>
      </div>
    </Modal>
  );
}

function VoidDialog({
  sale,
  onClose,
  onDone,
}: {
  sale: SaleResult;
  onClose: () => void;
  onDone: () => void;
}) {
  const { user, settings } = useSession();
  const refresh = useRefresh();
  const w = useWrite();
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [cashSource, setCashSource] = useState("");
  const needPin = user?.role !== "owner" && (settings["cashier_void"] ?? "pin") === "pin";
  const askSource = w.code === "cash_source_required";
  useEffect(() => {
    if (w.code === "pin_invalid" || w.code === "pin_required") setPin("");
  }, [w.code]);
  const submit = async () => {
    if (!reason.trim()) return w.setError("Alasan pembatalan wajib diisi.");
    if (needPin && !/^\d{6}$/.test(pin)) return w.setError("Isi PIN Pemilik 6 angka.");
    const r = await w.run<{ cash_returned: number }>(`sales/${sale.id}/void`, {
      reason: reason.trim(),
      ...(needPin ? { owner_pin: pin } : {}),
      ...(cashSource ? { cash_source: cashSource } : {}),
    });
    if (r) {
      toast.success(
        "Transaksi dibatalkan. Stok dikembalikan" +
          (r.cash_returned > 0
            ? `, uang tunai ${rupiah(r.cash_returned)} dikembalikan dari laci.`
            : "."),
      );
      refresh();
      onClose();
      onDone();
    }
  };
  return (
    <Modal
      title={"Batalkan " + (sale.invoice_no ?? "transaksi")}
      open
      onClose={() => !w.busy && onClose()}
    >
      <p className="field-hint">
        Seluruh transaksi dibatalkan: stok dikembalikan dan catatan kas dikoreksi. Struk lama tetap
        tersimpan dengan tanda DIBATALKAN dan tindakan ini tercatat di audit log.
      </p>
      <Field label="Alasan pembatalan (wajib)">
        <Input
          aria-label="Alasan pembatalan"
          maxLength={255}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
      {needPin && (
        <PinField
          value={pin}
          onChange={setPin}
          hint="Pembatalan oleh kasir memerlukan PIN Pemilik."
        />
      )}
      {askSource && (
        <CashSourcePicker
          value={cashSource}
          onChange={setCashSource}
          allowOwnerCash={user?.role === "owner" || needPin}
        />
      )}
      <FormError message={w.error} uncertain={w.uncertain} />
      <div className="modal-actions">
        <Button variant="outline" disabled={w.busy} onClick={onClose}>
          Kembali
        </Button>
        <Button variant="destructive" disabled={w.busy} onClick={() => void submit()}>
          {w.busy ? "Memproses…" : "Batalkan Transaksi"}
        </Button>
      </div>
    </Modal>
  );
}
