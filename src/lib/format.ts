// Format tampilan. Angka final selalu datang dari server; di sini hanya cara menampilkannya.

export const rupiah = (n: number) => "Rp " + Math.round(n).toLocaleString("id-ID");

/** "2.500" -> "2,5"; "100.000" -> "100". Kuantitas dari server berupa string DECIMAL(12,3). */
export function qtyText(q: string | number): string {
  const s = String(q);
  if (!s.includes(".")) return s.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const [i, f] = s.split(".");
  const frac = f!.replace(/0+$/, "");
  const int = i!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return frac ? int + "," + frac : int;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** Waktu dari server sudah WIB ("2026-12-20 14:05:09"): ditampilkan apa adanya, tanpa konversi zona waktu peramban. */
export function dateTime(s: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s ?? "");
  if (!m) return s ?? "";
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]} ${m[4]}:${m[5]}`;
}

export function timeOnly(s: string | null | undefined): string {
  const m = /[ T](\d{2}):(\d{2})/.exec(s ?? "");
  return m ? `${m[1]}.${m[2]}` : "";
}

export const METHOD_LABEL: Record<string, string> = {
  cash: "Tunai",
  qris: "QRIS",
  transfer: "Transfer",
  bon: "Bon",
};
export const ROLE_LABEL: Record<string, string> = { owner: "Pemilik", cashier: "Kasir" };
