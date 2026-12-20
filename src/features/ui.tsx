import { useId, useState, type ReactNode } from "react";
import { Search, ChevronLeft, ChevronRight, Download, Printer, Plus, X } from "lucide-react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { csv } from "@/lib/demo";
import { toast } from "sonner";
export { Button, Input };
export function Heading({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
export function Modal({
  title,
  open,
  onClose,
  children,
  description,
  wide,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  description?: string;
  wide?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        className={"max-h-[90vh] overflow-y-auto " + (wide ? "sm:max-w-4xl" : "sm:max-w-xl")}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description ?? title}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
export function Confirm({
  title,
  onConfirm,
  children,
}: {
  title: string;
  onConfirm: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <span onClick={() => setOpen(true)}>{children}</span>
      <Modal title={title} open={open} onClose={() => setOpen(false)}>
        <p>Apakah Anda yakin ingin melanjutkan?</p>
        <div className="modal-actions">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Batal
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              onConfirm();
              setOpen(false);
            }}
          >
            Ya, lanjutkan
          </Button>
        </div>
      </Modal>
    </>
  );
}
/** Kotak centang dengan label yang terhubung ke input (teks bisa diklik). */
export function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="checkbox-label">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      aria-label={label}
      className="select"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((o) => (
        <option value={o.value} key={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
export function Status({ children, tone = "success" }: { children: ReactNode; tone?: string }) {
  return (
    <span className={"status status-" + tone}>
      <span className="status-dot" />
      {children}
    </span>
  );
}
export function Export({
  rows,
  name = "kasirku",
}: {
  rows: Record<string, unknown>[];
  name?: string;
}) {
  return (
    <Button
      variant="outline"
      onClick={() => {
        if (!rows.length) {
          toast.error("Tidak ada data untuk diekspor.");
          return;
        }
        csv(rows, name);
        toast.success("File CSV berhasil diunduh.");
      }}
    >
      <Download size={15} />
      Export CSV
    </Button>
  );
}
export function Print() {
  return (
    <Button variant="outline" onClick={() => window.print()}>
      <Printer size={15} />
      Cetak
    </Button>
  );
}
export function Add({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button onClick={onClick}>
      <Plus size={16} />
      {children}
    </Button>
  );
}
export function DataTable({
  headers,
  rows,
  onRow,
  searchPlaceholder = "Cari data...",
  tools,
  empty = "Tidak ada data yang ditemukan.",
}: {
  headers: string[];
  rows: { key: string; cells: ReactNode[]; search: string }[];
  onRow?: (key: string) => void;
  searchPlaceholder?: string;
  tools?: ReactNode;
  empty?: string;
}) {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const q = search.q ?? "";
  const filtered = rows.filter((r) => r.search.toLowerCase().includes(q.toLowerCase()));
  const page = Math.min(Math.max(1, search.page ?? 1), Math.max(1, Math.ceil(filtered.length / 8)));
  const update = (values: { q?: string; page?: number }) =>
    navigate({ to: ".", search: (prev) => ({ ...prev, ...values }) });
  return (
    <div className="panel table-panel">
      <div className="table-tools">
        <div className="search-box">
          <Search size={17} />
          <Input
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={q}
            onChange={(e) => update({ q: e.target.value, page: 1 })}
          />
        </div>
        {tools}
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.slice((page - 1) * 8, page * 8).map((r) => (
              <tr
                key={r.key}
                className={onRow ? "clickable" : ""}
                onClick={() => onRow?.(r.key)}
                tabIndex={onRow ? 0 : undefined}
                onKeyDown={(e) => e.key === "Enter" && onRow?.(r.key)}
              >
                {r.cells.map((c, i) => (
                  <td key={i}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length && <div className="empty">{empty}</div>}
      </div>
      <div className="table-footer">
        <span>
          Menampilkan {filtered.length ? (page - 1) * 8 + 1 : 0}–
          {Math.min(page * 8, filtered.length)} dari {filtered.length} data
        </span>
        <div>
          <Button
            variant="outline"
            size="icon"
            aria-label="Halaman sebelumnya"
            disabled={page <= 1}
            onClick={() => update({ page: page - 1 })}
          >
            <ChevronLeft size={16} />
          </Button>
          <span className="page-number">{page}</span>
          <Button
            variant="outline"
            size="icon"
            aria-label="Halaman berikutnya"
            disabled={page * 8 >= filtered.length}
            onClick={() => update({ page: page + 1 })}
          >
            <ChevronRight size={16} />
          </Button>
        </div>
      </div>
    </div>
  );
}
export function TabsBar({
  tabs,
  active,
  onChange,
}: {
  tabs: string[];
  active: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="tabs-bar" role="tablist">
      {tabs.map((t) => (
        <button
          role="tab"
          aria-selected={active === t}
          key={t}
          className={active === t ? "active" : ""}
          onClick={() => onChange(t)}
        >
          {t}
        </button>
      ))}
    </div>
  );
}
export const searchSchema = (
  s: Record<string, unknown>,
): {
  q?: string;
  page?: number;
  tab?: string;
  from?: string;
  until?: string;
  filter?: string;
  cashier?: string;
} => ({
  ...(typeof s["q"] === "string" ? { q: s["q"] } : {}),
  ...(typeof s["page"] === "number" ? { page: s["page"] } : {}),
  ...(typeof s["tab"] === "string" ? { tab: s["tab"] } : {}),
  ...(typeof s["from"] === "string" ? { from: s["from"] } : {}),
  ...(typeof s["until"] === "string" ? { until: s["until"] } : {}),
  ...(typeof s["filter"] === "string" ? { filter: s["filter"] } : {}),
  ...(typeof s["cashier"] === "string" ? { cashier: s["cashier"] } : {}),
});
export function useFilters(defaultTab = "") {
  const s = useSearch({ strict: false });
  const navigate = useNavigate();
  const update = (value: Partial<ReturnType<typeof searchSchema>>) =>
    navigate({ to: ".", search: (prev) => ({ ...prev, ...value, page: 1 }) });
  return { ...s, tab: s.tab ?? defaultTab, update };
}
