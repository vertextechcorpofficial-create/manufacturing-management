import { formatInZone } from "@/lib/datetime";
import { STAGE_LABEL_MAP } from "../constants";
import type {
    InspectionRunRecord,
    JobOrderQueueRow,
} from "../types";
import {
    calculateSamplingPlan,
    DEFECT_CLASSES,
    formatCount,
    formatQuantity,
    isFixedSamplingMode,
} from "./iso2859";

function esc(value: string | number | null | undefined): string {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => {
        if (ch === "&") return "&amp;";
        if (ch === "<") return "&lt;";
        if (ch === ">") return "&gt;";
        if (ch === '"') return "&quot;";
        return "&#39;";
    });
}

/**
 * Fluid print stylesheet with NO hardcoded @page size or orientation,
 * allowing users to freely configure layout, paper size, and margins
 * directly inside their browser Print / Save PDF dialog.
 */
export const PRINT_REPORT_CSS = `
.pir{font:12px/1.45 Arial,Helvetica,sans-serif;color:#111;width:100%;max-width:100%}
.pir *{box-sizing:border-box}
.pir table{width:100%;border-collapse:collapse;margin:0 0 10px;table-layout:auto}
.pir td,.pir th{border:1px solid #333;padding:5px 6px;vertical-align:top;text-align:left;word-break:break-word}
.pir th{background:#ecebe8;font-size:11px;font-weight:700}
.pir .title{font-size:17px;font-weight:700;display:block}
.pir .lbl{font-size:10px;color:#555;display:block;margin-bottom:2px}
.pir .sec{font-weight:700;background:#f4f4f5}
.pir .c{text-align:center}.pir .r{text-align:right}
.pir .tag{font-size:10px;font-weight:700;color:#b91c1c;border:1px solid #b91c1c;padding:0 3px;margin-left:4px;border-radius:2px}
.pir .ok{color:#047857;font-weight:700}
.pir .ng{color:#b91c1c;font-weight:700}
.pir .warn{border:2px solid #b45309;background:#fffbeb;color:#92400e;padding:6px 8px;margin-bottom:10px;font-size:11px}
.pir .void-banner{border:2px solid #b91c1c;background:#fef2f2;color:#b91c1c;font-weight:700;text-align:center;padding:6px 8px;margin-bottom:10px;letter-spacing:.02em}
.pir .ft{font-size:10px;color:#555;display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px;margin-top:6px}
@media print{
  body{margin:0;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .pir table{page-break-inside:auto}
  .pir tr{page-break-inside:avoid;page-break-after:auto}
  .pir thead{display:table-header-group}
}
`;

export function triggerFileDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildInspectionReportHtml(
    run: InspectionRunRecord,
    jobOrder: JobOrderQueueRow,
    timeZone: string | null
): string {
    const cell = (label: string, val: string) =>
        `<td><span class="lbl">${esc(label)}</span>${esc(val) || "-"}</td>`;

    const samplingCfg = {
        sampling_mode: run.sampling_mode,
        sampling_level: run.sampling_level || "II",
        fixed_sample_size: run.fixed_sample_size || 5,
        aql_critical: run.aql_critical || "100",
        aql_major: run.aql_major || "1.0",
        aql_minor: run.aql_minor || "2.5",
    };
    const isFixed = isFixedSamplingMode(run.sampling_mode, run.inspection_type);
    const stageLabel = STAGE_LABEL_MAP[run.inspection_type] || run.inspection_type.toUpperCase();
    const uomSuffix = jobOrder.uom_shortcut !== "-" ? ` ${jobOrder.uom_shortcut}` : "";

    // Group lines by section preserving order
    const sections: Array<{ title: string; lines: typeof run.lines }> = [];
    for (const line of run.lines) {
        const last = sections[sections.length - 1];
        if (!last || last.title !== line.section_title) {
            sections.push({ title: line.section_title, lines: [line] });
        } else {
            last.lines.push(line);
        }
    }

    const showGauge = run.lines.some((l) => l.gauge_id || l.gauge_cal_due);
    const colCount = 9 + (showGauge ? 1 : 0);

    const linesHtml = sections
        .map((sec) => {
            const rows = sec.lines
                .map((l) => {
                    const limits =
                        l.check_kind === "Measured" && (l.min_limit !== null || l.max_limit !== null)
                            ? ` [${l.min_limit !== null ? l.min_limit : ""} to ${l.max_limit !== null ? l.max_limit : ""}${l.uom_shortcut ? ` ${l.uom_shortcut}` : ""}]`
                            : "";
                    const readings =
                        l.check_kind === "Measured" && (l.reading_min !== null || l.reading_max !== null)
                            ? `${l.reading_min !== null ? l.reading_min : "-"} to ${l.reading_max !== null ? l.reading_max : "-"}${l.uom_shortcut ? ` ${l.uom_shortcut}` : ""}`
                            : "-";
                    const sampleText =
                        l.actual_sample_size === l.planned_sample_size
                            ? formatCount(l.actual_sample_size)
                            : `${formatCount(l.actual_sample_size)} (plan ${formatCount(l.planned_sample_size)})`;
                    const gaugeText = l.gauge_id
                        ? `${l.gauge_id}${l.gauge_cal_due ? ` (cal ${l.gauge_cal_due})` : ""}`
                        : "-";
                    return `<tr>
                        <td class="c">${l.sequence_order}</td>
                        <td>${esc(l.characteristic_name)}${l.control_tag ? `<span class="tag">${esc(l.control_tag)}</span>` : ""}${l.special_characteristic ? `<span class="tag">${esc(l.special_characteristic)}</span>` : ""}</td>
                        <td>${esc(l.specification)}${esc(limits)}</td>
                        <td>${esc(l.measurement_method || "-")}</td>
                        ${showGauge ? `<td>${esc(gaugeText)}</td>` : ""}
                        <td class="c">${esc(l.defect_class)}</td>
                        <td class="r">${esc(sampleText)}</td>
                        <td class="r">${l.defective_qty}</td>
                        <td>${esc(readings)}</td>
                        <td class="c"><span class="${l.line_result === "NG" ? "ng" : "ok"}">${l.line_result}</span></td>
                    </tr>`;
                })
                .join("");
            return `<tr><td class="sec" colspan="${colCount}">${esc(sec.title)}</td></tr>${rows}`;
        })
        .join("");

    const classRowsHtml = DEFECT_CLASSES.map((cls) => {
        const clsLines = run.lines.filter((l) => l.defect_class === cls);
        if (clsLines.length === 0) return "";
        const firstLine = clsLines[0];
        const plan = calculateSamplingPlan(samplingCfg, cls, run.inspected_lot_qty, run.inspection_type);
        const totalDef = clsLines.reduce((acc, l) => acc + l.defective_qty, 0);
        const failedCount = clsLines.filter((l) => l.defective_qty > 0).length;
        const ac = firstLine?.ac_limit ?? plan.ac;
        const re = firstLine?.re_limit ?? plan.re;
        const isRej = totalDef >= re;
        return `<tr>
            <td>${cls} (${clsLines.length} check${clsLines.length === 1 ? "" : "s"})</td>
            <td class="c">${esc(firstLine?.code_letter || plan.codeLetter)}</td>
            <td class="r">${plan.isFullLot ? `All (${formatCount(plan.sampleSize)})` : formatCount(plan.sampleSize)} / check</td>
            <td class="r">${ac}</td>
            <td class="r">${re}+</td>
            <td class="r">${totalDef} (${failedCount}/${clsLines.length} failed)</td>
            <td class="c"><span class="${isRej ? "ng" : "ok"}">${isRej ? "Reject" : "Accept"}</span></td>
        </tr>`;
    }).join("");

    const recordedAtFormatted = formatInZone(run.created_at, timeZone);

    return `<div class="pir">
        ${run.voided_at ? `<div class="void-banner">VOIDED RECORD — ${esc(run.void_reason || "Voided")} (Voided by ${esc(run.voided_by_name || "-")} on ${esc(formatInZone(run.voided_at, timeZone))})</div>` : ""}
        ${run.has_sample_deviation ? `<div class="warn"><strong>Reduced Sample Deviation:</strong> ${esc(run.deviation_reason || "-")} · Approver: ${esc(run.approver_name || "-")} (planned Accept/Reject numbers applied).</div>` : ""}
        <table>
            <tr>
                <td rowspan="2" style="width:45%"><span class="lbl">Production Inspection Record · ${esc(stageLabel)}</span><span class="title">${esc(run.template_name_snapshot)}</span></td>
                ${cell("Record No.", run.record_no)}
                ${cell("Template", `${run.template_doc_no} · Rev ${run.template_revision_code}`)}
            </tr>
            <tr>
                ${cell("Inspection Date", run.inspection_date)}
                ${cell("Re-Inspection", run.is_reinspection ? "Yes" : "No")}
            </tr>
        </table>

        <table>
            <tr>
                ${cell("Job Order", jobOrder.job_order_no)}
                ${cell("Product", jobOrder.product_description)}
                ${cell("Product Type", jobOrder.product_type_name)}
                ${cell("Work Center / Line", jobOrder.production_line_name ? `${jobOrder.work_center_name} (${jobOrder.production_line_name})` : jobOrder.work_center_name)}
            </tr>
            <tr>
                ${cell("Branch", jobOrder.branch_name)}
                ${cell("Shift", run.shift_label || "-")}
                ${cell("Inspected Quantity", `${formatQuantity(run.inspected_lot_qty)}${uomSuffix}${run.is_manual_qty ? " (Manual Qty)" : ""}`)}
                ${cell("Verified Good / Bad", run.inspection_type === "fqc" ? `Good: ${formatQuantity(run.good_qty)}${uomSuffix} · Bad: ${formatQuantity(run.bad_qty)}${uomSuffix}` : "Not applicable at this stage")}
            </tr>
        </table>

        <table>
            <thead>
                <tr><th colspan="7">Sampling Plan: ${isFixed ? `Fixed Sample (${formatCount(samplingCfg.fixed_sample_size)} pcs, zero defects allowed)` : `ISO 2859-1 Single Sampling (Normal, Level ${esc(samplingCfg.sampling_level)})`}</th></tr>
                <tr><th>Class</th><th class="c">Code</th><th class="r">Sample / Check</th><th class="r">Max Allowed Defects</th><th class="r">Fails At (Defects)</th><th class="r">Total Defects (All Checks)</th><th class="c">Result</th></tr>
            </thead>
            <tbody>${classRowsHtml}</tbody>
        </table>

        <table>
            <thead>
                <tr>
                    <th class="c" style="width:4%">#</th>
                    <th>Characteristic</th>
                    <th>Specification / Limits</th>
                    <th>Method</th>
                    ${showGauge ? "<th>Gauge / Cal Due</th>" : ""}
                    <th class="c">Class</th>
                    <th class="r">Sample</th>
                    <th class="r">Defective</th>
                    <th>Readings</th>
                    <th class="c">Status</th>
                </tr>
            </thead>
            <tbody>${linesHtml}</tbody>
        </table>

        <table>
            <tr>
                <td><span class="lbl">Sampling Verdict</span><strong class="${run.sampling_result === "Reject" ? "ng" : "ok"}">${esc(run.sampling_result.toUpperCase())}</strong></td>
                ${cell("Disposition", run.disposition)}
                ${cell("NCR Reference", run.ncr_no || "-")}
                ${cell("CAR Reference", run.car_no || "-")}
            </tr>
            <tr>
                <td colspan="4"><span class="lbl">Notes &amp; Observations</span>${esc(run.notes || "-")}</td>
            </tr>
        </table>

        <table>
            <tr>
                ${cell("Inspected By", run.inspector_name)}
                ${cell("Recorded At", recordedAtFormatted)}
                ${cell("Approver", run.approver_name || "-")}
                ${cell("Signature", "")}
            </tr>
        </table>

        <div class="ft">
            <span>System Record: ${esc(run.record_no)}</span>
            <span>Total Defects adds up defective entries across every check in each class.</span>
            <span>Uncontrolled when printed. Verify against system record.</span>
        </div>
    </div>`;
}

export function openConfigurablePrintWindow(
    run: InspectionRunRecord,
    jobOrder: JobOrderQueueRow,
    timeZone: string | null
): boolean {
    const printWin = window.open("", "_blank", "width=1024,height=780");
    if (!printWin) return false;

    const html = buildInspectionReportHtml(run, jobOrder, timeZone);
    const title = esc(`${run.record_no} - ${jobOrder.job_order_no}`);
    printWin.document.open();
    printWin.document.write(
        `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{margin:16px;background:#fff}${PRINT_REPORT_CSS}</style></head><body>${html}</body></html>`
    );
    printWin.document.close();
    printWin.focus();
    setTimeout(() => printWin.print(), 250);
    return true;
}

export function exportInspectionRecordWord(
    run: InspectionRunRecord,
    jobOrder: JobOrderQueueRow,
    timeZone: string | null
): string {
    const safeRec = run.record_no.replace(/[^a-zA-Z0-9_-]+/g, "_");
    const safeJo = jobOrder.job_order_no.replace(/[^a-zA-Z0-9_-]+/g, "_");
    const filename = `${safeRec}_${safeJo}.doc`;
    const bodyHtml = buildInspectionReportHtml(run, jobOrder, timeZone);
    const wordHtml = [
        "<!DOCTYPE html>",
        '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">',
        `<head><meta charset="utf-8"><title>${esc(run.record_no)}</title>`,
        `<style>body{margin:12mm;background:#fff}${PRINT_REPORT_CSS}</style></head>`,
        `<body>${bodyHtml}</body></html>`,
    ].join("");

    const blob = new Blob(["\uFEFF", wordHtml], { type: "application/msword;charset=utf-8" });
    triggerFileDownload(blob, filename);
    return filename;
}

export async function exportInspectionRecordExcel(
    run: InspectionRunRecord,
    jobOrder: JobOrderQueueRow,
    timeZone: string | null
): Promise<string> {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = "VOS Manufacturing Management";
    wb.created = new Date();

    const thinBorder = {
        top: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        left: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        bottom: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        right: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
    };
    const headerFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF18181B" } };
    const subHeaderFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFF4F4F5" } };

    // Sheet 1: Inspection Summary
    const wsSummary = wb.addWorksheet("Inspection Summary", {
        views: [{ state: "frozen", ySplit: 2 }],
    });
    wsSummary.columns = [
        { key: "field", width: 28 },
        { key: "value", width: 58 },
    ];

    wsSummary.mergeCells("A1:B1");
    const banner = wsSummary.getCell("A1");
    banner.value = `Production Inspection Record — ${run.record_no} (${jobOrder.job_order_no})`;
    banner.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
    banner.fill = headerFill;
    banner.alignment = { vertical: "middle", indent: 1 };
    wsSummary.getRow(1).height = 28;

    const sumHdr = wsSummary.addRow(["Field", "Recorded Value"]);
    sumHdr.height = 22;
    sumHdr.eachCell((c) => {
        c.fill = subHeaderFill;
        c.font = { bold: true, size: 10 };
        c.border = thinBorder;
        c.alignment = { vertical: "middle" };
    });

    const stageLabel = STAGE_LABEL_MAP[run.inspection_type] || run.inspection_type.toUpperCase();
    const uomSuffix = jobOrder.uom_shortcut !== "-" ? ` ${jobOrder.uom_shortcut}` : "";

    const metaRows: Array<[string, string]> = [
        ["Record Number", run.record_no],
        ["Status", run.voided_at ? `Voided (${run.void_reason || "-"})` : run.superseded_by_run_id ? "Superseded" : "Active"],
        ["Job Order", jobOrder.job_order_no],
        ["Job Order Status", jobOrder.status],
        ["Product", jobOrder.product_description],
        ["Product Type", jobOrder.product_type_name],
        ["Branch", jobOrder.branch_name],
        ["Work Center / Line", jobOrder.production_line_name ? `${jobOrder.work_center_name} (${jobOrder.production_line_name})` : jobOrder.work_center_name],
        ["Inspection Stage", stageLabel],
        ["Template", `${run.template_doc_no} · Rev ${run.template_revision_code} — ${run.template_name_snapshot}`],
        ["Shift", run.shift_label || "-"],
        ["Inspection Date", run.inspection_date],
        ["Inspected Quantity", `${formatQuantity(run.inspected_lot_qty)}${uomSuffix}${run.is_manual_qty ? ` (Manual: ${run.manual_qty_reason || "-"})` : ""}`],
        ["Verified Good Quantity", run.good_qty !== null ? `${formatQuantity(run.good_qty)}${uomSuffix}` : "-"],
        ["Verified Bad Quantity", run.bad_qty !== null ? `${formatQuantity(run.bad_qty)}${uomSuffix}` : "-"],
        ["Sampling Verdict", run.sampling_result],
        ["Disposition", run.disposition],
        ["NCR Reference", run.ncr_no || "-"],
        ["CAR Reference", run.car_no || "-"],
        ["Reduced Sample Deviation", run.has_sample_deviation ? run.deviation_reason || "Yes" : "None"],
        ["Notes", run.notes || "-"],
        ["Inspected By", run.inspector_name],
        ["Approver", run.approver_name || "-"],
        ["Recorded At", formatInZone(run.created_at, timeZone)],
    ];

    for (const [k, v] of metaRows) {
        const row = wsSummary.addRow([k, v]);
        row.getCell(1).font = { bold: true, size: 10 };
        row.getCell(2).font = { size: 10 };
        row.eachCell((c) => {
            c.border = thinBorder;
            c.alignment = { vertical: "middle", wrapText: true };
        });
        row.height = Math.max(20, Math.ceil(v.length / 54) * 16);
    }

    // Sheet 2: Sampling Verdict
    const wsVerd = wb.addWorksheet("Sampling Verdict", {
        views: [{ state: "frozen", ySplit: 2 }],
    });
    wsVerd.columns = [
        { key: "cls", width: 16 },
        { key: "code", width: 14 },
        { key: "sample", width: 18 },
        { key: "ac", width: 22 },
        { key: "re", width: 20 },
        { key: "def", width: 26 },
        { key: "res", width: 16 },
    ];
    wsVerd.mergeCells("A1:G1");
    const vBanner = wsVerd.getCell("A1");
    vBanner.value = `Sampling Verdict Summary — ${run.sampling_result.toUpperCase()}`;
    vBanner.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    vBanner.fill = headerFill;
    vBanner.alignment = { vertical: "middle", indent: 1 };
    wsVerd.getRow(1).height = 26;

    const vHdr = wsVerd.addRow(["Defect Class", "Code Letter", "Sample / Check", "Max Allowed Defects", "Fails At (Defects)", "Total Defects (All Checks)", "Class Verdict"]);
    vHdr.height = 22;
    vHdr.eachCell((c) => {
        c.fill = subHeaderFill;
        c.font = { bold: true, size: 10 };
        c.border = thinBorder;
        c.alignment = { vertical: "middle", horizontal: "center" };
    });

    const samplingCfg = {
        sampling_mode: run.sampling_mode,
        sampling_level: run.sampling_level || "II",
        fixed_sample_size: run.fixed_sample_size || 5,
        aql_critical: run.aql_critical || "100",
        aql_major: run.aql_major || "1.0",
        aql_minor: run.aql_minor || "2.5",
    };

    for (const cls of DEFECT_CLASSES) {
        const clsLines = run.lines.filter((l) => l.defect_class === cls);
        if (clsLines.length === 0) continue;
        const plan = calculateSamplingPlan(samplingCfg, cls, run.inspected_lot_qty, run.inspection_type);
        const totalDef = clsLines.reduce((acc, l) => acc + l.defective_qty, 0);
        const ac = clsLines[0]?.ac_limit ?? plan.ac;
        const re = clsLines[0]?.re_limit ?? plan.re;
        const rejected = totalDef >= re;

        const row = wsVerd.addRow([
            cls,
            clsLines[0]?.code_letter || plan.codeLetter,
            plan.sampleSize,
            ac,
            `${re}+`,
            totalDef,
            rejected ? "Reject" : "Accept",
        ]);
        row.height = 21;
        row.eachCell((c, colIdx) => {
            c.border = thinBorder;
            c.font = { size: 10, bold: colIdx === 7 };
            c.alignment = {
                vertical: "middle",
                horizontal: colIdx === 1 ? "left" : colIdx === 2 || colIdx === 7 ? "center" : "right",
            };
        });
    }

    // Sheet 3: Checklist Results (every column width explicitly set)
    const wsLines = wb.addWorksheet("Checklist Results", {
        views: [{ state: "frozen", ySplit: 2 }],
    });
    wsLines.columns = [
        { key: "seq", width: 6 },
        { key: "section", width: 22 },
        { key: "char", width: 28 },
        { key: "spec", width: 32 },
        { key: "method", width: 22 },
        { key: "cls", width: 12 },
        { key: "kind", width: 12 },
        { key: "code", width: 11 },
        { key: "planN", width: 13 },
        { key: "actN", width: 13 },
        { key: "acRe", width: 18 },
        { key: "def", width: 12 },
        { key: "minR", width: 14 },
        { key: "maxR", width: 14 },
        { key: "uom", width: 10 },
        { key: "gauge", width: 18 },
        { key: "res", width: 11 },
        { key: "react", width: 38 },
    ];

    wsLines.mergeCells("A1:R1");
    const lBanner = wsLines.getCell("A1");
    lBanner.value = `${run.record_no} — Characteristic Inspection Results (${run.lines.length} checks)`;
    lBanner.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    lBanner.fill = headerFill;
    lBanner.alignment = { vertical: "middle", indent: 1 };
    wsLines.getRow(1).height = 26;

    const lHdr = wsLines.addRow([
        "#",
        "Section",
        "Characteristic",
        "Specification",
        "Method",
        "Class",
        "Type",
        "Code",
        "Planned n",
        "Actual n",
        "Max / Fail Defects",
        "Defective",
        "Lowest Reading",
        "Highest Reading",
        "Unit",
        "Gauge / Cal Due",
        "Result",
        "Reaction Plan",
    ]);
    lHdr.height = 24;
    lHdr.eachCell((c) => {
        c.fill = subHeaderFill;
        c.font = { bold: true, size: 10 };
        c.border = thinBorder;
        c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });

    for (const l of run.lines) {
        const row = wsLines.addRow([
            l.sequence_order,
            l.section_title,
            l.characteristic_name,
            l.specification,
            l.measurement_method || "-",
            l.defect_class,
            l.check_kind,
            l.code_letter || "-",
            l.planned_sample_size,
            l.actual_sample_size,
            `${l.ac_limit} / ${l.re_limit}`,
            l.defective_qty,
            l.reading_min !== null ? l.reading_min : "-",
            l.reading_max !== null ? l.reading_max : "-",
            l.uom_shortcut || "-",
            l.gauge_id ? `${l.gauge_id}${l.gauge_cal_due ? ` (${l.gauge_cal_due})` : ""}` : "-",
            l.line_result,
            l.reaction_plan || "-",
        ]);
        const maxLen = Math.max(l.characteristic_name.length, l.specification.length, (l.reaction_plan || "").length);
        row.height = Math.max(21, Math.ceil(maxLen / 34) * 16);

        row.eachCell((c, colIdx) => {
            c.border = thinBorder;
            c.font = { size: 10, bold: colIdx === 17 };
            c.alignment = {
                vertical: "middle",
                wrapText: true,
                horizontal:
                    colIdx === 1 || colIdx === 6 || colIdx === 7 || colIdx === 8 || colIdx === 11 || colIdx === 15 || colIdx === 17
                        ? "center"
                        : colIdx === 9 || colIdx === 10 || colIdx === 12 || colIdx === 13 || colIdx === 14
                          ? "right"
                          : "left",
            };
            if (l.line_result === "NG") {
                c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF1F2" } };
            }
        });
    }

    const buffer = await wb.xlsx.writeBuffer();
    const safeRec = run.record_no.replace(/[^a-zA-Z0-9_-]+/g, "_");
    const safeJo = jobOrder.job_order_no.replace(/[^a-zA-Z0-9_-]+/g, "_");
    const filename = `${safeRec}_${safeJo}.xlsx`;
    const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    triggerFileDownload(blob, filename);
    return filename;
}

export async function exportJobOrderQueueExcel(options: {
    rows: JobOrderQueueRow[];
    viewLabel: string;
    filterSummary: string;
    timeZone: string | null;
}): Promise<string> {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = "VOS Manufacturing Management";
    wb.created = new Date();

    const ws = wb.addWorksheet("Production Inspection Queue", {
        views: [{ state: "frozen", ySplit: 3 }],
    });

    const columns = [
        { header: "Job Order", key: "joNo", width: 20 },
        { header: "Job Order Status", key: "joStatus", width: 26 },
        { header: "Product", key: "product", width: 38 },
        { header: "Product Type", key: "productType", width: 20 },
        { header: "Work Center / Line", key: "wc", width: 28 },
        { header: "Branch", key: "branch", width: 22 },
        { header: "Target Qty", key: "targetQty", width: 14 },
        { header: "Logged Output", key: "loggedQty", width: 16 },
        { header: "Verified Good", key: "goodQty", width: 15 },
        { header: "Verified Bad", key: "badQty", width: 14 },
        { header: "Unit", key: "uom", width: 10 },
        { header: "Start Date", key: "startDate", width: 14 },
        { header: "Due Date", key: "endDate", width: 14 },
        { header: "Inspection Status", key: "inspState", width: 20 },
        { header: "Checks Completed", key: "checks", width: 16 },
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

    ws.mergeCells("A1:O1");
    const banner = ws.getCell("A1");
    banner.value = `Production Inspection Register — ${options.viewLabel} (${options.rows.length} Job Order${options.rows.length === 1 ? "" : "s"})`;
    banner.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
    banner.fill = headerFill;
    banner.alignment = { vertical: "middle", indent: 1 };
    ws.getRow(1).height = 28;

    ws.mergeCells("A2:O2");
    const metaCell = ws.getCell("A2");
    const exportedAt = formatInZone(new Date().toISOString(), options.timeZone);
    metaCell.value = `Filters: ${options.filterSummary || "None"}  |  Exported: ${exportedAt}${options.timeZone ? ` (${options.timeZone})` : ""}`;
    metaCell.font = { italic: true, size: 10, color: { argb: "FF52525B" } };
    metaCell.fill = subHeaderFill;
    metaCell.alignment = { vertical: "middle", indent: 1 };
    ws.getRow(2).height = 20;

    const hdrRow = ws.addRow(columns.map((c) => c.header));
    hdrRow.height = 24;
    hdrRow.eachCell((c) => {
        c.fill = subHeaderFill;
        c.font = { bold: true, size: 10 };
        c.border = thinBorder;
        c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });

    for (const r of options.rows) {
        const wcLabel = r.production_line_name
            ? `${r.work_center_name} (${r.production_line_name})`
            : r.work_center_name;
        const row = ws.addRow([
            r.job_order_no,
            r.status,
            r.product_description,
            r.product_type_name,
            wcLabel,
            r.branch_name,
            r.target_quantity,
            r.logged_shift_quantity,
            r.verified_good_qty,
            r.verified_bad_qty,
            r.uom_shortcut,
            r.start_date || "-",
            r.end_date || "-",
            r.inspection_state_label,
            r.inspection_count,
        ]);
        row.height = 22;
        row.eachCell((c, colIdx) => {
            c.border = thinBorder;
            c.font = { size: 10 };
            c.alignment = {
                vertical: "middle",
                wrapText: true,
                horizontal:
                    colIdx >= 7 && colIdx <= 10
                        ? "right"
                        : colIdx === 11 || colIdx === 12 || colIdx === 13 || colIdx === 14 || colIdx === 15
                          ? "center"
                          : "left",
            };
        });
    }

    const buffer = await wb.xlsx.writeBuffer();
    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = `Production_Inspection_Register_${dateTag}.xlsx`;
    const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    triggerFileDownload(blob, filename);
    return filename;
}
