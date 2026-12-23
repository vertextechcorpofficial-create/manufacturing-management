import { formatInZone } from "@/lib/datetime";
import { computeTemplateLifecycle } from "../../shared/template-helpers";
import { QAInspectionTypeOption, QATemplateAggregate } from "../../shared/types";

export interface RegisterExportRow {
    tpl: QATemplateAggregate;
    coverage: number;
}

export interface RegisterExportOptions {
    rows: RegisterExportRow[];
    typeLabelMap: Record<string, QAInspectionTypeOption>;
    standardNameMap: Record<string, string>;
    timeZone: string | null;
    filterSummary: string;
}

export async function buildQATemplateRegisterExcel(options: RegisterExportOptions): Promise<ArrayBuffer> {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = "VOS Manufacturing Management";
    wb.created = new Date();

    const ws = wb.addWorksheet("QA Template Register", {
        views: [{ state: "frozen", ySplit: 3 }],
    });

    const columns = [
        { header: "Document No.", key: "docNo", width: 16 },
        { header: "Template Title", key: "title", width: 38 },
        { header: "Category", key: "category", width: 14 },
        { header: "Inspection Type", key: "inspType", width: 24 },
        { header: "Product Type", key: "productType", width: 20 },
        { header: "Product Scope", key: "product", width: 30 },
        { header: "Rev", key: "revision", width: 9 },
        { header: "Standards", key: "standards", width: 30 },
        { header: "Sections", key: "sections", width: 10 },
        { header: "Checks", key: "checks", width: 10 },
        { header: "Sampling Mode", key: "sampling", width: 20 },
        { header: "Coverage %", key: "coverage", width: 14 },
        { header: "Status", key: "status", width: 24 },
        { header: "Effective Date", key: "effectiveDate", width: 15 },
        { header: "Last Updated", key: "updatedAt", width: 22 },
    ];
    ws.columns = columns.map((c) => ({ key: c.key, width: c.width }));

    const thinBorder = {
        top: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        left: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        bottom: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        right: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
    };

    const headerFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF18181B" } };
    const subHeaderFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFF4F4F5" } };

    // Row 1: Title Banner
    ws.mergeCells("A1:O1");
    const banner = ws.getCell("A1");
    banner.value = `QA Inspection Template Master Register (${options.rows.length} template${options.rows.length === 1 ? "" : "s"})`;
    banner.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
    banner.fill = headerFill;
    banner.alignment = { vertical: "middle", indent: 1 };
    ws.getRow(1).height = 28;

    // Row 2: Filter & Export Metadata
    ws.mergeCells("A2:O2");
    const metaCell = ws.getCell("A2");
    const exportedAt = formatInZone(new Date().toISOString(), options.timeZone);
    metaCell.value = `Filters: ${options.filterSummary}  |  Exported: ${exportedAt}${options.timeZone ? ` (${options.timeZone})` : ""}`;
    metaCell.font = { italic: true, size: 10, color: { argb: "FF52525B" } };
    metaCell.fill = subHeaderFill;
    metaCell.alignment = { vertical: "middle", indent: 1 };
    ws.getRow(2).height = 20;

    // Row 3: Column Headers
    const headerRow = ws.addRow(columns.map((c) => c.header));
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
        cell.fill = subHeaderFill;
        cell.font = { bold: true, size: 10, color: { argb: "FF18181B" } };
        cell.border = thinBorder;
        cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });

    // Data rows
    for (const { tpl, coverage } of options.rows) {
        const typeMeta = options.typeLabelMap[tpl.inspection_type];
        const isReceiving = tpl.inspection_category === "receiving";
        const filteredStds = tpl.standards.filter((s) => s !== "16949");
        const effectiveStds = filteredStds.length > 0 ? filteredStds : ["9001"];
        const stdLabels = effectiveStds.map((code) => options.standardNameMap[code] || code).join(", ");
        const totalChecks = tpl.sections.reduce((acc, s) => acc + s.parameters.length, 0);
        const samplingLabel =
            tpl.sampling.sampling_mode === "fixed"
                ? `Fixed (${tpl.sampling.fixed_sample_size} pcs)`
                : `ISO 2859-1 (Lvl ${tpl.sampling.sampling_level})`;
        const productScope = tpl.product_name
            ? tpl.product_name
            : tpl.product_type_name
              ? `All ${tpl.product_type_name.toLowerCase()} products`
              : "Unscoped";

        const lifecycle = computeTemplateLifecycle(tpl, options.timeZone);
        const statusLabel =
            lifecycle.status === "archived"
                ? "Archived"
                : lifecycle.status === "scheduled"
                  ? `Scheduled · from ${lifecycle.scheduledEffectiveDate || "-"}`
                  : lifecycle.scheduledRevisionCode && lifecycle.scheduledEffectiveDate
                    ? `Active (Rev ${lifecycle.scheduledRevisionCode} from ${lifecycle.scheduledEffectiveDate})`
                    : "Active";

        const row = ws.addRow([
            tpl.document_no || "-",
            tpl.template_name || "Untitled template",
            typeMeta?.category_label || (isReceiving ? "Receiving" : "Production"),
            typeMeta?.type_name || tpl.inspection_type.toUpperCase(),
            tpl.product_type_name || "Unscoped",
            productScope,
            `Rev ${lifecycle.activeRevisionCode || tpl.revision || "1"}`,
            stdLabels,
            tpl.sections.length,
            totalChecks,
            samplingLabel,
            `${coverage}%`,
            statusLabel,
            tpl.effective_date || "-",
            formatInZone(tpl.updated_at || tpl.created_at, options.timeZone),
        ]);
        row.height = 22;

        row.eachCell((cell, colNumber) => {
            cell.border = thinBorder;
            cell.font = { size: 10 };
            cell.alignment = {
                vertical: "middle",
                wrapText: colNumber === 2 || colNumber === 6 || colNumber === 8,
                horizontal:
                    colNumber === 1 ||
                    colNumber === 3 ||
                    colNumber === 7 ||
                    colNumber === 9 ||
                    colNumber === 10 ||
                    colNumber === 12 ||
                    colNumber === 13 ||
                    colNumber === 14
                        ? "center"
                        : "left",
            };
        });

        const covCell = row.getCell(12);
        covCell.font = {
            bold: true,
            size: 10,
            color: { argb: coverage < 100 ? "FFB91C1C" : "FF047857" },
        };
        covCell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: coverage < 100 ? "FFFEF2F2" : "FFECFDF5" },
        };

        const statusCell = row.getCell(13);
        statusCell.font = {
            bold: true,
            size: 10,
            color: {
                argb:
                    lifecycle.status === "scheduled"
                        ? "FF1D4ED8"
                        : lifecycle.status === "active"
                          ? "FF047857"
                          : "FF52525B",
            },
        };
        statusCell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: {
                argb:
                    lifecycle.status === "scheduled"
                        ? "FFEFF6FF"
                        : lifecycle.status === "active"
                          ? "FFECFDF5"
                          : "FFF4F4F5",
            },
        };
    }

    return wb.xlsx.writeBuffer();
}
