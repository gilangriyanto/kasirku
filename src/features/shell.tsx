import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  LayoutDashboard,
  ShoppingCart,
  ReceiptText,
  Package,
  Boxes,
  Truck,
  Users,
  ContactRound,
  Wallet,
  Clock3,
  ChartNoAxesCombined,
  UserRoundCog,
  ScrollText,
  Settings2,
  ChevronLeft,
  ChevronRight,
  Store,
  Bell,
  LogOut,
  Menu,
  CircleHelp,
  ArrowUpRight,
  DatabaseBackup,
  Construction,
} from "lucide-react";
import { canOpen, homeFor, isConnected } from "@/lib/access";
import { api } from "@/lib/api";
import { ROLE_LABEL, qtyText } from "@/lib/format";
import { rememberReturnPath, useSession } from "@/lib/session";
import type { Page, Product } from "@/lib/types";
import { AccountDialog, ForcePasswordChange } from "./auth";
import { StatusBanners } from "./system";
import { Button, Heading, Modal } from "./ui";
import { toast } from "sonner";
export const menu = [
  { label: "Dashboard", path: "/", icon: LayoutDashboard, group: "UTAMA" },
  { label: "Kasir", path: "/kasir", icon: ShoppingCart, group: "UTAMA" },
  { label: "Riwayat Transaksi", path: "/riwayat", icon: ReceiptText, group: "UTAMA" },
  { label: "Produk", path: "/produk", icon: Package, group: "INVENTORI" },
  { label: "Stok", path: "/stok", icon: Boxes, group: "INVENTORI" },
  { label: "Pembelian", path: "/pembelian", icon: Truck, group: "INVENTORI" },
  { label: "Supplier", path: "/supplier", icon: ContactRound, group: "RELASI" },
  { label: "Pelanggan", path: "/pelanggan", icon: Users, group: "RELASI" },
  { label: "Kas", path: "/kas", icon: Wallet, group: "KEUANGAN" },
  { label: "Shift Kasir", path: "/shift", icon: Clock3, group: "KEUANGAN" },
  { label: "Laporan", path: "/laporan", icon: ChartNoAxesCombined, group: "KEUANGAN" },
  { label: "Pengguna", path: "/pengguna", icon: UserRoundCog, group: "PENGATURAN" },
  { label: "Pengaturan", path: "/pengaturan", icon: Settings2, group: "PENGATURAN" },
  { label: "Audit Log", path: "/audit", icon: ScrollText, group: "PENGATURAN" },
  { label: "Pembaruan Database", path: "/pembaruan", icon: DatabaseBackup, group: "PENGATURAN" },
] as const;

/** Halaman yang belum disambungkan ke server (Langkah 3B dst.): tidak menampilkan data contoh yang menyesatkan. */
function NotConnected({ title }: { title: string }) {
  return (
    <>
      <Heading title={title} description="Halaman ini sedang disambungkan ke server." />
      <div className="panel" style={{ padding: 24, maxWidth: 560 }}>
        <p>
          <Construction size={18} style={{ verticalAlign: "middle" }} /> Halaman{" "}
          <strong>{title}</strong> belum tersambung ke data toko yang sebenarnya, jadi sengaja belum
          ditampilkan agar tidak menyesatkan. Untuk saat ini gunakan menu{" "}
          <Link to="/kasir">Kasir</Link>.
        </p>
      </div>
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { status, user, settings, storeName, logout } = useSession();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [notice, setNotice] = useState(false);
  const [account, setAccount] = useState(false);
  const low = useQuery({
    queryKey: ["low-stock"],
    queryFn: () => api.get<Page<Product>>("products", { low_stock: 1, per_page: 5 }),
    enabled: status === "authed" && !!user && !user.must_change_password,
    staleTime: 60_000,
    retry: false,
  });

  useEffect(() => {
    if (status === "anon" && pathname !== "/login") {
      rememberReturnPath(pathname); // setelah login kembali ke halaman ini; keranjang tersimpan di perangkat
      navigate({ to: "/login" });
    } else if (
      status === "authed" &&
      user &&
      !user.must_change_password &&
      !canOpen(user.role, pathname)
    ) {
      toast.error("Anda tidak memiliki akses ke halaman itu.");
      navigate({ to: homeFor(user.role) });
    }
  }, [status, user, pathname, navigate]);

  if (pathname === "/login") return <>{children}</>;
  if (status === "loading" || status === "anon" || !user)
    return <div className="loading">Menyiapkan KasirKu…</div>;
  if (user.must_change_password) return <ForcePasswordChange />;
  if (!canOpen(user.role, pathname)) return <div className="loading">Menyiapkan KasirKu…</div>;
  const visible = menu.filter((m) => canOpen(user.role, m.path));
  const current = menu.find((m) => m.path === pathname);
  const lowCount = low.data?.total ?? 0;
  return (
    <div
      className={
        "app-shell " + (collapsed ? "sidebar-collapsed " : "") + (mobile ? "mobile-open" : "")
      }
    >
      <aside className="sidebar">
        <Link to="/" className="brand">
          <div className="brand-icon">
            <Store size={24} />
          </div>
          <span>
            Kasir<span className="brand-ku">Ku</span>
            <small>POINT OF SALE</small>
          </span>
        </Link>
        <button
          className="store-card"
          onClick={() =>
            user.role === "owner"
              ? navigate({ to: "/pengaturan" })
              : toast.info(settings.address || storeName)
          }
        >
          <div className="store-avatar">
            <Store size={19} />
          </div>
          <div>
            <strong>{storeName}</strong>
            <small>{settings.phone || settings.address?.split(",")[0] || ""}</small>
          </div>
          <ChevronRight size={15} />
        </button>
        <nav>
          {visible.map((m, i) => (
            <div key={m.path}>
              {(i === 0 || visible[i - 1]?.group !== m.group) && (
                <div className="nav-group">{m.group}</div>
              )}
              <Link
                to={m.path}
                className={"nav-link " + (pathname === m.path ? "active" : "")}
                onClick={() => setMobile(false)}
              >
                <m.icon size={19} />
                <span>{m.label}</span>
                {m.path === "/kasir" && <span className="nav-tag">POS</span>}
              </Link>
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <Button
            className="collapse-button"
            variant="ghost"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? "Perluas sidebar" : "Ringkas sidebar"}
          >
            {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
            <span>Ringkas menu</span>
          </Button>
        </div>
      </aside>
      <div className="workspace">
        <StatusBanners />
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="mobile-menu"
              aria-label="Buka menu"
              onClick={() => setMobile(!mobile)}
            >
              <Menu size={22} />
            </button>
            <Store size={15} />
            <span>{storeName}</span>
            <ChevronRight size={13} />
            <strong>{current?.label ?? "Halaman"}</strong>
          </div>
          <div className="topbar-right">
            <span className="header-date">
              {new Date().toLocaleDateString("id-ID", {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
            </span>
            <button
              className="notification-button"
              aria-label="Notifikasi"
              onClick={() => setNotice(true)}
            >
              <Bell size={19} />
              {lowCount > 0 && <i />}
            </button>
            <button
              className="header-user"
              aria-label="Akun saya: ganti password"
              title="Ganti password"
              onClick={() => setAccount(true)}
            >
              <div className="avatar">
                {user.name
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")}
              </div>
              <div>
                <strong>{user.name}</strong>
                <small>{ROLE_LABEL[user.role]}</small>
              </div>
            </button>
            <button
              className="logout-button"
              aria-label="Logout"
              title="Logout"
              onClick={async () => {
                await logout();
                navigate({ to: "/login" });
                toast.success("Anda berhasil keluar.");
              }}
            >
              <LogOut size={17} />
            </button>
          </div>
        </header>
        <main className="main-content">
          {isConnected(pathname) ? children : <NotConnected title={current?.label ?? "Halaman"} />}
        </main>
        <footer className="app-footer">
          <span>© {new Date().getFullYear()} KasirKu. Kelola toko, lebih mudah.</span>
          <button
            onClick={() =>
              toast.info(
                "Bantuan: tekan F2 untuk mencari produk dan F9 untuk membayar di layar Kasir.",
              )
            }
          >
            <CircleHelp size={14} />
            Pusat bantuan
            <ArrowUpRight size={12} />
          </button>
        </footer>
      </div>
      <Modal title="Notifikasi toko" open={notice} onClose={() => setNotice(false)}>
        <p>{lowCount} produk memerlukan perhatian stok.</p>
        {low.data?.items.map((p) => (
          <div className="notification-row" key={p.id}>
            {p.name}
            <strong>
              {qtyText(p.stock)} {p.unit}
            </strong>
          </div>
        ))}
        {user.role === "owner" && (
          <Button
            onClick={() => {
              setNotice(false);
              navigate({ to: "/stok" });
            }}
          >
            Lihat stok
          </Button>
        )}
      </Modal>
      <AccountDialog open={account} onClose={() => setAccount(false)} />
    </div>
  );
}
