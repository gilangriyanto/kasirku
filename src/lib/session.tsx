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
import { api, ApiError, onReachable, onSystemBlock, onUnauthorized, setCsrf } from "./api";
import type { Shift, SessionUser, StoreSettings, SystemStatus } from "./types";

type Status = "loading" | "anon" | "authed";

type SessionValue = {
  status: Status;
  user: SessionUser | null;
  shift: Shift | null;
  settings: StoreSettings;
  system: SystemStatus;
  /** false bila server tidak bisa dihubungi (banner "koneksi terputus"). */
  online: boolean;
  /** true bila kembali ke login karena sesi habis (bukan logout biasa). */
  expired: boolean;
  /** Nama toko untuk layar login (sebelum ada sesi) dan header. */
  storeName: string;
  login: (username: string, password: string) => Promise<SessionUser>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  changePassword: (current: string, next: string) => Promise<void>;
};

const Ctx = createContext<SessionValue | null>(null);
const OK: SystemStatus = { ok: true, code: null, message: null };
const RETURN_KEY = "kasirku-return-to";

export const rememberReturnPath = (path: string) => {
  try {
    if (path && path !== "/login") sessionStorage.setItem(RETURN_KEY, path);
  } catch {
    /* penyimpanan tidak tersedia: abaikan */
  }
};
export const takeReturnPath = (): string | null => {
  try {
    const v = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return v;
  } catch {
    return null;
  }
};

type Me = {
  user: Omit<SessionUser, "csrf"> & { csrf?: string | null };
  shift: Shift | null;
  system?: SystemStatus;
};

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [shift, setShift] = useState<Shift | null>(null);
  const [settings, setSettings] = useState<StoreSettings>({});
  const [system, setSystem] = useState<SystemStatus>(OK);
  const [online, setOnline] = useState(true);
  const [expired, setExpired] = useState(false);
  const [publicName, setPublicName] = useState("");
  const authed = useRef(false);

  const applyMe = useCallback((me: Me) => {
    const u = { ...me.user, csrf: me.user.csrf ?? "" } as SessionUser;
    setCsrf(u.csrf); // /auth/me membawa token CSRF sesi ini (juga setelah muat ulang halaman)
    setUser(u);
    setShift(me.shift);
    if (me.system) setSystem(me.system);
    authed.current = true;
    setStatus("authed");
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      setSettings(await api.get<StoreSettings>("settings"));
    } catch {
      /* pengaturan gagal dimuat: layar tetap jalan dengan nilai bawaan */
    }
  }, []);

  const drop = useCallback((wasExpired: boolean) => {
    authed.current = false;
    setCsrf(null);
    setUser(null);
    setShift(null);
    setStatus("anon");
    setExpired(wasExpired);
  }, []);

  const refresh = useCallback(async () => {
    try {
      applyMe(await api.get<Me>("auth/me"));
    } catch (e) {
      if (e instanceof ApiError && e.kind === "auth") return drop(authed.current);
      if (!authed.current) setStatus("anon");
    }
  }, [applyMe, drop]);

  // Pemulihan sesi saat halaman dimuat
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await api.get<Me>("auth/me");
        if (cancelled) return;
        applyMe(me);
        void loadSettings();
      } catch (e) {
        if (cancelled) return;
        setStatus("anon");
        if (!(e instanceof ApiError) || e.kind !== "auth") setOnline(false);
      }
      try {
        const s = await api.get<SystemStatus>("system/status");
        if (!cancelled) {
          setPublicName(s.store_name ?? "");
          setSystem(s);
        }
      } catch {
        /* status publik tidak bisa dimuat */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyMe, loadSettings]);

  // Peristiwa dari lapisan API: sesi habis, koneksi, sistem diperbarui
  useEffect(() => {
    const offs = [
      onUnauthorized(() => {
        if (authed.current) drop(true);
      }),
      onReachable(setOnline),
      onSystemBlock((s) => setSystem({ ok: false, code: s.code, message: s.message })),
    ];
    return () => offs.forEach((f) => f());
  }, [drop]);

  // Pantau status server tiap 30 detik (juga mendeteksi koneksi pulih) dan saat tab aktif kembali
  useEffect(() => {
    const check = async () => {
      try {
        const s = await api.get<SystemStatus>("system/status");
        setSystem(s);
        if (s.store_name) setPublicName(s.store_name);
      } catch {
        /* onReachable sudah menandai offline */
      }
    };
    const t = setInterval(check, 30_000);
    const vis = () => document.visibilityState === "visible" && void check();
    const on = () => void check();
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("online", on);
    window.addEventListener("offline", () => setOnline(false));
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("online", on);
    };
  }, []);

  const login = useCallback(
    async (username: string, password: string) => {
      const out = await api.post<{ user: SessionUser }>(
        "auth/login",
        { username, password },
        { noIdempotency: true },
      );
      setCsrf(out.user.csrf);
      setExpired(false);
      const me = await api.get<Me>("auth/me");
      applyMe({ ...me, user: { ...me.user, csrf: out.user.csrf } });
      void loadSettings();
      return out.user;
    },
    [applyMe, loadSettings],
  );

  const logout = useCallback(async () => {
    try {
      await api.post("auth/logout", {}, { noIdempotency: true });
    } catch {
      /* tetap keluar di layar walau server tidak terjangkau; cookie berakhir sendiri */
    }
    drop(false);
  }, [drop]);

  const changePassword = useCallback(
    async (current: string, next: string) => {
      await api.post("auth/password", { current, new: next }, { noIdempotency: true });
      await refresh();
    },
    [refresh],
  );

  const value = useMemo<SessionValue>(
    () => ({
      status,
      user,
      shift,
      settings,
      system,
      online,
      expired,
      storeName: settings.store_name || publicName || "KasirKu",
      login,
      logout,
      refresh,
      changePassword,
    }),
    [
      status,
      user,
      shift,
      settings,
      system,
      online,
      expired,
      publicName,
      login,
      logout,
      refresh,
      changePassword,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("SessionProvider diperlukan");
  return v;
}
