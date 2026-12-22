import type { AuditLogRow, ItemLandedCostRow } from "../types";
import { formatTimestamp } from "./format";

export type ExcelColumnFormat = "text" | "integer" | "money4" | "rate6" | "percent";

export interface ExcelColumnSpec<T> {
    header: string;
    format?: ExcelColumnFormat;
    minWidth?: number;
    maxWidth?: number;
    wrapText?: boolean;
    value: (row: T) => string | number | null | undefined;
}

const NUMERIC_FORMATS = new Set<ExcelColumnFormat>([
    "integer",
    "money4",
    "rate6",
    "percent",
]);

function excelNumFmt(format: ExcelColumnFormat): string | undefined {
    switch (format) {
        case "integer":
            return "#,##0";
        case "money4":
            return "#,##0.0000";
        case "rate6":
            return "#,##0.000000";
        case "percent":
            return '0.00"%"';
        default:
            return undefined;
    }
}

function estimateRenderedLength(val: string | number | null, format: ExcelColumnFormat): number {
    if (val === null || val === "") return 0;
    if (typeof val === "number") {
        if (!Number.isFinite(val)) return 0;
        const decimals =
            format === "integer" ? 0 : format === "percent" ? 2 : format === "rate6" ? 6 : 4;
        const formatted = val.toLocaleString("en-US", {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
        });
        return formatted.length + (format === "percent" ? 2 : 1);
    }
    const lines = String(val).split(/\r?\n/);
    let longest = 0;
    for (const line of lines) {
        if (line.length > longest) longest = line.length;
    }
    return longest;
}

function sanitizeSheetName(name: string): string {
    const cleaned = name.replace(/[\\/?*[\]:]/g, " ").trim();
    return (cleaned || "Export").slice(0, 31);
}

function normalizeCellValue(
    raw: string | number | null | undefined,
    isNumeric: boolean
): string | number | null {
    if (raw === null || raw === undefined) return null;
    if (isNumeric) {
        if (typeof raw === "number") {
            return Number.isFinite(raw) ? raw : null;
        }
        const trimmed = String(raw).trim();
        if (!trimmed || trimmed === "-") return null;
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) ? parsed : trimmed;
    }
    const text = String(raw).trim();
    if (!text) return "-";
    if (text !== "-" && /^[=+\-@\t\r]/.test(text)) {
        return `'${text}`;
    }
    return text;
}

function columnNumberToLetter(colNum: number): string {
    let n = colNum;
    let letter = "";
    while (n > 0) {
        const rem = (n - 1) % 26;
        letter = String.fromCharCode(65 + rem) + letter;
        n = Math.floor((n - 1) / 26);
    }
    return letter;
}

/**
 * Generates and downloads a styled `.xlsx` workbook with auto-fitted column widths,
 * frozen filterable header row, and true Excel numeric formats.
 */
async function downloadExcel<T>(
    fileName: string,
    sheetName: string,
    columns: readonly ExcelColumnSpec<T>[],
    rows: readonly T[]
): Promise<void> {
    const ExcelJSModule = await import("exceljs");
    const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;

    const workbook = new ExcelJS.Workbook();
    workbook.created = new Date();
    const worksheet = workbook.addWorksheet(sanitizeSheetName(sheetName), {
        views: [{ state: "frozen", ySplit: 1 }],
    });

    const maxLengths = columns.map((col) => col.header.length + 4);

    const headerRow = worksheet.addRow(columns.map((col) => col.header));
    headerRow.height = 26;
    headerRow.eachCell((cell, colNumber) => {
        const spec = columns[colNumber - 1];
        const isNumeric = NUMERIC_FORMATS.has(spec?.format ?? "text");
        cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FF142C50" },
        };
        cell.alignment = {
            vertical: "middle",
            horizontal: isNumeric ? "right" : "left",
            wrapText: false,
        };
        cell.border = {
            top: { style: "thin", color: { argb: "FF0F2444" } },
            bottom: { style: "thin", color: { argb: "FF0F2444" } },
            left: { style: "thin", color: { argb: "FF244270" } },
            right: { style: "thin", color: { argb: "FF244270" } },
        };
    });

    rows.forEach((row, rowIndex) => {
        let maxLineCount = 1;
        const values = columns.map((col, colIdx) => {
            const format = col.format ?? "text";
            const isNumeric = NUMERIC_FORMATS.has(format);
            const normalized = normalizeCellValue(col.value(row), isNumeric);
            const len = estimateRenderedLength(normalized, format);
            if (len + 4 > maxLengths[colIdx]) {
                maxLengths[colIdx] = len + 4;
            }
            if (typeof normalized === "string" && col.wrapText) {
                const count = normalized.split(/\r?\n/).length;
                if (count > maxLineCount) maxLineCount = count;
            }
            return normalized;
        });

        const excelRow = worksheet.addRow(values);
        excelRow.height = maxLineCount > 1 ? Math.min(maxLineCount * 16 + 6, 180) : 20;
        const isAlt = rowIndex % 2 === 1;

        excelRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            const spec = columns[colNumber - 1];
            const format = spec?.format ?? "text";
            const isNumeric = NUMERIC_FORMATS.has(format);
            const numFmt = excelNumFmt(format);

            cell.font = { name: "Calibri", size: 10, color: { argb: "FF0F172A" } };
            if (isAlt) {
                cell.fill = {
                    type: "pattern",
                    pattern: "solid",
                    fgColor: { argb: "FFF8FAFC" },
                };
            }
            cell.alignment = {
                vertical: maxLineCount > 1 ? "top" : "middle",
                horizontal: isNumeric ? "right" : "left",
                wrapText: Boolean(spec?.wrapText),
            };
            if (numFmt && typeof cell.value === "number") {
                cell.numFmt = numFmt;
            }
            cell.border = {
                bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
                left: { style: "thin", color: { argb: "FFF1F5F9" } },
                right: { style: "thin", color: { argb: "FFF1F5F9" } },
            };
        });
    });

    // Apply auto-fitted column widths clamped to [minWidth, maxWidth]
    columns.forEach((col, colIdx) => {
        const minW = col.minWidth ?? 12;
        const maxW = col.maxWidth ?? 56;
        const computed = Math.max(minW, Math.min(maxW, maxLengths[colIdx]));
        worksheet.getColumn(colIdx + 1).width = computed;
    });

    // Enable auto-filter on the header row
    if (columns.length > 0) {
        const lastColLetter = columnNumberToLetter(columns.length);
        worksheet.autoFilter = `A1:${lastColLetter}${Math.max(rows.length + 1, 1)}`;
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

export async function downloadItemsExcel(
    items: readonly ItemLandedCostRow[],
    timeZone: string
): Promise<void> {
    const columns: ExcelColumnSpec<ItemLandedCostRow>[] = [
        { header: "Item Code", minWidth: 14, maxWidth: 24, value: (r) => r.productCode },
        { header: "Item Name", minWidth: 28, maxWidth: 46, value: (r) => r.productName },
        { header: "Type", minWidth: 18, maxWidth: 26, value: (r) => r.productTypeName },
        { header: "UOM", minWidth: 10, maxWidth: 14, value: (r) => r.uom },
        {
            header: "Active Suppliers",
            format: "integer",
            minWidth: 16,
            maxWidth: 18,
            value: (r) => r.activeSupplierCount,
        },
        {
            header: "Min (PHP)",
            format: "money4",
            minWidth: 16,
            maxWidth: 22,
            value: (r) => r.minPhp,
        },
        {
            header: "Max (PHP)",
            format: "money4",
            minWidth: 16,
            maxWidth: 22,
            value: (r) => r.maxPhp,
        },
        {
            header: "Spread %",
            format: "percent",
            minWidth: 14,
            maxWidth: 18,
            value: (r) => r.spreadPct,
        },
        {
            header: "Supplier Median (PHP)",
            format: "money4",
            minWidth: 21,
            maxWidth: 26,
            value: (r) => r.supplierMedianPhp,
        },
        {
            header: "PO Reg. Median (PHP)",
            format: "money4",
            minWidth: 21,
            maxWidth: 26,
            value: (r) => r.poRegMedianPhp,
        },
        {
            header: "PO Samples",
            format: "integer",
            minWidth: 12,
            maxWidth: 15,
            value: (r) => r.poRegSampleCount,
        },
        {
            header: "Variance vs PO %",
            format: "percent",
            minWidth: 18,
            maxWidth: 22,
            value: (r) => r.varianceVsPoPct,
        },
        {
            header: `Last Updated (${timeZone || "UTC"})`,
            minWidth: 23,
            maxWidth: 28,
            value: (r) => formatTimestamp(r.lastUpdatedAtUtc, timeZone),
        },
        {
            header: "Active Supplier Quotes",
            minWidth: 38,
            maxWidth: 72,
            wrapText: true,
            value: (r) => {
                const lines = r.quotes
                    .filter((q) => q.status === "Active")
                    .map(
                        (q) =>
                            `${q.supplierName} (${q.currencyCode} ${q.inputAmount} @ ${q.fxRate} = PHP ${q.phpEquivalent}, eff ${q.effectiveDate})`
                    );
                return lines.length > 0 ? lines.join("\n") : "-";
            },
        },
    ];

    const stamp = new Date().toISOString().slice(0, 10);
    await downloadExcel(
        `raw-materials-landed-cost-${stamp}.xlsx`,
        "Landed Cost Items",
        columns,
        items
    );
}

export async function downloadAuditExcel(
    rows: readonly AuditLogRow[],
    timeZone: string,
    scopeLabel?: string
): Promise<void> {
    const columns: ExcelColumnSpec<AuditLogRow>[] = [
        {
            header: `Timestamp (${timeZone || "UTC"})`,
            minWidth: 22,
            maxWidth: 26,
            value: (r) => formatTimestamp(r.createdAtUtc, timeZone),
        },
        { header: "Actor", minWidth: 20, maxWidth: 30, value: (r) => r.actorName },
        { header: "Action", minWidth: 14, maxWidth: 18, value: (r) => r.actionType },
        { header: "Item Code", minWidth: 14, maxWidth: 22, value: (r) => r.productCode },
        { header: "Item Name", minWidth: 26, maxWidth: 42, value: (r) => r.productName },
        { header: "Supplier", minWidth: 24, maxWidth: 40, value: (r) => r.supplierName },
        { header: "Old Currency", minWidth: 13, maxWidth: 16, value: (r) => r.oldCurrencyCode },
        { header: "New Currency", minWidth: 13, maxWidth: 16, value: (r) => r.newCurrencyCode },
        {
            header: "Old Amount",
            format: "money4",
            minWidth: 16,
            maxWidth: 22,
            value: (r) => r.oldInputAmount,
        },
        {
            header: "New Amount",
            format: "money4",
            minWidth: 16,
            maxWidth: 22,
            value: (r) => r.newInputAmount,
        },
        {
            header: "Old FX Rate",
            format: "rate6",
            minWidth: 16,
            maxWidth: 20,
            value: (r) => r.oldFxRate,
        },
        {
            header: "New FX Rate",
            format: "rate6",
            minWidth: 16,
            maxWidth: 20,
            value: (r) => r.newFxRate,
        },
        {
            header: "Old PHP Eq.",
            format: "money4",
            minWidth: 16,
            maxWidth: 22,
            value: (r) => r.oldPhpEquivalent,
        },
        {
            header: "New PHP Eq.",
            format: "money4",
            minWidth: 16,
            maxWidth: 22,
            value: (r) => r.newPhpEquivalent,
        },
        {
            header: "Old Effective Date",
            minWidth: 18,
            maxWidth: 20,
            value: (r) => r.oldEffectiveDate,
        },
        {
            header: "New Effective Date",
            minWidth: 18,
            maxWidth: 20,
            value: (r) => r.newEffectiveDate,
        },
        { header: "Old Status", minWidth: 12, maxWidth: 15, value: (r) => r.oldStatus },
        { header: "New Status", minWidth: 12, maxWidth: 15, value: (r) => r.newStatus },
        {
            header: "Old Item Median PHP",
            format: "money4",
            minWidth: 20,
            maxWidth: 24,
            value: (r) => r.oldItemMedianPhp,
        },
        {
            header: "New Item Median PHP",
            format: "money4",
            minWidth: 20,
            maxWidth: 24,
            value: (r) => r.newItemMedianPhp,
        },
        {
            header: "Old Remarks",
            minWidth: 24,
            maxWidth: 46,
            wrapText: true,
            value: (r) => r.oldRemarks,
        },
        {
            header: "New Remarks",
            minWidth: 24,
            maxWidth: 46,
            wrapText: true,
            value: (r) => r.newRemarks,
        },
    ];

    const stamp = new Date().toISOString().slice(0, 10);
    const safeScope = scopeLabel
        ? `-${scopeLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`
        : "";
    await downloadExcel(
        `rm-landed-cost-audit${safeScope}-${stamp}.xlsx`,
        "Audit History",
        columns,
        rows
    );
}
