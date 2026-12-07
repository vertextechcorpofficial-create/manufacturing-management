export type ExcelColumnFormat =
    | "text"
    | "integer"
    | "money2"
    | "money4"
    | "qty"
    | "rate"
    | "percent";

export interface ExcelColumnSpec<T> {
    header: string;
    format?: ExcelColumnFormat;
    minWidth?: number;
    maxWidth?: number;
    value: (row: T) => string | number | null | undefined;
}

const NUMERIC_FORMATS = new Set<ExcelColumnFormat>([
    "integer",
    "money2",
    "money4",
    "qty",
    "rate",
    "percent",
]);

function excelNumFmt(format: ExcelColumnFormat): string | undefined {
    switch (format) {
        case "integer":
            return "#,##0";
        case "money2":
            return "#,##0.00";
        case "money4":
            return "#,##0.0000";
        case "qty":
            return "#,##0.####";
        case "rate":
            return "#,##0.0000";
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
            format === "integer"
                ? 0
                : format === "money2" || format === "percent"
                  ? 2
                  : 4;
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
    return text.length > 0 ? text : "-";
}

/**
 * Generates and downloads a styled `.xlsx` workbook with auto-fitted column widths,
 * frozen filterable header row, and true Excel numeric formats (never `#######`).
 */
export async function downloadExcel<T>(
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

    const maxLengths = columns.map((col) => col.header.length + 3);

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
        const values = columns.map((col, colIdx) => {
            const format = col.format ?? "text";
            const isNumeric = NUMERIC_FORMATS.has(format);
            const normalized = normalizeCellValue(col.value(row), isNumeric);
            const len = estimateRenderedLength(normalized, format);
            if (len > maxLengths[colIdx]) {
                maxLengths[colIdx] = len;
            }
            return normalized;
        });

        const excelRow = worksheet.addRow(values);
        const isStriped = rowIndex % 2 === 1;
        excelRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            const spec = columns[colNumber - 1];
            const format = spec?.format ?? "text";
            const isNumeric = NUMERIC_FORMATS.has(format);
            const numFmt = excelNumFmt(format);

            cell.font = { name: "Calibri", size: 10.5, color: { argb: "FF0F172A" } };
            if (numFmt && typeof cell.value === "number") {
                cell.numFmt = numFmt;
            }
            cell.alignment = {
                vertical: "middle",
                horizontal: isNumeric ? "right" : "left",
                wrapText: !isNumeric && maxLengths[colNumber - 1] >= (spec?.maxWidth ?? 48),
            };
            if (isStriped) {
                cell.fill = {
                    type: "pattern",
                    pattern: "solid",
                    fgColor: { argb: "FFF8FAFC" },
                };
            }
            cell.border = {
                top: { style: "thin", color: { argb: "FFE2E8F0" } },
                bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
                left: { style: "thin", color: { argb: "FFE2E8F0" } },
                right: { style: "thin", color: { argb: "FFE2E8F0" } },
            };
        });
    });

    columns.forEach((spec, idx) => {
        const minW = spec.minWidth ?? 12;
        const maxW = spec.maxWidth ?? 52;
        const computed = Math.ceil(maxLengths[idx] + 4);
        const col = worksheet.getColumn(idx + 1);
        col.width = Math.max(minW, Math.min(maxW, computed));
    });

    if (columns.length > 0) {
        worksheet.autoFilter = {
            from: { row: 1, column: 1 },
            to: { row: Math.max(1, rows.length + 1), column: columns.length },
        };
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName.endsWith(".xlsx") ? fileName : `${fileName}.xlsx`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
