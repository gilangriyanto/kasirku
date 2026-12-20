import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { DatabaseBackup, TriangleAlert, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { MigrateResult, MigrationPlan } from "@/lib/types";
import { Button, Field, Heading, Input } from "./ui";

/** Banner di atas aplikasi: koneksi terputus, database perlu diperbarui, pemeliharaan. */
export function StatusBanners() {
  const { online, system, user } = useSession();
  return (
    <>
      {!online && (
        <div className="status-banner danger" role="alert">
          <WifiOff size={16} />
          Koneksi ke server terputus. Transaksi tidak bisa diproses sampai tersambung kembali; isi
          keranjang Anda tetap aman.
        </div>
      )}
      {system.code === "db_outdated" && (
        <div className="status-banner danger" role="alert">
          <TriangleAlert size={16} />
          Database perlu diperbarui, hubungi Pemilik. Selama itu transaksi baru ditolak.
          {user?.role === "owner" && <Link to="/pembaruan">Perbarui sekarang</Link>}
        </div>
      )}
      {system.code === "maintenance" && (
        <div className="status-banner warning" role="status">
          <TriangleAlert size={16} />
          {system.message ||
            "Sistem sedang diperbarui. Transaksi baru ditolak sementara; coba lagi dalam beberapa menit."}
        </div>
      )}
    </>
  );
}

/** Halaman Pemilik: pembaruan database (lihat docs/MIGRASI.md). Daftar migrasi tampil dulu; wajib password; cadangan otomatis. */
export function SystemUpdate() {
  const qc = useQueryClient();
  const { refresh } = useSession();
  const plan = useQuery({
    queryKey: ["system-plan"],
    queryFn: () => api.get<MigrationPlan>("system/plan"),
    staleTime: 0,
    retry: false,
  });
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<MigrateResult | null>(null);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await api.post<MigrateResult>(
        "system/migrate",
        { password },
        { noIdempotency: true, timeoutMs: 10 * 60_000 },
      );
      setResult(r);
      setPassword("");
      toast.success("Database berhasil diperbarui.");
      await qc.invalidateQueries({ queryKey: ["system-plan"] });
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Heading
        title="Pembaruan database"
        description="Menyamakan struktur database dengan versi aplikasi. Khusus Pemilik."
      />
      <div className="panel" style={{ maxWidth: 680, padding: 24 }}>
        {plan.isPending && <p>Memeriksa versi database…</p>}
        {plan.isError && <p className="form-error">{errorMessage(plan.error)}</p>}
        {plan.data && !plan.data.outdated && !result && (
          <p>✅ Database sudah versi terbaru. Tidak ada yang perlu diperbarui.</p>
        )}
        {result && (
          <p role="status">
            ✅ {result.message}
            {result.applied.length ? " (" + result.applied.join(", ") + ")" : ""}
          </p>
        )}
        {plan.data?.outdated && (
          <>
            <p>Migrasi berikut akan dijalankan, berurutan:</p>
            <ul>
              {plan.data.pending.map((m) => (
                <li key={m.version}>
                  <strong>{m.version}</strong> — {m.name.replaceAll("_", " ")} ({m.statements}{" "}
                  langkah)
                </li>
              ))}
            </ul>
            <p>
              Sebelum berjalan, sistem membuat <strong>cadangan database otomatis</strong>. Bila
              cadangan gagal, pembaruan tidak dijalankan. Selama pembaruan, transaksi baru ditolak
              sementara. Pastikan tidak ada pelanggan yang sedang dibayar.
            </p>
            {plan.data.backup_dir_in_web_root && (
              <p className="form-error">
                Folder cadangan berada di dalam folder web. Pindahkan ke luar public_html (isi
                backup_dir di config.php) agar tidak bisa diunduh orang lain.
              </p>
            )}
            <Field label="Password akun Anda (konfirmasi)">
              <Input
                aria-label="Password konfirmasi"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <Button disabled={busy || !password} onClick={() => void run()}>
              <DatabaseBackup size={16} />
              {busy ? "Memperbarui… jangan tutup halaman" : "Cadangkan lalu Perbarui Database"}
            </Button>
          </>
        )}
        {plan.data && plan.data.backups.length > 0 && (
          <>
            <h4 style={{ marginTop: 20 }}>Cadangan terakhir</h4>
            <ul>
              {plan.data.backups.map((b) => (
                <li key={b.file}>
                  {b.file} — {dateTime(b.at)} — {(b.bytes / 1024).toFixed(0)} KB
                </li>
              ))}
            </ul>
            <p className="field-hint">
              Berkas cadangan ada di folder cadangan di server (bukan di web). Unduh lewat File
              Manager / FTP; pulihkan lewat phpMyAdmin &gt; Import.
            </p>
          </>
        )}
      </div>
    </>
  );
}
