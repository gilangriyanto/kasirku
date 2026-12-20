import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { ROLE_LABEL } from "@/lib/format";
import { useSession } from "@/lib/session";
import { Add, Button, Confirm, Field, Heading, Input, Modal, Select, Status } from "./ui";
import { FormError, ServerTable, useWrite } from "./ops/kit";

type UserRow = {
  id: number;
  name: string;
  username: string;
  role: "owner" | "cashier";
  active: boolean;
  must_change_password: boolean;
  has_pin: boolean;
};

export function Users() {
  const { user: me } = useSession();
  const qc = useQueryClient();
  const [edit, setEdit] = useState<UserRow | "new" | null>(null);
  const [reset, setReset] = useState<UserRow | null>(null);
  const list = useQuery({
    queryKey: ["users-list"],
    queryFn: () => api.get<UserRow[]>("users"),
    retry: false,
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["users-list"] });
  const toggle = async (u: UserRow) => {
    try {
      await api.post(`users/${u.id}/active`, { active: !u.active });
      toast.success(u.active ? "Akun dinonaktifkan." : "Akun diaktifkan.");
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const rows = list.data ?? [];
  return (
    <>
      <Heading
        title="Pengguna"
        description="Kelola akun kasir dan Pemilik. Akun tidak pernah dihapus agar riwayat transaksi tetap utuh."
        action={<Add onClick={() => setEdit("new")}>Tambah Pengguna</Add>}
      />
      <ServerTable
        headers={["Nama", "Username", "Role", "Status", "Aksi"]}
        total={rows.length}
        page={1}
        perPage={Math.max(rows.length, 1)}
        onPage={() => undefined}
        loading={list.isFetching}
        error={list.isError ? errorMessage(list.error) : ""}
        rows={rows.map((u) => ({
          key: u.id,
          cells: [
            <strong>
              {u.name}
              {u.id === me?.id ? " (Anda)" : ""}
            </strong>,
            u.username,
            ROLE_LABEL[u.role] ?? u.role,
            <span>
              {u.active ? (
                <Status tone="success">Aktif</Status>
              ) : (
                <Status tone="danger">Nonaktif</Status>
              )}
              {u.must_change_password && (
                <small className="table-sub">Wajib ganti password saat login</small>
              )}
            </span>,
            <div className="row-actions">
              <Button variant="outline" aria-label={"Edit " + u.name} onClick={() => setEdit(u)}>
                Edit
              </Button>
              {u.id !== me?.id && (
                <Button
                  variant="outline"
                  aria-label={"Reset password " + u.name}
                  onClick={() => setReset(u)}
                >
                  Reset Password
                </Button>
              )}
              {u.id !== me?.id &&
                (u.active ? (
                  <Confirm
                    title={"Nonaktifkan " + u.name + "? Ia langsung keluar dari semua sesi."}
                    onConfirm={() => void toggle(u)}
                  >
                    <Button variant="outline" aria-label={"Nonaktifkan " + u.name}>
                      Nonaktifkan
                    </Button>
                  </Confirm>
                ) : (
                  <Button
                    variant="outline"
                    aria-label={"Aktifkan " + u.name}
                    onClick={() => void toggle(u)}
                  >
                    Aktifkan
                  </Button>
                ))}
            </div>,
          ],
        }))}
      />
      {edit && (
        <UserForm
          user={edit === "new" ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={refresh}
        />
      )}
      {reset && <ResetForm user={reset} onClose={() => setReset(null)} />}
    </>
  );
}

function UserForm({
  user,
  onClose,
  onSaved,
}: {
  user: UserRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const w = useWrite();
  const [f, setF] = useState({
    name: user?.name ?? "",
    username: user?.username ?? "",
    role: user?.role ?? "cashier",
    password: "",
  });
  const [local, setLocal] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocal("");
    if (!f.name.trim()) return setLocal("Nama wajib diisi.");
    if (!/^[a-z0-9._-]{3,50}$/.test(f.username.trim().toLowerCase()))
      return setLocal(
        "Username 3 sampai 50 karakter: huruf kecil, angka, titik, minus, atau garis bawah.",
      );
    if (!user && f.password.length < 8) return setLocal("Password sementara minimal 8 karakter.");
    const body = {
      name: f.name.trim(),
      username: f.username.trim().toLowerCase(),
      role: f.role,
      ...(user ? {} : { password: f.password }),
    };
    const r = await w.run(user ? `users/${user.id}` : "users", body);
    if (r) {
      toast.success(
        user
          ? "Data pengguna disimpan."
          : "Pengguna dibuat. Ia wajib mengganti password saat login pertama.",
      );
      onSaved();
      onClose();
    }
  };
  return (
    <Modal
      title={user ? "Edit Pengguna" : "Tambah Pengguna"}
      description={
        user
          ? "Ubah nama, username, atau role."
          : "Isi password sementara; pengguna wajib menggantinya saat login pertama."
      }
      open
      onClose={() => !w.busy && onClose()}
    >
      <form onSubmit={submit}>
        <Field label="Nama">
          <Input
            aria-label="Nama pengguna"
            value={f.name}
            onChange={(e) => set("name", e.target.value)}
          />
        </Field>
        <Field label="Username">
          <Input
            aria-label="Username"
            value={f.username}
            onChange={(e) => set("username", e.target.value)}
            autoCapitalize="none"
          />
        </Field>
        <Field label="Role">
          <Select
            label="Role"
            value={f.role}
            onChange={(v) => set("role", v)}
            options={[
              { value: "cashier", label: "Kasir" },
              { value: "owner", label: "Pemilik" },
            ]}
          />
        </Field>
        {!user && (
          <Field label="Password sementara">
            <Input
              aria-label="Password sementara"
              type="text"
              autoComplete="off"
              value={f.password}
              onChange={(e) => set("password", e.target.value)}
            />
          </Field>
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

function ResetForm({ user, onClose }: { user: UserRow; onClose: () => void }) {
  const w = useWrite();
  const [pw, setPw] = useState("");
  const [local, setLocal] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocal("");
    if (pw.length < 8) return setLocal("Password sementara minimal 8 karakter.");
    const r = await w.run(`users/${user.id}/password`, { password: pw });
    if (r) {
      toast.success(
        "Password direset. " + user.name + " wajib menggantinya saat login berikutnya.",
      );
      onClose();
    }
  };
  return (
    <Modal
      title={"Reset password " + user.name}
      description="Semua sesi login pengguna ini akan diakhiri."
      open
      onClose={() => !w.busy && onClose()}
    >
      <form onSubmit={submit}>
        <Field label="Password sementara baru">
          <Input
            aria-label="Password sementara baru"
            type="text"
            autoComplete="off"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            autoFocus
          />
        </Field>
        <FormError message={local || w.error} uncertain={!local && w.uncertain} />
        <div className="modal-actions">
          <Button type="button" variant="outline" disabled={w.busy} onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" disabled={w.busy}>
            {w.busy ? "Menyimpan…" : "Reset Password"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
