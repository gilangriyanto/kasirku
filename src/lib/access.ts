// Gerbang halaman per role. HANYA untuk kenyamanan (menu & arahan URL): server tetap yang memutuskan hak akses.

export type Role = "owner" | "cashier";

const CASHIER_PAGES = ["/kasir", "/riwayat", "/pelanggan", "/shift"];
const OWNER_ONLY_PAGES = ["/pembaruan"];

/** Halaman yang sudah tersambung ke API. Selain ini menampilkan "belum tersambung" (kecuali VITE_DEMO_PAGES=1). */
export const CONNECTED_PAGES = [
  "/kasir",
  "/shift",
  "/pembaruan",
  "/riwayat",
  "/produk",
  "/stok",
  "/pembelian",
  "/pelanggan",
  "/supplier",
  "/kas",
  "/",
  "/laporan",
  "/pengguna",
  "/pengaturan",
  "/audit",
];

export function canOpen(role: Role, path: string): boolean {
  if (path === "/login") return true;
  if (role === "owner") return true;
  if (OWNER_ONLY_PAGES.includes(path)) return false;
  return CASHIER_PAGES.includes(path);
}

/** Halaman awal setelah login. Dashboard belum tersambung, jadi keduanya mulai dari Kasir. */
export const homeFor = (_role: Role): string => "/kasir";

export const demoPagesEnabled = (): boolean =>
  ((import.meta.env ?? {}) as Record<string, string | undefined>)["VITE_DEMO_PAGES"] === "1";

export function isConnected(path: string): boolean {
  return demoPagesEnabled() || CONNECTED_PAGES.includes(path);
}
