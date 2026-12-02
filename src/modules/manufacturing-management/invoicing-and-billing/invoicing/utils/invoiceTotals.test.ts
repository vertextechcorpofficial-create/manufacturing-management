import test from "node:test";
import assert from "node:assert/strict";
import { buildTotalsFieldValues, computeInvoiceTotals } from "./invoiceTotals";

const money = (n: number) => n.toFixed(2);

// 1,000 boxes at 1,140.00, VAT-inclusive prices, no discount
const items = [{ unit_price: 1140, qty: 1000, discount_amount: 0 }];

test("VAT-registered customer: VATable sales and VAT are split out of the VAT-inclusive total", () => {
    const fields = buildTotalsFieldValues(computeInvoiceTotals({ items, isVAT: 1, isEWT: 0 }), money);
    assert.equal(fields.gross_total, "1140000.00");
    assert.equal(fields.vatable_sales, "1017857.14");
    assert.equal(fields.vat_amount, "122142.86");
    assert.equal(fields.withholding_tax, "0.00");
    assert.equal(fields.total_amount_due, "1140000.00");
});

test("VAT-registered customer: the right-hand box has Less: VAT, Amount: Net of VAT and Add: VAT", () => {
    const fields = buildTotalsFieldValues(computeInvoiceTotals({ items, isVAT: 1, isEWT: 0 }), money);
    assert.equal(fields.less_vat, "122142.86");
    assert.equal(fields.net_of_vat, "1017857.14");
    assert.equal(fields.add_vat, "122142.86");
});

test("non-VAT customer: no VAT is split out, so Net of VAT is the whole net total", () => {
    const fields = buildTotalsFieldValues(computeInvoiceTotals({ items, isVAT: 0, isEWT: 0 }), money);
    assert.equal(fields.vatable_sales, "0.00");
    assert.equal(fields.vat_amount, "0.00");
    assert.equal(fields.exempt, "1140000.00");
    assert.equal(fields.less_vat, "0.00");
    assert.equal(fields.net_of_vat, "1140000.00");
    assert.equal(fields.add_vat, "0.00");
});

test("VAT and EWT customer: 1% withholding on the VAT-exclusive amount comes off the amount due", () => {
    const fields = buildTotalsFieldValues(computeInvoiceTotals({ items, isVAT: true, isEWT: true }), money);
    assert.equal(fields.withholding_tax, "10178.57");
    assert.equal(fields.total_amount_due, "1129821.43");
    assert.equal(fields.net_of_vat, "1017857.14");
});

test("discount is taken off before VAT is split out", () => {
    const discounted = [{ unit_price: 1140, qty: 1000, discount_amount: 40000 }];
    const fields = buildTotalsFieldValues(computeInvoiceTotals({ items: discounted, isVAT: 1, isEWT: 0 }), money);
    assert.equal(fields.net_total, "1100000.00");
    assert.equal(fields.vat_amount, "117857.14");
    assert.equal(fields.less_vat, "117857.14");
    assert.equal(fields.net_of_vat, "982142.86");
});
