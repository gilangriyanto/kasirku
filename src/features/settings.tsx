import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Store, ArrowRight, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useDemo } from "./store";
import { seed, uid, type User } from "@/lib/demo";
import {
  Heading,
  Add,
  Button,
  Input,
  Field,
  Modal,
  Select,
  DataTable,
  Confirm,
  Status,
} from "./ui";
export function Settings() {
  const { data, setData } = useDemo();
  const [settings, setSettings] = useState({ ...data.settings });
  const [error, setError] = useState("");
  return (
    <>
      <Heading
        title="Pengaturan"
        description="Personalisasi toko, struk, dan pengaturan demo Anda."
      />
      <form
        className="panel settings-panel"
        onSubmit={(e) => {
          e.preventDefault();
          if (
            !settings.name.trim() ||
            !settings.address.trim() ||
            !settings.phone.trim() ||
            !settings.footer.trim()
          ) {
            setError("Nama, alamat, telepon, dan footer struk wajib diisi.");
            return;
          }
          setData((d) => ({ ...d, settings }));
          setError("");
          toast.success("Pengaturan disimpan dan digunakan di header serta struk.");
        }}
      >
        <h3>Profil Toko</h3>
        <div className="form-grid">
          <Field label="Nama toko">
            <Input
              aria-label="Nama toko"
              value={settings.name}
              onChange={(e) => setSettings({ ...settings, name: e.target.value })}
            />
          </Field>
          <Field label="Telepon toko">
            <Input
              aria-label="Telepon toko"
              value={settings.phone}
              onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Alamat toko">
          <Input
            aria-label="Alamat toko"
            value={settings.address}
            onChange={(e) => setSettings({ ...settings, address: e.target.value })}
          />
        </Field>
        <Field label="Logo toko (opsional, maksimal 500 KB)">
          <Input
            aria-label="Logo toko"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 500000) {
                toast.error("Logo maksimal 500 KB.");
                return;
              }
              const reader = new FileReader();
              reader.onload = () => {
                setSettings((s) => ({ ...s, logo: String(reader.result) }));
              };
              reader.readAsDataURL(file);
            }}
          />
        </Field>
        {settings.logo && (
          <div className="logo-preview">
            <img src={settings.logo} alt="Logo toko" width="60" height="60" />
            <Confirm
              title="Hapus logo toko?"
              onConfirm={() => {
                setSettings({ ...settings, logo: "" });
                toast.success("Logo dihapus. Simpan pengaturan untuk menerapkan.");
              }}
            >
              <Button type="button" variant="outline">
                Hapus Logo
              </Button>
            </Confirm>
          </div>
        )}
        <h3 className="section-title">Pengaturan Struk</h3>
        <Field label="Teks footer struk">
          <Input
            aria-label="Teks footer struk"
            value={settings.footer}
            onChange={(e) => setSettings({ ...settings, footer: e.target.value })}
          />
        </Field>
        <Field label="Ukuran kertas">
          <Select
            label="Ukuran kertas"
            value={settings.paper}
            onChange={(v) => setSettings({ ...settings, paper: v })}
            options={[
              { value: "58mm", label: "Thermal 58mm" },
              { value: "80mm", label: "Thermal 80mm" },
            ]}
          />
        </Field>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={settings.showLogo}
            onChange={(e) => setSettings({ ...settings, showLogo: e.target.checked })}
          />
          Tampilkan logo di struk
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={settings.tax}
            onChange={(e) => setSettings({ ...settings, tax: e.target.checked })}
          />
          Aktifkan PPN 11%
        </label>
        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          <Button>Simpan Pengaturan</Button>
        </div>
      </form>
      <section className="panel settings-panel">
        <h3>Data Demo</h3>
        <p>
          Reset akan menghapus perubahan dan mengembalikan 40 produk, 150 transaksi, serta data toko
          ke kondisi awal.
        </p>
        <div className="modal-actions">
          <Confirm
            title="Reset semua data demo?"
            onConfirm={() => {
              const fresh = seed();
              setData(fresh);
              setSettings(fresh.settings);
              toast.success("Data demo dikembalikan ke kondisi awal.");
            }}
          >
            <Button variant="destructive">Reset Data Demo</Button>
          </Confirm>
        </div>
      </section>
    </>
  );
}
export function Users() {
  const { data, setData } = useDemo();
  const [edit, setEdit] = useState<User | null>(null);
  const [error, setError] = useState("");
  return (
    <>
      <Heading
        title="Pengguna"
        description="Kelola akun demo dan akses pemilik atau kasir."
        action={
          <Add
            onClick={() => {
              setError("");
              setEdit({
                id: "",
                name: "",
                username: "",
                password: "123456",
                role: "Kasir",
                active: true,
              });
            }}
          >
            Tambah Pengguna
          </Add>
        }
      />
      <DataTable
        headers={["Nama", "Username", "Role", "Status", "Aksi"]}
        rows={data.users.map((u) => ({
          key: u.id,
          search: u.name + " " + u.username,
          cells: [
            <strong>{u.name}</strong>,
            u.username,
            <Status tone={u.role === "Pemilik" ? "info" : "success"}>{u.role}</Status>,
            <Status tone={u.active ? "success" : "danger"}>
              {u.active ? "Aktif" : "Nonaktif"}
            </Status>,
            <div className="row-actions">
              <Button
                variant="outline"
                onClick={() => {
                  setError("");
                  setEdit({ ...u });
                }}
              >
                Edit
              </Button>
              <Confirm
                title={"Reset password " + u.name + "?"}
                onConfirm={() => {
                  setData((d) => ({
                    ...d,
                    users: d.users.map((a) => (a.id === u.id ? { ...a, password: "123456" } : a)),
                  }));
                  toast.success("Password direset menjadi 123456 (demo).");
                }}
              >
                <Button variant="outline">Reset Password</Button>
              </Confirm>
              <Confirm
                title={"Hapus pengguna " + u.name + "?"}
                onConfirm={() => {
                  if (u.id === data.session) {
                    toast.error("Akun yang sedang dipakai tidak dapat dihapus.");
                    return;
                  }
                  setData((d) => ({ ...d, users: d.users.filter((a) => a.id !== u.id) }));
                  toast.success("Pengguna dihapus.");
                }}
              >
                <Button variant="outline">Hapus</Button>
              </Confirm>
            </div>,
          ],
        }))}
      />
      <Modal
        title={edit?.id ? "Edit Pengguna" : "Tambah Pengguna"}
        open={!!edit}
        onClose={() => setEdit(null)}
      >
        {edit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!edit.name.trim() || !edit.username.trim() || edit.password.length < 6) {
                setError("Nama dan username wajib. Password minimal 6 karakter.");
                return;
              }
              if (data.users.some((u) => u.username === edit.username && u.id !== edit.id)) {
                setError("Username sudah digunakan.");
                return;
              }
              if (edit.id === data.session && (!edit.active || edit.role !== "Pemilik")) {
                setError("Akun pemilik yang sedang dipakai harus tetap aktif sebagai Pemilik.");
                return;
              }
              setData((d) => ({
                ...d,
                users: edit.id
                  ? d.users.map((u) => (u.id === edit.id ? edit : u))
                  : [...d.users, { ...edit, id: uid("U") }],
              }));
              setEdit(null);
              toast.success("Pengguna berhasil disimpan.");
            }}
          >
            {(
              [
                ["name", "Nama pengguna"],
                ["username", "Username"],
                ["password", "Password"],
              ] as const
            ).map(([key, label]) => (
              <Field key={key} label={label}>
                <Input
                  aria-label={label}
                  type={key === "password" ? "password" : "text"}
                  value={edit[key]}
                  onChange={(e) => setEdit({ ...edit, [key]: e.target.value })}
                />
              </Field>
            ))}
            <Field label="Role">
              <Select
                label="Role pengguna"
                value={edit.role}
                onChange={(v) => setEdit({ ...edit, role: v === "Pemilik" ? "Pemilik" : "Kasir" })}
                options={[
                  { value: "Pemilik", label: "Pemilik" },
                  { value: "Kasir", label: "Kasir" },
                ]}
              />
            </Field>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={edit.active}
                onChange={(e) => setEdit({ ...edit, active: e.target.checked })}
              />
              Pengguna aktif
            </label>
            {error && <p className="form-error">{error}</p>}
            <Button>Simpan Pengguna</Button>
          </form>
        )}
      </Modal>
    </>
  );
}
export function Login() {
  const { data, setData, ready } = useDemo();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="login-page">
      <div className="login-story">
        <div className="brand">
          <div className="brand-icon">
            <Store size={26} />
          </div>
          <span>
            KasirKu<small>POINT OF SALE</small>
          </span>
        </div>
        <h1>
          Kelola toko.
          <br />
          Lebih mudah.
          <br />
          Lebih berkembang.
        </h1>
        <p>Dari transaksi pertama sampai laporan akhir hari, semuanya ada di satu tempat.</p>
        <div className="login-trust">
          <ShieldCheck size={20} />
          Demo lokal · Tanpa pembayaran sungguhan
        </div>
      </div>
      <div className="login-content">
        <form
          className="login-form"
          onSubmit={(e) => {
            e.preventDefault();
            const user = data.users.find(
              (u) => u.username === username && u.password === password && u.active,
            );
            if (!user) {
              setError(
                "Username atau password tidak cocok, atau akun tidak aktif. Coba akun demo di bawah.",
              );
              return;
            }
            setData((d) => ({ ...d, session: user.id }));
            toast.success("Selamat datang, " + user.name + "!");
            navigate({ to: user.role === "Pemilik" ? "/" : "/kasir" });
          }}
        >
          <div className="login-brand">
            <Store size={25} />
            KasirKu
          </div>
          <h2>Selamat datang kembali</h2>
          <p>Masuk untuk mulai mengelola {data.settings.name}.</p>
          <Field label="Username">
            <Input
              aria-label="Username login"
              autoComplete="username"
              placeholder="Masukkan username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </Field>
          <Field label="Password">
            <Input
              aria-label="Password login"
              autoComplete="current-password"
              type="password"
              placeholder="Masukkan password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <Button className="w-full mt-3" disabled={!ready}>
            Masuk
            <ArrowRight size={17} />
          </Button>
          <div className="demo-accounts">
            <span>COBA AKUN DEMO · KLIK UNTUK ISI</span>
            {[
              { name: "Pemilik", username: "owner" },
              { name: "Kasir", username: "kasir" },
            ].map((a) => (
              <button
                type="button"
                className="demo-account"
                key={a.name}
                onClick={() => {
                  setUsername(a.username);
                  setPassword("123456");
                  setError("");
                }}
              >
                <div>
                  <strong>{a.name}</strong>
                  <small>{a.username} / 123456</small>
                </div>
                <ArrowRight size={15} />
              </button>
            ))}
          </div>
          <p className="login-disclaimer">
            Prototipe demo. Semua data tersimpan hanya di perangkat ini.
          </p>
        </form>
      </div>
    </div>
  );
}
