import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, download, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Button, Check, Field, Heading, Input, Select } from "./ui";
import { FormError, useWrite } from "./ops/kit";

const KEYS = [
  "store_name",
  "address",
  "phone",
  "footer",
  "logo",
  "show_logo",
  "paper",
  "tax_enabled",
  "tax_rate",
  "rounding",
  "cashier_return",
  "cashier_void",
  "cashier_max_discount_pct",
  "cashier_add_customer",
  "cashier_see_all_history",
  "require_shift",
  "require_transfer_ref",
  "bon_due_days",
  "bon_overdue_policy",
  "held_expire_days",
  "group_discount_umum",
  "group_discount_teknisi",
  "group_discount_kontraktor",
] as const;
type Key = (typeof KEYS)[number];
const BOOLS: Key[] = [
  "show_logo",
  "tax_enabled",
  "cashier_add_customer",
  "cashier_see_all_history",
  "require_shift",
  "require_transfer_ref",
];
const DEFAULTS: Record<Key, string> = {
  store_name: "",
  address: "",
  phone: "",
  footer: "",
  logo: "",
  show_logo: "0",
  paper: "80mm",
  tax_enabled: "0",
  tax_rate: "11",
  rounding: "0",
  cashier_return: "pin",
  cashier_void: "pin",
  cashier_max_discount_pct: "0",
  cashier_add_customer: "0",
  cashier_see_all_history: "0",
  require_shift: "1",
  require_transfer_ref: "1",
  bon_due_days: "30",
  bon_overdue_policy: "warn",
  held_expire_days: "7",
  group_discount_umum: "0",
  group_discount_teknisi: "0",
  group_discount_kontraktor: "0",
};
const MODES = [
  { value: "pin", label: "Kasir boleh dengan PIN Pemilik" },
  { value: "free", label: "Kasir boleh tanpa PIN" },
  { value: "off", label: "Kasir tidak boleh (hanya Pemilik)" },
];

export function Settings() {
  const { settings } = useSession();
  // Formulir baru dibuat setelah pengaturan dari server selesai dimuat.
  if (settings.store_name === undefined)
    return <Heading title="Pengaturan" description="Memuat pengaturan…" />;
  return <SettingsForm />;
}

function SettingsForm() {
  const { settings, refresh } = useSession();
  const w = useWrite();
  const initial = Object.fromEntries(
    KEYS.map((k) => [k, (settings as Record<string, string | undefined>)[k] ?? DEFAULTS[k]]),
  ) as Record<Key, string>;
  const [f, setF] = useState<Record<Key, string>>(initial);
  const [local, setLocal] = useState("");
  const set = (k: Key, v: string) => setF((s) => ({ ...s, [k]: v }));
  const bool = (k: Key) => f[k] === "1";

  const pickLogo = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type))
      return setLocal("Logo harus gambar PNG, JPEG, WebP, atau GIF (bukan SVG).");
    if (file.size > 200 * 1024)
      return setLocal("Logo terlalu besar. Maksimal 200 KB; perkecil gambarnya dulu.");
    const r = new FileReader();
    r.onload = () => {
      setLocal("");
      set("logo", String(r.result));
    };
    r.readAsDataURL(file);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocal("");
    if (!f.store_name.trim()) return setLocal("Nama toko tidak boleh kosong.");
    const pct = (k: Key, label: string) =>
      f[k].trim() === "" || isNaN(Number(f[k])) || Number(f[k]) < 0 || Number(f[k]) > 100
        ? `${label} harus angka 0 sampai 100.`
        : "";
    const err =
      pct("cashier_max_discount_pct", "Batas diskon kasir") ||
      pct("group_discount_umum", "Diskon grup Umum") ||
      pct("group_discount_teknisi", "Diskon grup Teknisi") ||
      pct("group_discount_kontraktor", "Diskon grup Kontraktor") ||
      pct("tax_rate", "Tarif PPN");
    if (err) return setLocal(err);
    for (const [k, label] of [
      ["bon_due_days", "Tempo bon"],
      ["held_expire_days", "Masa berlaku transaksi ditahan"],
    ] as const) {
      if (!/^\d{1,3}$/.test(f[k].trim()) || Number(f[k]) > 365)
        return setLocal(`${label} harus bilangan bulat 0 sampai 365 hari.`);
    }
    const r = await w.run("settings", f);
    if (r) {
      await refresh();
      toast.success("Pengaturan disimpan. Berlaku untuk transaksi berikutnya dan struk baru.");
    }
  };

  return (
    <>
      <Heading
        title="Pengaturan"
        description="Profil toko, struk, aturan kasir, bon, dan diskon. Semua perubahan tercatat di audit log."
      />
      <form className="panel settings-panel" onSubmit={submit}>
        <h3>Profil Toko</h3>
        <div className="form-grid">
          <Field label="Nama toko">
            <Input
              aria-label="Nama toko"
              value={f.store_name}
              onChange={(e) => set("store_name", e.target.value)}
            />
          </Field>
          <Field label="Telepon toko">
            <Input
              aria-label="Telepon toko"
              value={f.phone}
              onChange={(e) => set("phone", e.target.value)}
            />
          </Field>
          <Field label="Alamat">
            <Input
              aria-label="Alamat toko"
              value={f.address}
              onChange={(e) => set("address", e.target.value)}
            />
          </Field>
          <Field label="Footer struk">
            <Input
              aria-label="Footer struk"
              value={f.footer}
              onChange={(e) => set("footer", e.target.value)}
            />
          </Field>
        </div>
        <Field label="Logo toko (PNG/JPEG/WebP/GIF, maksimal 200 KB)">
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            aria-label="File logo"
            onChange={(e) => pickLogo(e.target.files?.[0])}
          />
        </Field>
        {f.logo && (
          <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 8 }}>
            <img src={f.logo} alt="Pratinjau logo" style={{ maxHeight: 64, maxWidth: 160 }} />
            <Button type="button" variant="outline" onClick={() => set("logo", "")}>
              Hapus logo
            </Button>
          </div>
        )}
        <Check
          label="Tampilkan logo di struk"
          checked={bool("show_logo")}
          onChange={(v) => set("show_logo", v ? "1" : "0")}
        />

        <h3>Struk, PPN, dan Pembulatan</h3>
        <div className="form-grid">
          <Field label="Ukuran kertas struk">
            <Select
              label="Ukuran kertas"
              value={f.paper}
              onChange={(v) => set("paper", v)}
              options={[
                { value: "58mm", label: "58 mm" },
                { value: "80mm", label: "80 mm" },
              ]}
            />
          </Field>
          <Field label="Pembulatan total">
            <Select
              label="Pembulatan"
              value={f.rounding}
              onChange={(v) => set("rounding", v)}
              options={[
                { value: "0", label: "Tanpa pembulatan" },
                { value: "100", label: "Ke Rp 100" },
                { value: "500", label: "Ke Rp 500" },
              ]}
            />
          </Field>
          <Field label="Tarif PPN (%)">
            <Input
              aria-label="Tarif PPN"
              inputMode="numeric"
              value={f.tax_rate}
              onChange={(e) => set("tax_rate", e.target.value)}
            />
          </Field>
        </div>
        <Check
          label="Aktifkan PPN"
          checked={bool("tax_enabled")}
          onChange={(v) => set("tax_enabled", v ? "1" : "0")}
        />

        <h3>Aturan Kasir</h3>
        <div className="form-grid">
          <Field label="Retur oleh kasir">
            <Select
              label="Mode retur kasir"
              value={f.cashier_return}
              onChange={(v) => set("cashier_return", v)}
              options={MODES}
            />
          </Field>
          <Field label="Void oleh kasir">
            <Select
              label="Mode void kasir"
              value={f.cashier_void}
              onChange={(v) => set("cashier_void", v)}
              options={MODES}
            />
          </Field>
          <Field label="Batas diskon kasir tanpa PIN (%)">
            <Input
              aria-label="Batas diskon kasir"
              inputMode="decimal"
              value={f.cashier_max_discount_pct}
              onChange={(e) => set("cashier_max_discount_pct", e.target.value)}
            />
          </Field>
        </div>
        <Check
          label="Kasir boleh menambah pelanggan baru (data dasar saja)"
          checked={bool("cashier_add_customer")}
          onChange={(v) => set("cashier_add_customer", v ? "1" : "0")}
        />
        <Check
          label="Kasir boleh melihat semua transaksi di Riwayat (bawaan: hanya miliknya)"
          checked={bool("cashier_see_all_history")}
          onChange={(v) => set("cashier_see_all_history", v ? "1" : "0")}
        />
        <Check
          label="Shift wajib dibuka sebelum transaksi"
          checked={bool("require_shift")}
          onChange={(v) => set("require_shift", v ? "1" : "0")}
        />
        <Check
          label="Nomor referensi wajib untuk pembayaran QRIS/Transfer"
          checked={bool("require_transfer_ref")}
          onChange={(v) => set("require_transfer_ref", v ? "1" : "0")}
        />

        <h3>Bon dan Transaksi Ditahan</h3>
        <div className="form-grid">
          <Field label="Tempo bon (hari)">
            <Input
              aria-label="Tempo bon"
              inputMode="numeric"
              value={f.bon_due_days}
              onChange={(e) => set("bon_due_days", e.target.value)}
            />
          </Field>
          <Field label="Pelanggan punya bon lewat tempo">
            <Select
              label="Kebijakan bon lewat tempo"
              value={f.bon_overdue_policy}
              onChange={(v) => set("bon_overdue_policy", v)}
              options={[
                { value: "warn", label: "Beri peringatan saja" },
                { value: "pin", label: "Butuh PIN Pemilik" },
                { value: "block", label: "Blokir bon baru" },
              ]}
            />
          </Field>
          <Field label="Transaksi ditahan kedaluwarsa (hari, 0 = tidak pernah)">
            <Input
              aria-label="Kedaluwarsa transaksi ditahan"
              inputMode="numeric"
              value={f.held_expire_days}
              onChange={(e) => set("held_expire_days", e.target.value)}
            />
          </Field>
        </div>

        <h3>Diskon Grup Harga Pelanggan (%)</h3>
        <p className="field-hint">
          Bila diskon grup dan harga grosir sama-sama berlaku, dipakai yang lebih murah (tidak
          ditumpuk). Tidak dihitung ke batas diskon kasir.
        </p>
        <div className="form-grid">
          <Field label="Umum">
            <Input
              aria-label="Diskon grup Umum"
              inputMode="decimal"
              value={f.group_discount_umum}
              onChange={(e) => set("group_discount_umum", e.target.value)}
            />
          </Field>
          <Field label="Teknisi">
            <Input
              aria-label="Diskon grup Teknisi"
              inputMode="decimal"
              value={f.group_discount_teknisi}
              onChange={(e) => set("group_discount_teknisi", e.target.value)}
            />
          </Field>
          <Field label="Kontraktor">
            <Input
              aria-label="Diskon grup Kontraktor"
              inputMode="decimal"
              value={f.group_discount_kontraktor}
              onChange={(e) => set("group_discount_kontraktor", e.target.value)}
            />
          </Field>
        </div>

        <FormError message={local || w.error} uncertain={!local && w.uncertain} />
        <Button type="submit" disabled={w.busy}>
          {w.busy ? "Menyimpan…" : "Simpan Pengaturan"}
        </Button>
      </form>

      <PinForm />
      <BackupPanel />

      <div className="panel settings-panel">
        <h3>Pembaruan Database</h3>
        <p>
          Dipakai setelah kode aplikasi diperbarui di hosting: menampilkan daftar migrasi, membuat
          cadangan, lalu menerapkannya.
        </p>
        <Link to="/pembaruan" className="button-link">
          Buka Pembaruan Database
        </Link>
      </div>
    </>
  );
}

function PinForm() {
  const w = useWrite();
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [local, setLocal] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocal("");
    if (!/^\d{6}$/.test(pin)) return setLocal("PIN harus 6 angka.");
    if (!password) return setLocal("Isi password Anda saat ini untuk mengubah PIN.");
    const r = await w.run("auth/pin", { password, pin });
    if (r) {
      toast.success("PIN Pemilik diubah.");
      setPassword("");
      setPin("");
    }
  };
  return (
    <form className="panel settings-panel" onSubmit={submit}>
      <h3>PIN Pemilik</h3>
      <p className="field-hint">
        PIN 6 angka dipakai untuk menyetujui diskon, retur, void, atau bon di atas batas oleh kasir.
        Jangan dibagikan ke kasir.
      </p>
      <div className="form-grid">
        <Field label="Password Anda saat ini">
          <Input
            aria-label="Password saat ini"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Field label="PIN baru (6 angka)">
          <Input
            aria-label="PIN baru"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
          />
        </Field>
      </div>
      <FormError message={local || w.error} uncertain={!local && w.uncertain} />
      <Button type="submit" disabled={w.busy}>
        {w.busy ? "Menyimpan…" : "Ubah PIN"}
      </Button>
    </form>
  );
}

type BackupInfo = { file: string; bytes: number; at: string };
type BackupList = { items: BackupInfo[]; in_web_root: boolean };

function BackupPanel() {
  const qc = useQueryClient();
  const w = useWrite();
  const [busy, setBusy] = useState("");
  const list = useQuery({
    queryKey: ["backups"],
    queryFn: () => api.get<BackupList>("backups"),
    retry: false,
  });
  const get = async (file: string) => {
    setBusy(file);
    try {
      await download(`backups/${file}`);
      toast.success("Cadangan diunduh. Simpan di tempat aman di luar komputer kasir ini.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy("");
    }
  };
  const create = async () => {
    const r = await w.run<{ file: string }>("backups", {});
    if (r) {
      await qc.invalidateQueries({ queryKey: ["backups"] });
      await get(r.file);
    }
  };
  const kb = (n: number) =>
    n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
  return (
    <div className="panel settings-panel">
      <h3>Cadangan Database</h3>
      <p className="field-hint">
        Cadangan harian otomatis dibuat oleh jadwal (cron) di hosting dan disimpan di luar folder
        web. Untuk lebih aman, unduh cadangan secara berkala dan simpan di flashdisk atau
        penyimpanan lain.
      </p>
      {list.data?.in_web_root && (
        <div role="alert" className="form-error">
          Folder cadangan berada di dalam folder web. Pindahkan ke luar public_html agar tidak bisa
          dibuka orang lain.
        </div>
      )}
      <Button type="button" onClick={create} disabled={w.busy || busy !== ""}>
        {w.busy ? "Membuat cadangan…" : "Buat & Unduh Cadangan Sekarang"}
      </Button>
      <FormError message={w.error} uncertain={w.uncertain} />
      {list.isError && <FormError message={errorMessage(list.error)} uncertain={false} />}
      {list.data && (
        <table className="data-table" aria-label="Daftar cadangan">
          <thead>
            <tr>
              <th>Berkas</th>
              <th>Dibuat</th>
              <th>Ukuran</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.data.items.length === 0 && (
              <tr>
                <td colSpan={4}>Belum ada cadangan.</td>
              </tr>
            )}
            {list.data.items.map((b) => (
              <tr key={b.file}>
                <td>{b.file}</td>
                <td>{b.at}</td>
                <td>{kb(b.bytes)}</td>
                <td>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy !== ""}
                    onClick={() => get(b.file)}
                    aria-label={`Unduh ${b.file}`}
                  >
                    Unduh
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
