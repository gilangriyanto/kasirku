import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { dateTime, METHOD_LABEL, rupiah } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Page } from "@/lib/types";
import { CorrectOpeningDialog, OpeningImportDialog } from "./saldo-awal";
import { Add, Button, Confirm, Field, Heading, Input, Modal, Select, Status } from "./ui";
import { useDebounced } from "./kasir/use-debounced";
import { FormError, PayStatus, ServerTable, toMoney, useWrite } from "./ops/kit";

const PER = 15;
const GROUPS = [
  { value: "umum", label: "Umum" },
  { value: "teknisi", label: "Teknisi" },
  { value: "kontraktor", label: "Kontraktor" },
];

type Party = {
  id: number;
  name: string;
  phone: string;
  address: string;
  active: boolean;
  balance: number;
  has_transactions: boolean;
  price_group?: string;
  credit_limit?: number | null;
};
type Invoice = {
  id: number;
  invoice_no?: string;
  po_no?: string;
  sold_at?: string;
  purchased_at?: string;
  due_date: string | null;
  total: number;
  returned_total: number;
  paid_total: number;
  open: number;
  pay_status: string;
  is_opening?: boolean;
};
type Detail = {
  customer?: Party;
  supplier?: Party;
  invoices: Invoice[];
  payments: {
    id: number;
    amount: number;
    method: string;
    paid_at: string;
    invoice_no?: string;
    po_no?: string;
    user_name: string | null;
  }[];
  history: {
    id: number;
    invoice_no?: string;
    po_no?: string;
    sold_at?: string;
    purchased_at?: string;
    method?: string;
    total: number;
    status?: string;
  }[];
  overdue_count: number;
  overdue_amount: number;
};

/** Tanggal jatuh tempo yang aman: kosong = "—", tidak pernah "Invalid Date". */
const dueText = (d: string | null | undefined) => {
  if (!d || !/^\d{4}-\d{2}-\d{2}/.test(d)) return "—";
  const date = new Date(d.slice(0, 10) + "T00:00:00");
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
};

export const Customers = () => <People supplier={false} />;
export const Suppliers = () => <People supplier />;

function People({ supplier }: { supplier: boolean }) {
  const { user } = useSession();
  const owner = user?.role === "owner";
  const kind = supplier ? "suppliers" : "customers";
  const name = supplier ? "Supplier" : "Pelanggan";
  const qc = useQueryClient();
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [group, setGroup] = useState("");
  const [active, setActive] = useState("1");
  const [edit, setEdit] = useState<Party | "new" | null>(null);
  const [detail, setDetail] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  const q = useDebounced(term.trim(), 300);
  const query = { q, group, active, page, per_page: PER };
  const list = useQuery({
    queryKey: [kind, query],
    queryFn: () => api.get<Page<Party>>(kind, query),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: [kind] });
    void qc.invalidateQueries({ queryKey: ["party-detail"] });
    void qc.invalidateQueries({ queryKey: ["suppliers-all"] });
    void qc.invalidateQueries({ queryKey: ["pos-customers"] });
  };
  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };
  const act = async (path: string, body: unknown, ok: string) => {
    try {
      await api.post(path, body);
      toast.success(ok);
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <>
      <Heading
        title={name}
        description={
          supplier
            ? "Kelola pemasok, riwayat pembelian, dan hutang toko."
            : "Kenali pelanggan, pantau riwayat belanja dan pembayaran bon."
        }
        action={
          (owner || !supplier) && (
            <>
              {owner && (
                <Button variant="outline" onClick={() => setImporting(true)}>
                  Import CSV
                </Button>
              )}
              <Add onClick={() => setEdit("new")}>Tambah {name}</Add>
            </>
          )
        }
      />
      {importing && (
        <OpeningImportDialog
          supplier={supplier}
          onClose={() => setImporting(false)}
          onDone={refresh}
        />
      )}
      <ServerTable
        headers={[
          "Nama",
          "Telepon",
          "Alamat",
          ...(supplier ? [] : ["Grup Harga", "Batas Bon"]),
          supplier ? "Hutang" : "Bon / Piutang",
          "Status",
          "Aksi",
        ]}
        total={list.data?.total ?? 0}
        page={page}
        perPage={PER}
        onPage={setPage}
        loading={list.isFetching}
        error={list.isError ? errorMessage(list.error) : ""}
        onRow={(key) => setDetail(Number(key))}
        tools={
          <>
            <div className="search-box">
              <Search size={17} />
              <Input
                aria-label={"Cari " + name.toLowerCase()}
                placeholder="Cari nama atau telepon..."
                value={term}
                onChange={(e) => reset(() => setTerm(e.target.value))}
              />
            </div>
            {!supplier && (
              <Select
                label="Filter grup harga"
                value={group}
                onChange={(v) => reset(() => setGroup(v))}
                options={[{ value: "", label: "Semua grup" }, ...GROUPS]}
              />
            )}
            {owner && (
              <Select
                label="Filter status data"
                value={active}
                onChange={(v) => reset(() => setActive(v))}
                options={[
                  { value: "1", label: "Aktif" },
                  { value: "0", label: "Nonaktif" },
                  { value: "all", label: "Semua" },
                ]}
              />
            )}
          </>
        }
        rows={(list.data?.items ?? []).map((p) => ({
          key: p.id,
          cells: [
            <strong>{p.name}</strong>,
            p.phone || "—",
            p.address || "—",
            ...(supplier
              ? []
              : [
                  GROUPS.find((g) => g.value === p.price_group)?.label ?? "—",
                  p.credit_limit ? rupiah(p.credit_limit) : "Tanpa batas",
                ]),
            <strong>{rupiah(p.balance)}</strong>,
            !p.active ? (
              <Status tone="danger">Nonaktif</Status>
            ) : p.balance > 0 ? (
              <Status tone="warning">Ada saldo</Status>
            ) : (
              <Status tone="success">Lunas</Status>
            ),
            <div className="row-actions" onClick={(e) => e.stopPropagation()}>
              {owner && (
                <>
                  <Button
                    variant="outline"
                    aria-label={"Edit " + p.name}
                    onClick={() => setEdit(p)}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    aria-label={(p.active ? "Nonaktifkan " : "Aktifkan ") + p.name}
                    onClick={() =>
                      void act(
                        `${kind}/${p.id}/active`,
                        { active: !p.active },
                        "Status diperbarui.",
                      )
                    }
                  >
                    {p.active ? "Nonaktifkan" : "Aktifkan"}
                  </Button>
                  <Confirm
                    title={"Hapus " + p.name + "?"}
                    onConfirm={() => void act(`${kind}/${p.id}/delete`, {}, name + " dihapus.")}
                  >
                    <Button variant="outline" aria-label={"Hapus " + p.name}>
                      Hapus
                    </Button>
                  </Confirm>
                </>
              )}
            </div>,
          ],
        }))}
      />
      {edit && (
        <PartyForm
          supplier={supplier}
          owner={owner}
          party={edit === "new" ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={refresh}
        />
      )}
      {detail !== null && (
        <PartyDetail
          supplier={supplier}
          owner={owner}
          id={detail}
          onClose={() => setDetail(null)}
          onChanged={refresh}
        />
      )}
    </>
  );
}

// ------------------------------------------------------------------ form

function PartyForm({
  supplier,
  owner,
  party,
  onClose,
  onSaved,
}: {
  supplier: boolean;
  owner: boolean;
  party: Party | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const w = useWrite();
  const kind = supplier ? "suppliers" : "customers";
  const [f, setF] = useState({
    name: party?.name ?? "",
    phone: party?.phone ?? "",
    address: party?.address ?? "",
    group: party?.price_group ?? "umum",
    limit: party?.credit_limit ? String(party.credit_limit) : "",
  });
  const [local, setLocal] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocal("");
    if (!f.name.trim()) return setLocal("Nama wajib diisi.");
    if (f.limit.trim() && (toMoney(f.limit) === null || Number(f.limit.replace(/[.\s]/g, "")) <= 0))
      return setLocal("Batas bon harus angka lebih dari 0 (kosongkan untuk tanpa batas).");
    const body = {
      name: f.name.trim(),
      phone: f.phone.trim(),
      address: f.address.trim(),
      ...(!supplier && owner
        ? {
            price_group: f.group,
            credit_limit: f.limit.trim() ? Number(f.limit.replace(/[.\s]/g, "")) : "",
          }
        : {}),
    };
    const r = await w.run(party ? `${kind}/${party.id}` : kind, body);
    if (r) {
      toast.success("Data berhasil disimpan.");
      onSaved();
      onClose();
    }
  };
  const title = supplier ? "Supplier" : "Pelanggan";
  return (
    <Modal
      title={(party ? "Edit " : "Tambah ") + title}
      description="Isi data dasar. Saldo bon/hutang dihitung otomatis dari faktur."
      open
      onClose={() => !w.busy && onClose()}
    >
      <form onSubmit={submit}>
        <Field label="Nama">
          <Input aria-label="Nama" value={f.name} onChange={(e) => set("name", e.target.value)} />
        </Field>
        <Field label="Telepon">
          <Input
            aria-label="Telepon"
            value={f.phone}
            onChange={(e) => set("phone", e.target.value)}
          />
        </Field>
        <Field label="Alamat">
          <Input
            aria-label="Alamat"
            value={f.address}
            onChange={(e) => set("address", e.target.value)}
          />
        </Field>
        {!supplier && owner && (
          <>
            <Field label="Grup harga">
              <Select
                label="Grup harga"
                value={f.group}
                onChange={(v) => set("group", v)}
                options={GROUPS}
              />
            </Field>
            <Field label="Batas bon (Rp, kosong = tanpa batas)">
              <Input
                aria-label="Batas bon"
                inputMode="numeric"
                value={f.limit}
                onChange={(e) => set("limit", e.target.value)}
              />
            </Field>
          </>
        )}
        {!supplier && !owner && (
          <p className="field-hint">Grup harga dan batas bon hanya dapat diatur oleh Pemilik.</p>
        )}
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

// ------------------------------------------------------------------ detail + bayar

type PayResult = { allocations: { id: number; amount: number }[]; balance: number };

function PartyDetail({
  supplier,
  owner,
  id,
  onClose,
  onChanged,
}: {
  supplier: boolean;
  owner: boolean;
  id: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const kind = supplier ? "suppliers" : "customers";
  const detail = useQuery({
    queryKey: ["party-detail", kind, id],
    queryFn: () => api.get<Detail>(`${kind}/${id}/invoices`),
    retry: false,
  });
  const w = useWrite();
  const [correcting, setCorrecting] = useState<Invoice | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [local, setLocal] = useState("");
  const [result, setResult] = useState<{
    lines: { no: string; amount: number }[];
    balance: number;
  } | null>(null);
  const d = detail.data;
  const party = d?.customer ?? d?.supplier;
  const noOf = (i: { invoice_no?: string; po_no?: string }) => i.invoice_no ?? i.po_no ?? "—";
  const dateOf = (i: { sold_at?: string; purchased_at?: string }) =>
    i.sold_at ?? i.purchased_at ?? null;
  const canPay = supplier ? owner : true;
  const balance = party?.balance ?? 0;

  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocal("");
    setResult(null);
    const n = toMoney(amount);
    if (n === null || n <= 0)
      return setLocal("Isi jumlah pembayaran dengan angka lebih dari 0, contoh 150000.");
    if (n > balance)
      return setLocal(
        `Jumlah melebihi saldo ${rupiah(balance)}. Isi jumlah yang tidak lebih dari saldo.`,
      );
    const r = await w.run<PayResult>(`debts/${kind}/${id}/pay`, { amount: n, method });
    if (r && d) {
      const map = new Map(d.invoices.map((i) => [i.id, noOf(i)]));
      setResult({
        lines: r.allocations.map((a) => ({ no: map.get(a.id) ?? "#" + a.id, amount: a.amount })),
        balance: r.balance,
      });
      setAmount("");
      toast.success("Pembayaran dicatat.");
      void detail.refetch();
      onChanged();
    }
  };

  return (
    <Modal
      title={party ? party.name : supplier ? "Supplier" : "Pelanggan"}
      description={
        supplier
          ? "Faktur tempo, pembayaran, dan riwayat pembelian."
          : "Faktur bon, pembayaran, dan riwayat belanja."
      }
      wide
      open
      onClose={() => !w.busy && onClose()}
    >
      {detail.isError && <FormError message={errorMessage(detail.error)} />}
      {d && party && (
        <>
          <div className="mini-stats">
            <div className="panel mini-stat">
              <span>{supplier ? "Sisa hutang" : "Sisa bon"}</span>
              <strong>{rupiah(balance)}</strong>
            </div>
            <div className="panel mini-stat">
              <span>Faktur lewat tempo</span>
              <strong>{d.overdue_count}</strong>
            </div>
            <div className="panel mini-stat">
              <span>Nilai lewat tempo</span>
              <strong>{rupiah(d.overdue_amount)}</strong>
            </div>
            {!supplier && (
              <div className="panel mini-stat">
                <span>Batas bon</span>
                <strong>{party.credit_limit ? rupiah(party.credit_limit) : "Tanpa batas"}</strong>
              </div>
            )}
          </div>

          {canPay && balance > 0 && (
            <form
              onSubmit={pay}
              style={{
                display: "flex",
                gap: 8,
                alignItems: "flex-end",
                flexWrap: "wrap",
                margin: "10px 0",
              }}
            >
              <Field label={supplier ? "Bayar hutang (Rp)" : "Bayar bon (Rp)"}>
                <Input
                  aria-label="Jumlah pembayaran"
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </Field>
              <Field label="Metode">
                <Select
                  label="Metode pembayaran"
                  value={method}
                  onChange={setMethod}
                  options={[
                    { value: "cash", label: "Tunai" },
                    { value: "transfer", label: "Transfer" },
                    { value: "qris", label: "QRIS" },
                  ]}
                />
              </Field>
              <Button type="button" variant="outline" onClick={() => setAmount(String(balance))}>
                Lunasi semua
              </Button>
              <Button type="submit" disabled={w.busy}>
                {w.busy ? "Menyimpan…" : "Catat Pembayaran"}
              </Button>
            </form>
          )}
          <p className="field-hint">
            {supplier
              ? "Pembayaran dialokasikan ke faktur dengan jatuh tempo terdekat lebih dulu."
              : "Pembayaran dialokasikan ke faktur tertua lebih dulu."}
          </p>
          <FormError message={local || w.error} uncertain={!local && w.uncertain} />
          {result && (
            <div className="panel" role="status" style={{ padding: 10, margin: "8px 0" }}>
              <strong>Alokasi pembayaran:</strong>
              {result.lines.map((l) => (
                <div key={l.no}>
                  {l.no}: {rupiah(l.amount)}
                </div>
              ))}
              <div>
                Sisa saldo sekarang: <strong>{rupiah(result.balance)}</strong>
              </div>
            </div>
          )}

          <h4 style={{ margin: "12px 0 4px" }}>{supplier ? "Faktur tempo" : "Faktur bon"}</h4>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Faktur</th>
                  <th>Tanggal</th>
                  <th>Jatuh Tempo</th>
                  <th>Total</th>
                  <th>Retur</th>
                  <th>Dibayar</th>
                  <th>Sisa</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {d.invoices.length === 0 && (
                  <tr>
                    <td colSpan={8}>Belum ada faktur.</td>
                  </tr>
                )}
                {d.invoices.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <strong>{noOf(i)}</strong>
                      {i.is_opening && (
                        <div>
                          <small className="field-hint">Saldo awal</small>{" "}
                          {owner && i.paid_total === 0 && i.returned_total === 0 ? (
                            <Button
                              variant="outline"
                              aria-label="Koreksi saldo awal"
                              onClick={() => setCorrecting(i)}
                            >
                              Koreksi
                            </Button>
                          ) : (
                            <small className="field-hint">
                              sudah ada pembayaran: tidak bisa dikoreksi
                            </small>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="nowrap">{dateTime(dateOf(i))}</td>
                    <td className="nowrap">{dueText(i.due_date)}</td>
                    <td className="nowrap">{rupiah(i.total)}</td>
                    <td className="nowrap">{i.returned_total ? rupiah(i.returned_total) : "—"}</td>
                    <td className="nowrap">{rupiah(i.paid_total)}</td>
                    <td className="nowrap">
                      <strong>{rupiah(i.open)}</strong>
                    </td>
                    <td>
                      <PayStatus value={i.pay_status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h4 style={{ margin: "12px 0 4px" }}>Riwayat pembayaran</h4>
          {d.payments.length === 0 ? (
            <p className="field-hint">Belum ada pembayaran.</p>
          ) : (
            d.payments.slice(0, 20).map((p) => (
              <p key={p.id} className="field-hint">
                {dateTime(p.paid_at)} · {noOf(p)} · {rupiah(p.amount)} ·{" "}
                {METHOD_LABEL[p.method] ?? p.method} · {p.user_name ?? "—"}
              </p>
            ))
          )}
          <h4 style={{ margin: "12px 0 4px" }}>
            {supplier ? "Riwayat pembelian" : "Riwayat belanja"}
          </h4>
          {d.history.length === 0 ? (
            <p className="field-hint">Belum ada transaksi.</p>
          ) : (
            d.history.slice(0, 20).map((h) => (
              <p key={h.id} className="field-hint">
                {dateTime(dateOf(h))} · {noOf(h)} · {rupiah(h.total)}
                {h.method ? " · " + (METHOD_LABEL[h.method] ?? h.method) : ""}
                {h.status === "void" ? " · dibatalkan" : ""}
              </p>
            ))
          )}
        </>
      )}
      <div className="modal-actions">
        <Button variant="outline" onClick={onClose}>
          Tutup
        </Button>
      </div>
      {correcting && (
        <CorrectOpeningDialog
          supplier={supplier}
          invoice={{
            id: correcting.id,
            document: noOf(correcting),
            total: correcting.total,
            due_date: correcting.due_date,
          }}
          onClose={() => setCorrecting(null)}
          onDone={() => {
            void detail.refetch();
            onChanged();
          }}
        />
      )}
    </Modal>
  );
}
