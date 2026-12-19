import { useState } from "react";
import { toast } from "sonner";
import { useDemo } from "./store";
import { day, rupiah, uid, type Cash } from "@/lib/demo";
import { shiftExpected } from "@/lib/operations";
import {
  Heading,
  Add,
  Button,
  Input,
  Field,
  Modal,
  Select,
  DataTable,
  Export,
  Confirm,
  Status,
  useFilters,
} from "./ui";
export function CashPage() {
  const { data, setData } = useDemo();
  const f = useFilters();
  const [edit, setEdit] = useState<Cash | null>(null);
  const [error, setError] = useState("");
  const incoming = data.cash.filter((c) => c.type === "Masuk").reduce((n, c) => n + c.amount, 0);
  const outgoing = data.cash.filter((c) => c.type === "Keluar").reduce((n, c) => n + c.amount, 0);
  const sales = data.sales
    .filter((s) => s.method === "Tunai")
    .reduce((n, s) => n + s.total - s.returned, 0);
  return (
    <>
      <Heading
        title="Kas"
        description="Catat pemasukan dan pengeluaran di luar transaksi penjualan."
        action={
          <div className="heading-actions">
            <Export
              rows={data.cash
                .filter((c) =>
                  (c.note + " " + c.category).toLowerCase().includes((f.q ?? "").toLowerCase()),
                )
                .map((c) => ({
                  Tanggal: day(c.date),
                  Jenis: c.type,
                  Kategori: c.category,
                  Keterangan: c.note,
                  Jumlah: c.amount,
                }))}
              name="kas"
            />
            <Add
              onClick={() => {
                setError("");
                setEdit({
                  id: "",
                  date: new Date().toISOString(),
                  type: "Keluar",
                  category: "Operasional",
                  note: "",
                  amount: 0,
                });
              }}
            >
              Catat Kas
            </Add>
          </div>
        }
      />
      <div className="mini-stats">
        <div className="panel mini-stat">
          <span>Kas Masuk + Penjualan Tunai</span>
          <strong>{rupiah(incoming + sales)}</strong>
        </div>
        <div className="panel mini-stat">
          <span>Kas Keluar</span>
          <strong>{rupiah(outgoing)}</strong>
        </div>
        <div className="panel mini-stat">
          <span>Saldo Kas Berjalan</span>
          <strong>{rupiah(incoming + sales - outgoing)}</strong>
        </div>
      </div>
      <DataTable
        headers={["Tanggal", "Jenis", "Kategori", "Keterangan", "Jumlah", "Aksi"]}
        rows={data.cash.map((c) => ({
          key: c.id,
          search: c.note + " " + c.category,
          cells: [
            day(c.date),
            <Status tone={c.type === "Masuk" ? "success" : "warning"}>{c.type}</Status>,
            c.category,
            c.note,
            <strong>{rupiah(c.amount)}</strong>,
            <div className="row-actions">
              <Button
                variant="outline"
                onClick={() => {
                  setEdit({ ...c });
                  setError("");
                }}
              >
                Edit
              </Button>
              <Confirm
                title="Hapus catatan kas?"
                onConfirm={() => {
                  setData((d) => ({ ...d, cash: d.cash.filter((a) => a.id !== c.id) }));
                  toast.success("Catatan kas dihapus.");
                }}
              >
                <Button variant="outline">Hapus</Button>
              </Confirm>
            </div>,
          ],
        }))}
      />
      <Modal
        title={edit?.id ? "Edit Kas" : "Catat Kas"}
        open={!!edit}
        onClose={() => setEdit(null)}
      >
        {edit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (
                !edit.note.trim() ||
                !edit.category.trim() ||
                !Number.isFinite(edit.amount) ||
                edit.amount <= 0
              ) {
                setError("Isi kategori dan keterangan, serta jumlah lebih dari 0.");
                return;
              }
              setData((d) => ({
                ...d,
                cash: edit.id
                  ? d.cash.map((c) => (c.id === edit.id ? edit : c))
                  : [{ ...edit, id: uid("K") }, ...d.cash],
              }));
              setEdit(null);
              toast.success("Catatan kas disimpan.");
            }}
          >
            <Field label="Jenis kas">
              <Select
                label="Jenis kas"
                value={edit.type}
                onChange={(v) => setEdit({ ...edit, type: v })}
                options={["Masuk", "Keluar"].map((v) => ({ value: v, label: "Kas " + v }))}
              />
            </Field>
            <Field label="Kategori">
              <Select
                label="Kategori kas"
                value={edit.category}
                onChange={(v) => setEdit({ ...edit, category: v })}
                options={[
                  "Operasional",
                  "Listrik",
                  "Gaji",
                  "Modal",
                  "Lainnya",
                  "Pembelian",
                  "Pembayaran Bon",
                  "Bayar Hutang",
                  "Retur Pembelian",
                ].map((v) => ({ value: v, label: v }))}
              />
            </Field>
            <Field label="Keterangan">
              <Input
                aria-label="Keterangan kas"
                value={edit.note}
                onChange={(e) => setEdit({ ...edit, note: e.target.value })}
              />
            </Field>
            <Field label="Jumlah (Rp)">
              <Input
                aria-label="Jumlah kas"
                type="number"
                min="1"
                value={edit.amount}
                onChange={(e) => setEdit({ ...edit, amount: Number(e.target.value) })}
              />
            </Field>
            {error && <p className="form-error">{error}</p>}
            <Button>Simpan Kas</Button>
          </form>
        )}
      </Modal>
    </>
  );
}
export function Shifts() {
  const { data, setData } = useDemo();
  const user = data.users.find((u) => u.id === data.session) ?? { name: "Kasir", role: "Kasir" };
  const active = data.shifts.find((s) => s.status === "Aktif" && s.cashier === user.name);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [amount, setAmount] = useState(0);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState("");
  const during = data.sales.filter(
    (s) => s.cashier === user.name && active && s.date >= active.date,
  );
  const methods = ["Tunai", "QRIS", "Transfer", "Bon"].map((m) => ({
    method: m,
    total: during.filter((s) => s.method === m).reduce((n, s) => n + s.total - s.returned, 0),
  }));
  const expected = active ? shiftExpected(data, active) : 0;
  const detailShift = data.shifts.find((s) => s.id === detail);
  return (
    <>
      <Heading
        title="Shift Kasir"
        description="Kelola modal laci, rekonsiliasi pembayaran, dan tutup shift."
        action={
          <Add
            onClick={() => {
              setOpen(true);
              setClosing(!!active);
              setAmount(0);
              setError("");
            }}
          >
            {active ? "Tutup Shift" : "Buka Shift"}
          </Add>
        }
      />
      <div className="mini-stats">
        <div className="panel mini-stat">
          <span>Shift Anda</span>
          <strong>{active ? "Aktif" : "Belum Dibuka"}</strong>
        </div>
        <div className="panel mini-stat">
          <span>Modal Awal</span>
          <strong>{rupiah(active?.opening ?? 0)}</strong>
        </div>
        <div className="panel mini-stat">
          <span>Uang Tunai Seharusnya</span>
          <strong>{rupiah(expected)}</strong>
        </div>
      </div>
      {active && (
        <div className="panel shift-summary">
          <h3>Ringkasan Pembayaran Shift Aktif</h3>
          {methods.map((m) => (
            <div className="total-row" key={m.method}>
              <span>{m.method}</span>
              <strong>{rupiah(m.total)}</strong>
            </div>
          ))}
        </div>
      )}
      <DataTable
        headers={[
          "No. Shift",
          "Tanggal",
          "Kasir",
          "Modal",
          "Seharusnya",
          "Uang Fisik",
          "Selisih",
          "Status",
        ]}
        onRow={setDetail}
        rows={data.shifts
          .filter((s) => user.role === "Pemilik" || s.cashier === user.name)
          .map((s) => ({
            key: s.id,
            search: s.id + " " + s.cashier,
            cells: [
              s.id,
              day(s.date),
              s.cashier,
              rupiah(s.opening),
              rupiah(s.status === "Aktif" && s.id === active?.id ? expected : s.expected),
              s.status === "Aktif" ? "—" : rupiah(s.physical),
              s.status === "Aktif" ? (
                "—"
              ) : (
                <span className={s.physical < s.expected ? "negative" : "positive"}>
                  {rupiah(s.physical - s.expected)}
                </span>
              ),
              <Status tone={s.status === "Aktif" ? "info" : "success"}>{s.status}</Status>,
            ],
          }))}
      />
      <Modal
        title={closing ? "Tutup Shift" : "Buka Shift"}
        open={open}
        onClose={() => setOpen(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!Number.isFinite(amount) || amount < 0) {
              setError("Nominal tidak boleh minus.");
              return;
            }
            setData((d) => ({
              ...d,
              shifts: closing
                ? d.shifts.map((s) =>
                    s.id === active?.id
                      ? {
                          ...s,
                          status: "Selesai",
                          expected,
                          physical: amount,
                          closed: new Date().toISOString(),
                        }
                      : s,
                  )
                : [
                    {
                      id: uid("SH"),
                      date: new Date().toISOString(),
                      cashier: user.name,
                      opening: amount,
                      expected: amount,
                      physical: 0,
                      status: "Aktif",
                      closed: "",
                    },
                    ...d.shifts,
                  ],
            }));
            setOpen(false);
            toast.success(
              closing ? "Shift ditutup. Selisih kas tercatat." : "Shift dibuka. Selamat berjualan!",
            );
          }}
        >
          {closing && (
            <>
              {methods.map((m) => (
                <div className="total-row" key={m.method}>
                  <span>{m.method}</span>
                  <strong>{rupiah(m.total)}</strong>
                </div>
              ))}
              <div className="detail-amount">
                <span>Uang tunai seharusnya (termasuk modal)</span>
                <strong>{rupiah(expected)}</strong>
              </div>
            </>
          )}
          <Field label={closing ? "Uang fisik di laci (Rp)" : "Modal awal laci (Rp)"}>
            <Input
              aria-label={closing ? "Uang fisik di laci" : "Modal awal laci"}
              type="number"
              min="0"
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
            />
          </Field>
          {closing && (
            <div className="total-row">
              <span>Selisih</span>
              <strong className={amount < expected ? "negative" : "positive"}>
                {rupiah(amount - expected)}
              </strong>
            </div>
          )}
          {error && <p className="form-error">{error}</p>}
          <Button>{closing ? "Simpan & Tutup Shift" : "Buka Shift"}</Button>
        </form>
      </Modal>
      <Modal title="Detail Shift" open={!!detailShift} onClose={() => setDetail("")}>
        {detailShift && (
          <>
            <h3>
              {detailShift.id} · {detailShift.cashier}
            </h3>
            <p>
              {day(detailShift.date)} · {detailShift.status}
            </p>
            <div className="total-row">
              <span>Modal</span>
              <strong>{rupiah(detailShift.opening)}</strong>
            </div>
            <div className="total-row">
              <span>Seharusnya</span>
              <strong>{rupiah(detailShift.expected)}</strong>
            </div>
            <div className="total-row">
              <span>Uang fisik</span>
              <strong>{rupiah(detailShift.physical)}</strong>
            </div>
            <div className="total-row">
              <span>Selisih</span>
              <strong>{rupiah(detailShift.physical - detailShift.expected)}</strong>
            </div>
            <Button variant="outline" onClick={() => window.print()}>
              Cetak Ringkasan Shift
            </Button>
          </>
        )}
      </Modal>
    </>
  );
}
