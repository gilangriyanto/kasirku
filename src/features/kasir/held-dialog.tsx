import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { dateTime } from "@/lib/format";
import type { Customer, HeldCart, HeldSummary, Product } from "@/lib/types";
import { Button, Confirm, Modal } from "../ui";
import type { CartCustomer, CartLine, CartState } from "./cart";

export const heldKey = ["held"] as const;

/** Daftar transaksi ditahan (dari server). Melanjutkan = memuat keranjang dengan harga/produk terbaru + peringatan perubahan. */
export function HeldDialog({
  open,
  onClose,
  cartHasItems,
  onResume,
}: {
  open: boolean;
  onClose: () => void;
  cartHasItems: boolean;
  onResume: (cart: CartState, warnings: string[]) => void;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<number | null>(null);
  const q = useQuery({
    queryKey: heldKey,
    queryFn: () => api.get<HeldSummary[]>("held"),
    enabled: open,
    staleTime: 0,
  });

  const resume = async (h: HeldSummary) => {
    setBusy(h.id);
    try {
      const d = await api.get<HeldCart>(`held/${h.id}`);
      const lines: CartLine[] = [];
      // Detail produk (satuan, desimal, dll.) diambil dari server supaya baris keranjang lengkap
      for (const it of d.items) {
        const p = await api.get<Product>(`products/${it.product_id}`);
        lines.push({
          productId: p.id,
          name: p.name,
          code: p.code,
          baseUnit: p.unit ?? "",
          allowDecimal: p.allow_decimal,
          stock: p.stock,
          sellUnits: p.sell_units,
          qty: it.qty,
          unitId: it.unit_id,
          discount: it.discount,
          listPrice: p.price,
        });
      }
      let customer: CartCustomer | null = null;
      if (d.customer_id) {
        const c = await api.get<Customer>(`customers/${d.customer_id}`);
        customer = {
          id: c.id,
          name: c.name,
          priceGroup: c.price_group ?? "umum",
          balance: c.balance,
          creditLimit: c.credit_limit ?? null,
        };
      }
      onResume(
        {
          lines,
          customer,
          discountType: d.discount_type,
          discountValue: String(d.discount_value ?? ""),
          heldId: d.id,
        },
        d.warnings,
      );
      onClose();
      toast.success("Transaksi dilanjutkan. Periksa harga dan jumlahnya sebelum membayar.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const discard = async (h: HeldSummary) => {
    try {
      await api.post(`held/${h.id}/discard`, {});
      void qc.invalidateQueries({ queryKey: heldKey });
      toast.success("Transaksi ditahan dihapus.");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <Modal title="Transaksi Ditahan" open={open} onClose={onClose}>
      {q.isPending && <p>Memuat…</p>}
      {q.isError && <p className="form-error">{errorMessage(q.error)}</p>}
      {q.data && !q.data.length && <p>Belum ada transaksi yang ditahan.</p>}
      {q.data?.map((h) => (
        <div className="held-row" key={h.id}>
          <div>
            <strong>{h.label || h.customer_name || "Transaksi #" + h.id}</strong>
            <p>
              {h.item_count} produk · {dateTime(h.created_at)} · {h.cashier_name}
            </p>
          </div>
          <Button disabled={cartHasItems || busy === h.id} onClick={() => void resume(h)}>
            {busy === h.id ? "Memuat…" : "Lanjutkan"}
          </Button>
          <Confirm title="Hapus transaksi ditahan?" onConfirm={() => void discard(h)}>
            <Button variant="outline" size="icon" aria-label={"Hapus tahanan " + h.id}>
              <Trash2 size={16} />
            </Button>
          </Confirm>
        </div>
      ))}
      {cartHasItems && <p>Kosongkan atau tahan keranjang saat ini sebelum melanjutkan.</p>}
      <p className="field-hint">
        Transaksi yang ditahan tidak mengurangi stok dan kedaluwarsa otomatis sesuai pengaturan
        Pemilik.
      </p>
    </Modal>
  );
}
