// Lapisan API tunggal untuk semua halaman. Satu-satunya tempat yang memanggil fetch ke backend.
// - Cookie sesi (httpOnly) dikirim otomatis (credentials: "include"); token CSRF disimpan di memori dan dikirim pada mutasi.
// - Idempotency-Key: dibuat SATU kali per aksi; pemanggil memakai ulang kunci yang sama saat mencoba lagi
//   (lihat IdempotentAttempt) dan kunci baru untuk transaksi baru.
// - Semua kesalahan menjadi ApiError dengan pesan bahasa Indonesia yang memberi tahu apa yang harus dilakukan.

const ENV = (import.meta.env ?? {}) as Record<string, string | undefined>;
export const API_BASE: string = ENV["VITE_API_BASE"] ?? "/api";
export const REQUEST_TIMEOUT_MS = 30_000;

export type ApiErrorKind =
  | "network" // tidak ada jawaban sama sekali (internet putus / server mati)
  | "timeout" // server terlalu lama menjawab
  | "auth" // 401: belum login / sesi habis
  | "forbidden" // 403 biasa
  | "pin" // 403 butuh / salah PIN Pemilik
  | "validation" // 422: aturan bisnis
  | "conflict" // 409: permintaan sama masih diproses
  | "rate" // 429
  | "system" // 503: database perlu diperbarui / pemeliharaan
  | "server" // 5xx lain / jawaban bukan JSON
  | "client"; // 4xx lain

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly kind: ApiErrorKind,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
  /** Hasil permintaan TIDAK diketahui (mungkin sudah tercatat di server). Aman diulang dengan Idempotency-Key yang sama. */
  get uncertain(): boolean {
    return (
      this.kind === "network" ||
      this.kind === "timeout" ||
      this.kind === "server" ||
      this.kind === "conflict"
    );
  }
}

type Listener<T> = (value: T) => void;
const events = {
  unauthorized: new Set<Listener<void>>(),
  system: new Set<Listener<{ code: string; message: string }>>(),
  reachable: new Set<Listener<boolean>>(),
};
export const onUnauthorized = (fn: Listener<void>) => (
  events.unauthorized.add(fn),
  () => void events.unauthorized.delete(fn)
);
export const onSystemBlock = (fn: Listener<{ code: string; message: string }>) => (
  events.system.add(fn),
  () => void events.system.delete(fn)
);
export const onReachable = (fn: Listener<boolean>) => (
  events.reachable.add(fn),
  () => void events.reachable.delete(fn)
);

let csrf: string | null = null;
export const setCsrf = (token: string | null) => {
  csrf = token;
};

/** Kunci acak 32 karakter hex (memenuhi aturan server: 8-64 karakter A-Z a-z 0-9 _ -). */
export function newIdempotencyKey(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().replaceAll("-", "");
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/**
 * Satu "percobaan" aksi yang bisa diulang: kunci sama selama isi permintaannya sama; isi berbeda = kunci baru.
 * Dipakai tombol bayar: koneksi putus -> tekan lagi -> kunci SAMA -> server tidak membuat transaksi ganda.
 * Panggil done() setelah berhasil supaya transaksi berikutnya memakai kunci baru.
 */
export class IdempotentAttempt {
  private sig: string | null = null;
  private key: string | null = null;
  constructor(initial?: { key: string; sig: string } | null) {
    if (initial) {
      this.key = initial.key;
      this.sig = initial.sig;
    }
  }
  keyFor(payload: unknown): string {
    const sig = JSON.stringify(payload);
    if (this.key === null || this.sig !== sig) {
      this.key = newIdempotencyKey();
      this.sig = sig;
    }
    return this.key;
  }
  /** Untuk disimpan (mis. localStorage) agar kunci selamat dari muat ulang halaman. */
  snapshot(): { key: string; sig: string } | null {
    return this.key && this.sig ? { key: this.key, sig: this.sig } : null;
  }
  done() {
    this.key = null;
    this.sig = null;
  }
}

export const MESSAGES = {
  network:
    "Tidak dapat terhubung ke server. Periksa koneksi internet atau Wi-Fi toko, lalu coba lagi. Data Anda di layar tidak hilang.",
  timeout:
    "Server terlalu lama menjawab. Tunggu sebentar lalu coba lagi. Bila ini pembayaran, tekan tombol yang sama sekali lagi: sistem mencegah transaksi tercatat ganda.",
  auth: "Sesi Anda berakhir. Silakan login kembali; isi keranjang Anda tetap tersimpan.",
  server:
    "Terjadi gangguan pada server. Coba lagi sebentar lagi; bila terus terjadi, hubungi pengembang.",
  notJson:
    "Server memberi jawaban yang tidak dikenal. Pastikan aplikasi dan server sudah versi terbaru, lalu coba lagi.",
  forbidden: "Anda tidak memiliki akses untuk tindakan ini.",
  rate: "Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.",
  tooBig: "Data yang dikirim terlalu besar.",
} as const;

type RequestOptions = {
  query?: Record<string, string | number | boolean | undefined | null> | undefined;
  /** Wajib untuk POST kecuali endpoint yang dikecualikan; bila kosong dibuat otomatis (aksi sekali jalan). */
  idempotencyKey?: string | undefined;
  /** true = jangan kirim Idempotency-Key (hanya untuk endpoint hitung/quote dan auth). */
  noIdempotency?: boolean | undefined;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
};

function buildUrl(path: string, query?: RequestOptions["query"]): string {
  const url = API_BASE.replace(/\/$/, "") + "/" + path.replace(/^\//, "");
  if (!query) return url;
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query))
    if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? url + "?" + s : url;
}

async function request<T>(
  method: "GET" | "POST",
  path: string,
  body: unknown,
  opt: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  let payload: string | undefined;
  if (method === "POST") {
    headers["Content-Type"] = "application/json";
    if (csrf) headers["X-CSRF-Token"] = csrf;
    if (!opt.noIdempotency) headers["Idempotency-Key"] = opt.idempotencyKey ?? newIdempotencyKey();
    payload = JSON.stringify(body ?? {});
  }
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctl.abort();
  }, opt.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const onAbort = () => ctl.abort();
  opt.signal?.addEventListener("abort", onAbort);
  let res: Response;
  try {
    res = await fetch(buildUrl(path, opt.query), {
      method,
      headers,
      body: payload ?? null,
      credentials: "include",
      signal: ctl.signal,
    });
  } catch (e) {
    if (opt.signal?.aborted && !timedOut) throw e; // dibatalkan pemanggil (mis. pencarian diganti): bukan kesalahan
    events.reachable.forEach((f) => f(false));
    throw timedOut
      ? new ApiError(MESSAGES.timeout, "timeout", 0)
      : new ApiError(MESSAGES.network, "network", 0);
  } finally {
    clearTimeout(timer);
    opt.signal?.removeEventListener("abort", onAbort);
  }
  events.reachable.forEach((f) => f(true));

  let json: { data?: T; error?: string; code?: string } | null = null;
  const text = await res.text();
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (res.ok) {
    if (json === null || !("data" in json))
      throw new ApiError(MESSAGES.notJson, "server", res.status);
    return json.data as T;
  }

  const code = json?.code;
  const serverMessage = typeof json?.error === "string" && json.error ? json.error : undefined;
  if (res.status === 401) {
    events.unauthorized.forEach((f) => f());
    throw new ApiError(serverMessage ?? MESSAGES.auth, "auth", 401, code);
  }
  if (res.status === 503 && (code === "db_outdated" || code === "maintenance")) {
    events.system.forEach((f) => f({ code, message: serverMessage ?? "" }));
    throw new ApiError(
      serverMessage ?? "Sistem sedang tidak bisa menerima transaksi.",
      "system",
      503,
      code,
    );
  }
  if (res.status === 403) {
    if (code === "pin_required" || code === "pin_invalid")
      throw new ApiError(serverMessage ?? "Butuh PIN Pemilik.", "pin", 403, code);
    throw new ApiError(serverMessage ?? MESSAGES.forbidden, "forbidden", 403, code);
  }
  if (res.status === 422)
    throw new ApiError(serverMessage ?? "Data tidak valid.", "validation", 422, code);
  if (res.status === 409)
    throw new ApiError(
      serverMessage ?? "Permintaan yang sama masih diproses. Tunggu sebentar lalu coba lagi.",
      "conflict",
      409,
      code,
    );
  if (res.status === 429) throw new ApiError(serverMessage ?? MESSAGES.rate, "rate", 429, code);
  if (res.status === 413) throw new ApiError(MESSAGES.tooBig, "client", 413, code);
  if (res.status >= 500 || json === null) {
    // 502/504 dari proxy atau halaman HTML: server tidak tersedia
    const gateway = res.status === 502 || res.status === 503 || res.status === 504;
    throw new ApiError(
      gateway && json === null ? MESSAGES.network : (serverMessage ?? MESSAGES.server),
      "server",
      res.status,
      code,
    );
  }
  throw new ApiError(
    serverMessage ?? "Permintaan ditolak oleh server.",
    "client",
    res.status,
    code,
  );
}

export const api = {
  get: <T>(
    path: string,
    query?: RequestOptions["query"],
    opt: Omit<RequestOptions, "query"> = {},
  ) => request<T>("GET", path, undefined, { ...opt, query }),
  post: <T>(path: string, body?: unknown, opt: RequestOptions = {}) =>
    request<T>("POST", path, body, opt),
};

/**
 * Unduh berkas (mis. CSV) dari endpoint GET. Kesalahan server (403, 422, dll.) tetap menjadi pesan Indonesia,
 * bukan berkas rusak. Mengembalikan nama berkas dari server.
 */
export async function download(path: string, query?: RequestOptions["query"]): Promise<string> {
  let res: Response;
  try {
    res = await fetch(buildUrl(path, query), { credentials: "include" });
  } catch {
    throw new ApiError(MESSAGES.network, "network", 0);
  }
  if (!res.ok) {
    let msg: string | undefined;
    try {
      msg = ((await res.json()) as { error?: string }).error;
    } catch {
      msg = undefined;
    }
    if (res.status === 401) events.unauthorized.forEach((f) => f());
    throw new ApiError(
      msg ?? MESSAGES.server,
      res.status === 403 ? "forbidden" : "client",
      res.status,
    );
  }
  const name =
    /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "kasirku.csv";
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return name;
}

/** Pesan siap tampil dari error apa pun. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error && e.name === "AbortError") return "";
  return "Terjadi kesalahan yang tidak terduga. Muat ulang halaman lalu coba lagi.";
}
