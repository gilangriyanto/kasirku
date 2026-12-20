import { Store } from "lucide-react";
import type { SaleResult, StoreSettings } from "@/lib/types";
import { dateTime, METHOD_LABEL, qtyText, rupiah } from "@/lib/format";

/** Struk dari data transaksi di server (snapshot saat transaksi: tidak berubah walau katalog berubah). Profil toko dari pengaturan. */
export function Receipt({
  sale,
  settings,
  copy = false,
}: {
  sale: SaleResult;
  settings: StoreSettings;
  /** Cetak ulang: diberi label SALINAN supaya tidak dikira struk asli. */
  copy?: boolean;
}) {
  const paper = settings.paper === "80mm" ? "80mm" : "58mm";
  const showLogo = settings.show_logo !== "0";
  const voided = sale.status === "void";
  return (
    <div className={"thermal-receipt paper-" + paper}>
      <div className="receipt-header">
        {showLogo &&
          (settings.logo ? (
            <img src={settings.logo} width="50" height="50" alt="Logo toko" />
          ) : (
            <Store size={26} />
          ))}
        <h3>{settings.store_name || "Toko"}</h3>
        {settings.address && <p>{settings.address}</p>}
        {settings.phone && <p>{settings.phone}</p>}
      </div>
      <div className="receipt-rule" />
      {copy && (
        <p className="receipt-copy">
          <strong>*** SALINAN ***</strong>
        </p>
      )}
      {voided && (
        <p>
          <strong>*** TRANSAKSI DIBATALKAN ***</strong>
        </p>
      )}
      <p>{sale.invoice_no}</p>
      <p>{dateTime(sale.sold_at)}</p>
      <p>Kasir: {sale.cashier_name}</p>
      {sale.customer_name && <p>Pelanggan: {sale.customer_name}</p>}
      <div className="receipt-rule" />
      {sale.items.map((i, n) => (
        <div key={i.id ?? n}>
          <p>{i.product_name}</p>
          <div className="total-row">
            <span>
              {i.sold_unit && i.sold_unit_qty
                ? `${qtyText(i.sold_unit_qty)} ${i.sold_unit} (${qtyText(i.qty)} ${i.unit_name ?? ""})`
                : `${qtyText(i.qty)}${i.unit_name ? " " + i.unit_name : ""}`}{" "}
              <span className="nowrap">× {rupiah(i.unit_price)}</span>
            </span>
            <span className="nowrap">{rupiah(i.line_total)}</span>
          </div>
          {i.price_source === "tier" && <p>Harga grosir</p>}
          {i.price_source === "group" && i.list_price != null && (
            <p>
              Diskon grup: potongan {rupiah(i.group_discount ?? 0)} dari harga{" "}
              {rupiah(i.list_price)}
            </p>
          )}
          {i.discount > 0 && <p>Diskon item: {rupiah(i.discount)}</p>}
        </div>
      ))}
      <div className="receipt-rule" />
      <div className="total-row">
        <span>Subtotal</span>
        <span>{rupiah(sale.subtotal)}</span>
      </div>
      {sale.discount > 0 && (
        <div className="total-row">
          <span>Diskon</span>
          <span>− {rupiah(sale.discount)}</span>
        </div>
      )}
      {(sale.group_discount_total ?? 0) > 0 && (
        <div className="total-row">
          <span>Termasuk potongan grup</span>
          <span>{rupiah(sale.group_discount_total ?? 0)}</span>
        </div>
      )}
      {sale.tax > 0 && (
        <div className="total-row">
          <span>PPN</span>
          <span>{rupiah(sale.tax)}</span>
        </div>
      )}
      {sale.rounding !== 0 && (
        <div className="total-row">
          <span>Pembulatan</span>
          <span>{rupiah(sale.rounding)}</span>
        </div>
      )}
      <div className="total-row">
        <strong>TOTAL</strong>
        <strong>{rupiah(sale.total)}</strong>
      </div>
      <div className="total-row">
        <span>{METHOD_LABEL[sale.method] ?? sale.method}</span>
        <span>{rupiah(sale.received ?? 0)}</span>
      </div>
      {sale.payment_ref && (
        <div className="total-row">
          <span>No. referensi</span>
          <span>{sale.payment_ref}</span>
        </div>
      )}
      {sale.method === "cash" && (
        <div className="total-row">
          <span>Kembali</span>
          <span>{rupiah(sale.change_amount ?? 0)}</span>
        </div>
      )}
      {sale.method === "bon" && sale.due_date && <p>Bon — jatuh tempo {sale.due_date}</p>}
      {sale.returns && sale.returns.length > 0 && (
        <>
          <div className="receipt-rule" />
          <p>Retur:</p>
          {sale.returns.map((r) => (
            <div className="total-row" key={r.id}>
              <span>
                {r.product_name} <span className="nowrap">{qtyText(r.qty)}</span>
              </span>
              <span className="nowrap">− {rupiah(r.refund_amount)}</span>
            </div>
          ))}
        </>
      )}
      <div className="receipt-rule" />
      {settings.footer && <p className="receipt-footer">{settings.footer}</p>}
    </div>
  );
}
