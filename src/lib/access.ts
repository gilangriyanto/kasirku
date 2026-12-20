// Gerbang halaman per role. HANYA untuk kenyamanan (menu & arahan URL): server tetap yang memutuskan hak akses.

export type Role = "owner" | "cashier";

const CASHIER_PAGES = ["/kasir", "/riwayat", "/pelanggan", "/shift"];
const OWNER_ONLY_PAGES = ["/pembaruan"];

export function canOpen(role: Role, path: string): boolean {
  if (path === "/login") return true;
  if (role === "owner") return true;
  if (OWNER_ONLY_PAGES.includes(path)) return false;
  return CASHIER_PAGES.includes(path);
}

/** Halaman awal setelah login. Keduanya mulai dari Kasir. */
export const homeFor = (_role: Role): string => "/kasir";
