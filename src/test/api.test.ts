import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  IdempotentAttempt,
  MESSAGES,
  api,
  errorMessage,
  newIdempotencyKey,
  onSystemBlock,
  onUnauthorized,
  setCsrf,
} from "@/lib/api";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const fail = (p: Promise<unknown>): Promise<ApiError> =>
  p.then(
    () => {
      throw new Error("esperkan error");
    },
    (x: unknown) => x as ApiError,
  );

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  setCsrf(null);
});
afterEach(() => vi.unstubAllGlobals());

const lastInit = () => fetchMock.mock.calls.at(-1)![1] as RequestInit;
const lastHeaders = () => lastInit().headers as Record<string, string>;

describe("API client", () => {
  it("mengirim cookie, CSRF, dan Idempotency-Key pada POST", async () => {
    fetchMock.mockResolvedValue(json(200, { data: { ok: 1 } }));
    setCsrf("tok123");
    await api.post("sales", { a: 1 });
    expect(lastInit().credentials).toBe("include");
    expect(lastHeaders()["X-CSRF-Token"]).toBe("tok123");
    expect(lastHeaders()["Idempotency-Key"]).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it("GET tidak membawa CSRF atau Idempotency-Key", async () => {
    fetchMock.mockResolvedValue(json(200, { data: [] }));
    setCsrf("tok123");
    await api.get("products", { q: "kabel", kosong: "" });
    expect(lastHeaders()["X-CSRF-Token"]).toBeUndefined();
    expect(lastHeaders()["Idempotency-Key"]).toBeUndefined();
    expect(String(fetchMock.mock.calls.at(-1)![0])).toBe("/api/products?q=kabel");
  });

  it("noIdempotency tidak mengirim kunci (quote/auth)", async () => {
    fetchMock.mockResolvedValue(json(200, { data: {} }));
    await api.post("sales/quote", {}, { noIdempotency: true });
    expect(lastHeaders()["Idempotency-Key"]).toBeUndefined();
  });

  it("memakai kunci yang diberikan pemanggil", async () => {
    fetchMock.mockResolvedValue(json(200, { data: {} }));
    await api.post("sales", {}, { idempotencyKey: "kunci-tetap-1" });
    expect(lastHeaders()["Idempotency-Key"]).toBe("kunci-tetap-1");
  });

  it("jaringan putus -> pesan Indonesia, jenis network", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const e = await fail(api.get("x"));
    expect(e).toBeInstanceOf(ApiError);
    expect(e.kind).toBe("network");
    expect(e.message).toBe(MESSAGES.network);
  });

  it("401 memicu event sesi habis", async () => {
    const spy = vi.fn();
    const off = onUnauthorized(spy);
    fetchMock.mockResolvedValue(json(401, { error: "Belum login." }));
    const e = await fail(api.get("x"));
    off();
    expect(e.kind).toBe("auth");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("503 db_outdated memicu event sistem", async () => {
    const spy = vi.fn();
    const off = onSystemBlock(spy);
    fetchMock.mockResolvedValue(
      json(503, { error: "Database perlu diperbarui.", code: "db_outdated" }),
    );
    const e = await fail(api.post("sales", {}));
    off();
    expect(e.kind).toBe("system");
    expect(spy).toHaveBeenCalledWith({
      code: "db_outdated",
      message: "Database perlu diperbarui.",
    });
  });

  it("memetakan 403 PIN, 422, 409, 429", async () => {
    fetchMock.mockResolvedValueOnce(json(403, { error: "Butuh PIN.", code: "pin_required" }));
    expect((await fail(api.post("s", {}))).kind).toBe("pin");
    fetchMock.mockResolvedValueOnce(json(403, { error: "Dilarang." }));
    expect((await fail(api.post("s", {}))).kind).toBe("forbidden");
    fetchMock.mockResolvedValueOnce(json(422, { error: "Stok kurang." }));
    const v = await fail(api.post("s", {}));
    expect(v.kind).toBe("validation");
    expect(v.message).toBe("Stok kurang.");
    fetchMock.mockResolvedValueOnce(json(409, {}));
    expect((await fail(api.post("s", {}))).kind).toBe("conflict");
    fetchMock.mockResolvedValueOnce(json(429, {}));
    expect((await fail(api.post("s", {}))).message).toBe(MESSAGES.rate);
  });

  it("jawaban bukan JSON dari proxy 502 dianggap server tak terjangkau", async () => {
    fetchMock.mockResolvedValue(new Response("<html>Bad gateway</html>", { status: 502 }));
    const e = await fail(api.get("x"));
    expect(e.message).toBe(MESSAGES.network);
  });

  it("errorMessage selalu menghasilkan teks Indonesia", () => {
    expect(errorMessage(new ApiError("Halo", "client", 400))).toBe("Halo");
    expect(errorMessage(new Error("boom"))).toMatch(/kesalahan/i);
  });
});

describe("IdempotentAttempt (kunci transaksi)", () => {
  it("kunci SAMA untuk isi yang sama, BARU untuk isi berbeda", () => {
    const a = new IdempotentAttempt();
    const k1 = a.keyFor({ total: 1 });
    expect(a.keyFor({ total: 1 })).toBe(k1);
    expect(a.keyFor({ total: 2 })).not.toBe(k1);
  });

  it("setelah berhasil (done) transaksi berikutnya memakai kunci baru", () => {
    const a = new IdempotentAttempt();
    const k1 = a.keyFor({ x: 1 });
    a.done();
    expect(a.keyFor({ x: 1 })).not.toBe(k1);
  });

  it("selamat dari muat ulang lewat snapshot", () => {
    const a = new IdempotentAttempt();
    const k1 = a.keyFor({ x: 1 });
    const b = new IdempotentAttempt(a.snapshot());
    expect(b.keyFor({ x: 1 })).toBe(k1);
  });

  it("kunci acak unik dan sesuai aturan server", () => {
    const s = new Set(Array.from({ length: 50 }, newIdempotencyKey));
    expect(s.size).toBe(50);
    for (const k of s) expect(k).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });
});
