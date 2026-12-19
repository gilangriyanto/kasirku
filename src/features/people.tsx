import { useState } from "react";
import { toast } from "sonner";
import { useDemo } from "./store";
import { day, rupiah, uid, today, type Person } from "@/lib/demo";
import { payDebt } from "@/lib/operations";
import {
  Heading,
  Add,
  Button,
  Input,
  Field,
  Modal,
  DataTable,
  Export,
  Confirm,
  Status,
  useFilters,
} from "./ui";
export function Suppliers() {
  return <People supplier />;
}
export function Customers() {
  return <People supplier={false} />;
}
function People({ supplier }: { supplier: boolean }) {
  const { data, setData } = useDemo();
  const key = supplier ? "suppliers" : "customers";
  const people = data[key];
  const f = useFilters();
  const name = supplier ? "Supplier" : "Pelanggan";
  const [edit, setEdit] = useState<Person | null>(null);
  const [detail, setDetail] = useState("");
  const [pay, setPay] = useState(false);
  const [amount, setAmount] = useState(0);
  const [error, setError] = useState("");
  const person = people.find((p) => p.id === detail);
  const debts = people.reduce((n, p) => n + p.debt, 0);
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
          <div className="heading-actions">
            <Export
              rows={people
                .filter((p) =>
                  (p.name + " " + p.phone).toLowerCase().includes((f.q ?? "").toLowerCase()),
                )
                .map((p) => ({
                  Nama: p.name,
                  Telepon: p.phone,
                  Alamat: p.address,
                  [supplier ? "Hutang" : "Piutang"]: p.debt,
                }))}
              name={name.toLowerCase()}
            />
            <Add
              onClick={() => {
                setError("");
                setEdit({ id: "", name: "", phone: "", address: "", debt: 0, due: "" });
              }}
            >
              Tambah {name}
            </Add>
          </div>
        }
      />
      <div className="mini-stats">
        <div className="panel mini-stat">
          <span>Total {name}</span>
          <strong>{people.length}</strong>
        </div>
        <div className="panel mini-stat">
          <span>{supplier ? "Hutang ke Supplier" : "Piutang Pelanggan"}</span>
          <strong>{rupiah(debts)}</strong>
        </div>
        <div className="panel mini-stat">
          <span>Lewat Jatuh Tempo</span>
          <strong>{people.filter((p) => p.debt > 0 && p.due < today()).length}</strong>
        </div>
      </div>
      <DataTable
        headers={[
          "Nama",
          "Telepon",
          "Alamat",
          supplier ? "Hutang" : "Bon / Piutang",
          "Status",
          "Aksi",
        ]}
        onRow={(id) => {
          setDetail(id);
          setPay(false);
          setError("");
        }}
        rows={people.map((p) => ({
          key: p.id,
          search: p.name + " " + p.phone,
          cells: [
            <strong>{p.name}</strong>,
            p.phone,
            p.address,
            <strong>{rupiah(p.debt)}</strong>,
            <Status tone={p.debt > 0 ? (p.due < today() ? "danger" : "warning") : "success"}>
              {p.debt > 0 ? (p.due < today() ? "Lewat Tempo" : "Belum Lunas") : "Lunas"}
            </Status>,
            <div className="row-actions" onClick={(e) => e.stopPropagation()}>
              <Button
                variant="outline"
                onClick={() => {
                  setError("");
                  setEdit({ ...p });
                }}
              >
                Edit
              </Button>
              <Confirm
                title={"Hapus " + p.name + "?"}
                onConfirm={() => {
                  if (p.debt > 0) {
                    toast.error("Lunasi hutang/bon sebelum menghapus.");
                    return;
                  }
                  setData((d) => ({ ...d, [key]: d[key].filter((a) => a.id !== p.id) }));
                  toast.success(name + " berhasil dihapus.");
                }}
              >
                <Button variant="outline">Hapus</Button>
              </Confirm>
            </div>,
          ],
        }))}
      />
      <Modal
        title={edit?.id ? "Edit " + name : "Tambah " + name}
        open={!!edit}
        onClose={() => setEdit(null)}
      >
        {edit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!edit.name.trim() || !edit.phone.trim() || !edit.address.trim()) {
                setError("Nama, telepon, dan alamat wajib diisi.");
                return;
              }
              if (!/^[\d+ ()-]{6,20}$/.test(edit.phone)) {
                setError("Nomor telepon belum valid.");
                return;
              }
              setData((d) => ({
                ...d,
                [key]: edit.id
                  ? d[key].map((p) => (p.id === edit.id ? edit : p))
                  : [...d[key], { ...edit, id: uid(supplier ? "S" : "C") }],
              }));
              setEdit(null);
              toast.success(name + " berhasil disimpan.");
            }}
          >
            {(
              [
                ["name", "Nama"],
                ["phone", "Telepon"],
                ["address", "Alamat"],
              ] as const
            ).map(([key, label]) => (
              <Field key={key} label={label}>
                <Input
                  aria-label={label + " " + name.toLowerCase()}
                  value={edit[key]}
                  onChange={(e) => setEdit({ ...edit, [key]: e.target.value })}
                />
              </Field>
            ))}
            {error && <p className="form-error">{error}</p>}
            <div className="modal-actions">
              <Button type="button" variant="outline" onClick={() => setEdit(null)}>
                Batal
              </Button>
              <Button>Simpan {name}</Button>
            </div>
          </form>
        )}
      </Modal>
      <Modal title={"Detail " + name} open={!!person} onClose={() => setDetail("")}>
        {person && (
          <>
            <h3>{person.name}</h3>
            <p>
              {person.address} · {person.phone}
            </p>
            <div className="detail-amount">
              <span>{supplier ? "Sisa Hutang" : "Sisa Bon / Piutang"}</span>
              <strong>{rupiah(person.debt)}</strong>
              {person.debt > 0 && <p>Jatuh tempo: {day(person.due)}</p>}
            </div>
            {person.debt > 0 && (
              <Button
                onClick={() => {
                  setPay(!pay);
                  setAmount(person.debt);
                }}
              >
                {supplier ? "Bayar Hutang" : "Terima Pembayaran Bon"}
              </Button>
            )}
            {pay && (
              <form
                className="return-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  try {
                    setData(payDebt(data, key, person.id, amount));
                  } catch (e) {
                    setError((e as Error).message);
                    return;
                  }
                  setPay(false);
                  setError("");
                  toast.success("Pembayaran berhasil dicatat. Sisa saldo diperbarui.");
                }}
              >
                <Field label="Jumlah pembayaran">
                  <Input
                    aria-label="Jumlah pembayaran hutang atau bon"
                    type="number"
                    min="1"
                    max={person.debt}
                    value={amount}
                    onChange={(e) => setAmount(Number(e.target.value))}
                  />
                </Field>
                {error && <p className="form-error">{error}</p>}
                <Button>Simpan Pembayaran</Button>
              </form>
            )}
            <h3 className="section-title">{supplier ? "Riwayat Pembelian" : "Riwayat Belanja"}</h3>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Nomor</th>
                    <th>Tanggal</th>
                    <th>Total</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {supplier
                    ? data.purchases
                        .filter((p) => p.supplierId === person.id)
                        .map((p) => (
                          <tr key={p.id}>
                            <td>{p.id}</td>
                            <td>{day(p.date)}</td>
                            <td>{rupiah(p.total)}</td>
                            <td>{p.status}</td>
                          </tr>
                        ))
                    : data.sales
                        .filter((s) => s.customerId === person.id)
                        .map((s) => (
                          <tr key={s.id}>
                            <td>{s.id}</td>
                            <td>{day(s.date)}</td>
                            <td>{rupiah(s.total - s.returned)}</td>
                            <td>{s.method}</td>
                          </tr>
                        ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
