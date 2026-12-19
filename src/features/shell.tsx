import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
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
  Settings2,
  ChevronLeft,
  ChevronRight,
  Store,
  Bell,
  LogOut,
  Menu,
  ShieldCheck,
  CircleHelp,
  ArrowUpRight,
} from "lucide-react";
import { useDemo } from "./store";
import { allowed } from "@/lib/demo";
import { Button, Modal } from "./ui";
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
] as const;
export function Shell({ children }: { children: ReactNode }) {
  const { data, setData, ready } = useDemo();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [notice, setNotice] = useState(false);
  const user = data.users.find((u) => u.id === data.session && u.active);
  useEffect(() => {
    if (!ready) return;
    if (!user && pathname != "/login") navigate({ to: "/login" });
    else if (user && !allowed(user.role, pathname)) navigate({ to: "/kasir" });
  }, [ready, user, pathname, navigate]);
  if (pathname === "/login") return <>{children}</>;
  if (!ready || !user || !allowed(user.role, pathname))
    return <div className="loading">Menyiapkan KasirKu…</div>;
  const visible = menu.filter((m) => allowed(user.role, m.path));
  const low = data.products.filter((p) => p.stock <= p.low);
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
            user.role === "Pemilik"
              ? navigate({ to: "/pengaturan" })
              : toast.info(data.settings.address)
          }
        >
          <div className="store-avatar">
            <Store size={19} />
          </div>
          <div>
            <strong>{data.settings.name}</strong>
            <small>Cilacap, Jawa Tengah</small>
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
          <div className="demo-note">
            <ShieldCheck size={18} />
            <div>
              <strong>Mode Demo</strong>
              <small>Data aman di perangkat Anda</small>
            </div>
          </div>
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
            <span>{data.settings.name}</span>
            <ChevronRight size={13} />
            <strong>{menu.find((m) => m.path === pathname)?.label ?? "Halaman"}</strong>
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
            <span className="demo-badge">DEMO</span>
            <button
              className="notification-button"
              aria-label="Notifikasi"
              onClick={() => setNotice(true)}
            >
              <Bell size={19} />
              <i />
            </button>
            <div className="header-user">
              <div className="avatar">
                {user.name
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")}
              </div>
              <div>
                <strong>{user.name}</strong>
                <small>{user.role}</small>
              </div>
            </div>
            <button
              className="logout-button"
              aria-label="Logout"
              title="Logout"
              onClick={() => {
                setData((d) => ({ ...d, session: null }));
                navigate({ to: "/login" });
                toast.success("Anda berhasil keluar.");
              }}
            >
              <LogOut size={17} />
            </button>
          </div>
        </header>
        <main className="main-content">{children}</main>
        <footer className="app-footer">
          <span>© {new Date().getFullYear()} KasirKu. Kelola toko, lebih mudah.</span>
          <button
            onClick={() =>
              toast.info(
                "Bantuan demo: F2 untuk cari produk, F9 untuk bayar. Akun owner dan kasir menggunakan sandi 123456.",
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
        <p>{low.length} produk memerlukan perhatian stok.</p>
        {low.slice(0, 5).map((p) => (
          <div className="notification-row" key={p.id}>
            {p.name}
            <strong>
              {p.stock} {p.unit}
            </strong>
          </div>
        ))}
        <Button
          onClick={() => {
            setNotice(false);
            navigate({ to: "/stok" });
          }}
        >
          Lihat stok
        </Button>
      </Modal>
    </div>
  );
}
