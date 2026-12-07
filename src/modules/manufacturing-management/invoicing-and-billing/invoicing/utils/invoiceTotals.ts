// Totals for the invoice's tax and amount boxes, worked out in one place so the printed PDF
// (generateInvoicingPDF) and the on-screen preview (ConvertToInvoiceModal) always agree.

export interface InvoiceTotalsItem {
    unit_price: number;
    qty: number;
    discount_amount: number;
}

export interface InvoiceTotalsInput {
    items: InvoiceTotalsItem[];
    // The customer's "VAT Registered" and "Subject to EWT" flags (Directus returns 0 / 1).
    isVAT?: number | boolean | null;
    isEWT?: number | boolean | null;
}

export interface InvoiceTotals {
    isCustomerVat: boolean;
    grossTotal: number;
    discountTotal: number;
    netTotal: number;
    vatableSales: number;
    vatAmount: number;
    withholdingTax: number;
    totalAmountDue: number;
}

const isOn = (flag: number | boolean | null | undefined) => flag === 1 || flag === true;

export function computeInvoiceTotals({ items, isVAT, isEWT }: InvoiceTotalsInput): InvoiceTotals {
    const isCustomerVat = isOn(isVAT);
    const isCustomerEwt = isOn(isEWT);

    const grossTotal = items.reduce((s, i) => s + (i.unit_price * i.qty), 0) || 0;
    const discountTotal = items.reduce((s, i) => s + i.discount_amount, 0) || 0;
    const netTotal = grossTotal - discountTotal;

    // VAT calculation based on customer.isVAT (prices are VAT-inclusive)
    const vatableSales = isCustomerVat ? netTotal / 1.12 : 0;
    const vatAmount = isCustomerVat ? netTotal - vatableSales : 0;

    // EWT calculation: EWT Base = Sales - Discount - VAT payable; EWT amount = EWT Base * 1%
    const ewtBase = isCustomerVat ? vatableSales : netTotal;
    const withholdingTax = isCustomerEwt ? ewtBase * 0.01 : 0;
    const totalAmountDue = netTotal - withholdingTax;

    return { isCustomerVat, grossTotal, discountTotal, netTotal, vatableSales, vatAmount, withholdingTax, totalAmountDue };
}

// The template field values for the totals, formatted by the caller's own money format.
export function buildTotalsFieldValues(
    totals: InvoiceTotals,
    formatCurrency: (amount: number) => string
): Record<string, string> {
    return {
        vatable_sales: formatCurrency(totals.vatableSales),
        vat_amount: formatCurrency(totals.vatAmount),
        gross_total: formatCurrency(totals.grossTotal),
        discount_total: formatCurrency(totals.discountTotal),
        net_total: formatCurrency(totals.netTotal),
        total_amount_due: formatCurrency(totals.totalAmountDue),
        net_total_footer: formatCurrency(totals.netTotal),
        zero_rated: "0.00",
        exempt: totals.isCustomerVat ? "0.00" : formatCurrency(totals.netTotal),
        withholding_tax: formatCurrency(totals.withholdingTax),
        // Right-hand box of the BIR invoice: Total Sales (VAT Inclusive) → Less: VAT → Amount: Net of VAT → Add: VAT
        less_vat: formatCurrency(totals.vatAmount),
        net_of_vat: formatCurrency(totals.netTotal - totals.vatAmount),
        add_vat: formatCurrency(totals.vatAmount),
    };
}
