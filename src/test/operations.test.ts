import { describe, expect, it } from "vitest";
import { type Count } from "@/lib/demo";
import { sampleSeed as seed } from "./demo-fixture";
import {
  adjustStock,
  makePurchases,
  payDebt,
  returnPurchase,
  saveCount,
  shiftExpected,
} from "@/lib/operations";
describe("Inventory and finance operations", () => {
  it("manual stock adjustment records the reason and rejects a negative final stock", () => {
    const d = seed();
    const r = adjustStock(d, "P2", -2, "Rusak");
    expect(r.products[1]!.stock).toBe(36);
    expect(r.movements[0]!.note).toBe("Rusak");
    expect(() => adjustStock(d, "P2", -39, "Rusak")).toThrow("stok akhir");
  });
  it("draft opname does not change stock; finalization replaces physical stock and records the difference", () => {
    const d = seed();
    const c: Count = {
      id: "TEST",
      date: new Date().toISOString(),
      status: "Draft",
      rows: [{ productId: "P2", system: 38, physical: 40, note: "Koreksi" }],
    };
    const draft = saveCount(d, c, false);
    expect(draft.products[1]!.stock).toBe(38);
    const final = saveCount(draft, c, true);
    expect(final.products[1]!.stock).toBe(40);
    expect(final.movements[0]!.qty).toBe(2);
    expect(() => saveCount(final, c, true)).toThrow("sudah difinalisasi");
  });
  it("opname rejects negative physical stock", () => {
    expect(() =>
      saveCount(
        seed(),
        {
          id: "T",
          date: "",
          status: "Draft",
          rows: [{ productId: "P2", system: 38, physical: -1, note: "" }],
        },
        true,
      ),
    ).toThrow("tidak boleh minus");
  });
  it("purchase adds stock, updates cost and adds supplier debt for tempo", () => {
    const d = seed();
    const r = makePurchases(
      d,
      [{ productId: "P2", qty: 5, cost: 15000 }],
      "S0",
      "Tempo",
      "2027-01-10",
    );
    expect(r.products[1]!.stock).toBe(43);
    expect(r.products[1]!.cost).toBe(15000);
    expect(r.suppliers[0]!.debt).toBe(825000);
    expect(r.movements[0]!.qty).toBe(5);
  });
  it("tempo purchase requires a due date and quantity must be positive", () => {
    expect(() =>
      makePurchases(seed(), [{ productId: "P2", qty: 1, cost: 15000 }], "S0", "Tempo", ""),
    ).toThrow("jatuh tempo");
    expect(() =>
      makePurchases(seed(), [{ productId: "P2", qty: -1, cost: 15000 }], "S0", "Lunas", ""),
    ).toThrow("Jumlah minimal");
  });
  it("paid purchase records cash outflow", () => {
    const r = makePurchases(seed(), [{ productId: "P2", qty: 2, cost: 15000 }], "S0", "Lunas", "");
    expect(r.cash[0]!.type).toBe("Keluar");
    expect(r.cash[0]!.amount).toBe(30000);
  });
  it("purchase return decreases stock and supplier debt without allowing excess return", () => {
    const r = makePurchases(
      seed(),
      [{ productId: "P2", qty: 5, cost: 15000 }],
      "S0",
      "Tempo",
      "2027-01-10",
    );
    const id = r.purchases[0]!.id;
    const result = returnPurchase(r, id, 2);
    expect(result.products[1]!.stock).toBe(41);
    expect(result.suppliers[0]!.debt).toBe(795000);
    expect(() => returnPurchase(result, id, 4)).toThrow("Jumlah retur");
  });
  it("partial bon payment reduces customer balance and records incoming cash", () => {
    const r = payDebt(seed(), "customers", "C0", 10000);
    expect(r.customers[0]!.debt).toBe(175000);
    expect(r.cash[0]!.type).toBe("Masuk");
    expect(() => payDebt(seed(), "customers", "C0", 185001)).toThrow("tidak melebihi");
  });
  it("partial supplier payment reduces debt and records outgoing cash", () => {
    const r = payDebt(seed(), "suppliers", "S0", 10000);
    expect(r.suppliers[0]!.debt).toBe(740000);
    expect(r.cash[0]!.type).toBe("Keluar");
  });
  it("expected drawer only includes cash transactions by the same cashier during shift", () => {
    const d = seed();
    const shift = {
      id: "T",
      date: "2026-01-01T00:00:00Z",
      cashier: "Uji",
      opening: 200000,
      expected: 0,
      physical: 0,
      status: "Aktif",
      closed: "",
    };
    const base = d.sales[0]!;
    d.sales = [
      {
        ...base,
        cashier: "Uji",
        date: "2026-01-01T01:00:00Z",
        method: "Tunai",
        total: 50000,
        returned: 10000,
      },
      { ...base, cashier: "Uji", date: "2026-01-01T01:00:00Z", method: "QRIS", total: 30000 },
      { ...base, cashier: "Lain", date: "2026-01-01T01:00:00Z", method: "Tunai", total: 10000 },
    ];
    expect(shiftExpected(d, shift)).toBe(240000);
  });
});
