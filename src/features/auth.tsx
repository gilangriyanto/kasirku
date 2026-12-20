import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, KeyRound, ShieldCheck, Store } from "lucide-react";
import { toast } from "sonner";
import { canOpen, homeFor } from "@/lib/access";
import { errorMessage } from "@/lib/api";
import { takeReturnPath, useSession } from "@/lib/session";
import { Button, Field, Input, Modal } from "./ui";

export function Login() {
  const { status, user, login, storeName, expired, online } = useSession();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Sudah login (mis. membuka /login langsung): masuk ke halaman awal
  useEffect(() => {
    if (status === "authed" && user && !user.must_change_password) {
      const back = takeReturnPath();
      navigate({ to: back && canOpen(user.role, back) ? back : homeFor(user.role) });
    }
  }, [status, user, navigate]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const u = await login(username.trim(), password);
      toast.success("Selamat datang, " + u.name + "!");
      // Akun dengan password sementara tetap diarahkan ke Kasir: gerbang di shell menampilkan layar ganti password dulu.
      const back = takeReturnPath();
      navigate({ to: back && canOpen(u.role, back) ? back : homeFor(u.role) });
    } catch (err) {
      setError(errorMessage(err));
      setPassword("");
    } finally {
      setBusy(false);
    }
  };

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
          Data tersimpan aman di server toko
        </div>
      </div>
      <div className="login-content">
        <form className="login-form" onSubmit={submit}>
          <div className="login-brand">
            <Store size={25} />
            KasirKu
          </div>
          <h2>Selamat datang kembali</h2>
          <p>Masuk untuk mulai mengelola {storeName}.</p>
          {expired && (
            <p className="form-error" role="status">
              Sesi Anda berakhir. Silakan login kembali; isi keranjang Anda tetap tersimpan.
            </p>
          )}
          {!online && (
            <p className="form-error" role="status">
              Tidak dapat terhubung ke server. Periksa koneksi internet atau Wi-Fi toko.
            </p>
          )}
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
          <Button className="w-full mt-3" disabled={busy || !username.trim() || !password}>
            {busy ? "Memeriksa…" : "Masuk"}
            <ArrowRight size={17} />
          </Button>
          <p className="login-disclaimer">
            Lupa password? Minta Pemilik toko mengatur ulang password Anda.
          </p>
        </form>
      </div>
    </div>
  );
}

/** Form ganti password (dipakai layar wajib-ganti dan dialog akun). */
function PasswordForm({ onDone, forced }: { onDone: () => void; forced?: boolean }) {
  const { changePassword } = useSession();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (next.length < 8) return setError("Password baru minimal 8 karakter.");
    if (next !== again) return setError("Ulangi password baru dengan teks yang sama.");
    if (next === current) return setError("Password baru harus berbeda dari yang lama.");
    setBusy(true);
    setError("");
    try {
      await changePassword(current, next);
      toast.success("Password berhasil diganti.");
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit}>
      {forced && (
        <p>
          Demi keamanan, ganti password sementara Anda dengan password baru sebelum memakai KasirKu.
        </p>
      )}
      <Field label={forced ? "Password sementara" : "Password saat ini"}>
        <Input
          aria-label="Password saat ini"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
      </Field>
      <Field label="Password baru (minimal 8 karakter)">
        <Input
          aria-label="Password baru"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
      </Field>
      <Field label="Ulangi password baru">
        <Input
          aria-label="Ulangi password baru"
          type="password"
          autoComplete="new-password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
        />
      </Field>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <Button className="w-full mt-3" disabled={busy || !current || !next || !again}>
        <KeyRound size={16} />
        {busy ? "Menyimpan…" : "Simpan Password Baru"}
      </Button>
    </form>
  );
}

/** Layar penuh: akun yang masih memakai password sementara wajib menggantinya dulu. */
export function ForcePasswordChange() {
  const { user, logout } = useSession();
  return (
    <div className="login-page">
      <div className="login-content" style={{ margin: "0 auto" }}>
        <div className="login-form">
          <div className="login-brand">
            <Store size={25} />
            KasirKu
          </div>
          <h2>Ganti password</h2>
          <p>Halo, {user?.name}.</p>
          <PasswordForm forced onDone={() => undefined} />
          <Button variant="outline" className="w-full mt-2" onClick={() => void logout()}>
            Keluar
          </Button>
        </div>
      </div>
    </div>
  );
}

export function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      title="Ganti password"
      open={open}
      onClose={onClose}
      description="Ganti password akun Anda."
    >
      <PasswordForm onDone={onClose} />
    </Modal>
  );
}
