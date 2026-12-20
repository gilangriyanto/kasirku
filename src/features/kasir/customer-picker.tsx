import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { rupiah } from "@/lib/format";
import type { Customer, Page } from "@/lib/types";
import { Button, Field, Input, Modal } from "../ui";
import { customerFrom, type CartCustomer } from "./cart";
import { useDebounced } from "./use-debounced";

/** Pilih pelanggan dari server (cari nama/telepon) atau tambah pelanggan baru (kasir: data dasar saja). */
export function CustomerPicker({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (c: CartCustomer | null) => void;
}) {
  const [term, setTerm] = useState("");
  const q = useDebounced(term.trim(), 250);
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: ["customers", q],
    queryFn: ({ signal }) => api.get<Page<Customer>>("customers", { q, per_page: 20 }, { signal }),
    enabled: open,
    retry: false,
  });
  return (
    <>
      <Modal title="Pilih pelanggan" open={open && !adding} onClose={onClose}>
        <div className="search-box">
          <Search size={17} />
          <Input
            autoFocus
            aria-label="Cari pelanggan"
            placeholder="Cari nama atau nomor telepon…"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </div>
        <div className="modal-actions" style={{ justifyContent: "space-between" }}>
          <Button variant="outline" onClick={() => (onPick(null), onClose())}>
            Pelanggan umum (tanpa data)
          </Button>
          <Button onClick={() => setAdding(true)}>
            <UserPlus size={15} />
            Pelanggan baru
          </Button>
        </div>
        {list.isPending && <p>Memuat…</p>}
        {list.isError && <p className="form-error">{errorMessage(list.error)}</p>}
        {list.data && !list.data.items.length && (
          <p>Pelanggan tidak ditemukan. Tambahkan sebagai pelanggan baru.</p>
        )}
        {list.data?.items.map((c) => (
          <div className="held-row" key={c.id}>
            <div>
              <strong>{c.name}</strong>
              <p>
                {c.phone || "tanpa telepon"}
                {c.price_group && c.price_group !== "umum" ? " · grup " + c.price_group : ""}
                {c.balance > 0 ? " · bon " + rupiah(c.balance) : ""}
              </p>
            </div>
            <Button onClick={() => (onPick(customerFrom(c)), onClose())}>Pilih</Button>
          </div>
        ))}
      </Modal>
      <NewCustomer
        open={open && adding}
        onClose={() => setAdding(false)}
        onCreated={(c) => {
          setAdding(false);
          onPick(c);
          onClose();
        }}
      />
    </>
  );
}

function NewCustomer({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (c: CartCustomer) => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: "", phone: "", address: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    if (!f.name.trim()) return setError("Nama pelanggan wajib diisi.");
    setBusy(true);
    setError("");
    try {
      const c = await api.post<Customer>("customers", {
        name: f.name.trim(),
        phone: f.phone.trim(),
        address: f.address.trim(),
      });
      void qc.invalidateQueries({ queryKey: ["customers"] });
      toast.success("Pelanggan ditambahkan.");
      setF({ name: "", phone: "", address: "" });
      onCreated(customerFrom({ ...c, balance: c.balance ?? 0 }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Pelanggan baru" open={open} onClose={onClose}>
      <Field label="Nama">
        <Input
          autoFocus
          aria-label="Nama pelanggan"
          value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
      </Field>
      <Field label="Telepon">
        <Input
          aria-label="Telepon pelanggan"
          inputMode="tel"
          value={f.phone}
          onChange={(e) => setF({ ...f, phone: e.target.value })}
        />
      </Field>
      <Field label="Alamat">
        <Input
          aria-label="Alamat pelanggan"
          value={f.address}
          onChange={(e) => setF({ ...f, address: e.target.value })}
        />
      </Field>
      <p className="field-hint">Grup harga dan batas bon hanya bisa diatur Pemilik.</p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <Button variant="outline" onClick={onClose}>
          Batal
        </Button>
        <Button disabled={busy} onClick={save}>
          {busy ? "Menyimpan…" : "Simpan"}
        </Button>
      </div>
    </Modal>
  );
}
