import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { IdempotentAttempt } from "@/lib/api";
import { useSession } from "@/lib/session";
import { emptyCart, type CartState } from "./cart";

// Keranjang disimpan di perangkat (per pengguna) supaya TIDAK hilang saat pindah halaman, muat ulang, atau sesi habis.
// Yang disimpan hanya pilihan kasir (produk, jumlah, satuan, diskon, pelanggan): harga & total selalu dari server.
const KEY = "kasirku-cart-v1:";

type Stored = { cart: CartState; attempt: { key: string; sig: string } | null };

type CartValue = {
  cart: CartState;
  setCart: (next: CartState | ((c: CartState) => CartState)) => void;
  clear: () => void;
  /** Kunci idempotensi untuk transaksi yang sedang dibayar (bertahan saat muat ulang). */
  attempt: IdempotentAttempt;
  persistAttempt: () => void;
};

const Ctx = createContext<CartValue | null>(null);

function load(userId: number): Stored {
  try {
    const raw = localStorage.getItem(KEY + userId);
    if (raw) {
      const p = JSON.parse(raw) as Stored;
      if (p && p.cart && Array.isArray(p.cart.lines))
        return { cart: { ...emptyCart(), ...p.cart }, attempt: p.attempt ?? null };
    }
  } catch {
    /* data tersimpan rusak: mulai dari keranjang kosong */
  }
  return { cart: emptyCart(), attempt: null };
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const userId = user?.id ?? null;
  const [cart, setCartState] = useState<CartState>(emptyCart);
  const attemptRef = useRef(new IdempotentAttempt());
  const loadedFor = useRef<number | null>(null);

  // Muat saat pengguna berganti (login/logout)
  useEffect(() => {
    if (userId === null) {
      loadedFor.current = null;
      setCartState(emptyCart());
      attemptRef.current = new IdempotentAttempt();
      return;
    }
    const s = load(userId);
    attemptRef.current = new IdempotentAttempt(s.attempt);
    setCartState(s.cart);
    loadedFor.current = userId;
  }, [userId]);

  const save = useCallback(
    (c: CartState) => {
      if (userId === null || loadedFor.current !== userId) return;
      try {
        const stored: Stored = { cart: c, attempt: attemptRef.current.snapshot() };
        if (!c.lines.length && !c.customer && !stored.attempt)
          localStorage.removeItem(KEY + userId);
        else localStorage.setItem(KEY + userId, JSON.stringify(stored));
      } catch {
        /* penyimpanan penuh/tidak tersedia: keranjang tetap ada di layar */
      }
    },
    [userId],
  );

  useEffect(() => save(cart), [cart, save]);

  const [, bump] = useState(0);
  const value = useMemo<CartValue>(
    () => ({
      cart,
      setCart: (next) => setCartState((c) => (typeof next === "function" ? next(c) : next)),
      clear: () => {
        attemptRef.current.done();
        setCartState(emptyCart());
        bump((n) => n + 1);
      },
      attempt: attemptRef.current,
      persistAttempt: () => save(cart),
    }),
    [cart, save],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart(): CartValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("CartProvider diperlukan");
  return v;
}
