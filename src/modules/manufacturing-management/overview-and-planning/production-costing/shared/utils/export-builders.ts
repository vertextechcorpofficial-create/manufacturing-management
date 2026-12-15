import { formatInZone } from "@/lib/datetime";
import type {
    CostingJournalEntryRecord,
    JobCloseOutDetailResponse,
    JobCloseOutRegisterRow,
    JobCloseRunRecord,
} from "../types";
import { formatPeso, formatQty } from "./costing-engine";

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
 * Fluid print stylesheet with NO hardcoded @page size or orientation so users
 * can freely configure layout, paper size, and margins inside the print dialog.
 */
export const COSTING_PRINT_CSS = `
.pcr{font:12px/1.45 Arial,Helvetica,sans-serif;color:#111;width:100%;max-width:100%}
.pcr *{box-sizing:border-box}
.pcr table{width:100%;border-collapse:collapse;margin:0 0 10px;table-layout:auto}
.pcr td,.pcr th{border:1px solid #333;padding:5px 7px;vertical-align:top;text-align:left;word-break:break-word}
.pcr th{background:#f1f5f9;font-size:11px;font-weight:700}
.pcr .title{font-size:16px;font-weight:700;display:block}
.pcr .lbl{font-size:10px;color:#555;display:block;margin-bottom:2px}
.pcr .r{text-align:right}.pcr .c{text-align:center}
.pcr .u{color:#b91c1c;font-weight:700}
.pcr .f{color:#047857;font-weight:700}
.pcr .tot td{font-weight:700;background:#f8fafc}
.pcr .sub td{padding-left:20px;color:#444;font-size:11px}
.pcr .ft{font-size:10px;color:#555;display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px;margin-top:6px}
@media print{
  body{margin:0;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .pcr table{page-break-inside:auto}
  .pcr tr{page-break-inside:avoid}
  .pcr thead{display:table-header-group}
}
`;

function triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fmtVar(v: number | null): string {
    if (v === null) return "-";
    if (v === 0) return formatPeso(0);
    return v > 0 ? `U ${formatPeso(v)}` : `F ${formatPeso(Math.abs(v))}`;
}

export function buildJobCostSheetHtml(detail: JobCloseOutDetailResponse): string {
    const { job, costCard, postedAllocations, journalPreview, timeZone } = detail;
    const cell = (l: string, v: string) =>
        `<td><span class="lbl">${esc(l)}</span>${esc(v) || "-"}</td>`;

    const elementRows = costCard.elements
        .map((el) => {
            const cls = el.variance === null ? "" : el.variance > 0 ? "u" : el.variance < 0 ? "f" : "";
            let html = `<tr>
                <td><strong>${esc(el.label)}</strong><div style="font-size:10px;color:#555">${esc(el.subtitle)}</div></td>
                <td class="r">${esc(formatPeso(el.standardCost))}</td>
                <td class="r">${esc(formatPeso(el.actualCost))}</td>
                <td class="r"><span class="${cls}">${esc(fmtVar(el.variance))}</span></td>
            </tr>`;
            if (el.subBreakdown) {
                const sub = el.subBreakdown;
                const rows: Array<[string, number | null]> = [
                    ["of which price (actual lot cost vs standard BOM)", sub.priceVariance],
                    ["of which usage (actual consumed vs theoretical BOM)", sub.usageVariance],
                    [`of which yield (actual vs ${costCard.spoilage.expectedYieldPct}% standard yield)`, sub.yieldVariance],
                ];
                for (const [label, val] of rows) {
                    const scls = val === null ? "" : val > 0 ? "u" : val < 0 ? "f" : "";
                    html += `<tr class="sub"><td>${esc(label)}</td><td></td><td></td><td class="r"><span class="${scls}">${esc(fmtVar(val))}</span></td></tr>`;
                }
            }
            return html;
        })
        .join("");

    const allocRows =
        postedAllocations.length > 0
            ? postedAllocations
                .map(
                    (a) => `<tr>
                    <td>${esc(a.lotNo)}</td>
                    <td>${esc(a.batchNo)}</td>
                    <td>${esc(a.manufacturingDate)}</td>
                    <td>${esc(a.expiryDate || "-")}</td>
                    <td class="r">${esc(formatQty(a.quantity))}</td>
                    <td class="r">${esc(formatPeso(a.unitCost, 4))}</td>
                    <td class="r">${esc(formatPeso(a.totalCost))}</td>
                  </tr>`
                )
                .join("")
            : `<tr><td colspan="7" class="c">No finished goods lot allocations posted yet.</td></tr>`;

    const jRows = journalPreview
        .map(
            (l) => `<tr>
            <td class="c">${l.lineNo}</td>
            <td>${esc(l.glCode || "-")}</td>
            <td>${esc(l.accountLabel)}</td>
            <td class="r">${l.debit > 0 ? esc(formatPeso(l.debit)) : "-"}</td>
            <td class="r">${l.credit > 0 ? esc(formatPeso(l.credit)) : "-"}</td>
        </tr>`
        )
        .join("");

    return `<div class="pcr">
        <table>
            <tr>
                <td rowspan="2" style="width:50%"><span class="lbl">Production Costing · Production Finalization Sheet (PAS 2 / IAS 2)</span><span class="title">${esc(job.jobOrderNo)} — ${esc(job.productDescription)}</span></td>
                ${cell("Status", job.status)}
                ${cell("Close-Out No.", detail.activeCloseRun?.closeNo || "Not Yet Closed")}
            </tr>
            <tr>
                ${cell("Branch", job.branchName)}
                ${cell("Generated At", formatInZone(new Date().toISOString(), timeZone))}
            </tr>
        </table>

        <table>
            <tr>
                ${cell("Produced (Good + Bad)", `${formatQty(costCard.producedQty)} ${job.uomShortcut}`)}
                ${cell("Verified Good (FG)", `${formatQty(costCard.verifiedGoodQty)} ${job.uomShortcut}`)}
                ${cell("Standard Cost / Unit", formatPeso(costCard.standardCostPerUnit))}
                ${cell("Actual Cost / Good Unit", formatPeso(costCard.actualCostPerGoodUnit))}
                ${cell("Open WIP Balance", formatPeso(costCard.openWipBalance))}
                ${cell("Idle Capacity Expensed", formatPeso(costCard.idleCapacityExpensed))}
            </tr>
        </table>

        <table>
            <thead>
                <tr><th>Cost Element</th><th class="r">Standard for Good Output</th><th class="r">Actual</th><th class="r">Variance</th></tr>
            </thead>
            <tbody>
                ${elementRows}
                <tr class="tot">
                    <td>Total Production Cost</td>
                    <td class="r">${esc(formatPeso(costCard.totalStandardCost))}</td>
                    <td class="r">${esc(formatPeso(costCard.totalActualCost))}</td>
                    <td class="r">${esc(fmtVar(costCard.totalVariance))}</td>
                </tr>
            </tbody>
        </table>

        <table>
            <thead><tr><th colspan="2">Spoilage (IAS 2 ¶16)</th><th colspan="2">Downtime (IAS 2 ¶13)</th></tr></thead>
            <tbody>
                <tr><td>Normal loss allowance (${costCard.spoilage.normalLossAllowancePct}%)</td><td class="r">${esc(formatQty(costCard.spoilage.normalLossAllowanceQty))}</td><td>Breakdown time posted</td><td class="r">${costCard.downtime.postedBreakdownMinutes} min</td></tr>
                <tr><td>QA bad + shift scrap</td><td class="r">${esc(formatQty(costCard.spoilage.qaBadQty))} + ${esc(formatQty(costCard.spoilage.shiftScrapQty))}</td><td>Work center hourly rate</td><td class="r">${esc(formatPeso(costCard.downtime.stationHourlyRate))}</td></tr>
                <tr><td><strong>Abnormal spoilage expensed</strong></td><td class="r u">${esc(formatQty(costCard.spoilage.abnormalSpoilageQty))} (${esc(formatPeso(costCard.spoilage.abnormalSpoilageCost))})</td><td><strong>Idle capacity expensed</strong></td><td class="r u">${esc(formatPeso(costCard.downtime.idleCapacityCost))}</td></tr>
            </tbody>
        </table>

        <table>
            <thead>
                <tr><th colspan="7">Finished Goods Lot &amp; Batch Allocations (Good Units Only)</th></tr>
                <tr><th>Lot</th><th>Batch No.</th><th>Mfg Date</th><th>Expiry Date</th><th class="r">Quantity</th><th class="r">Unit Cost</th><th class="r">Total Cost</th></tr>
            </thead>
            <tbody>${allocRows}</tbody>
        </table>

        <table>
            <thead>
                <tr><th colspan="5">Costing Journal Entry</th></tr>
                <tr><th class="c">#</th><th>GL Code</th><th>Account</th><th class="r">Debit</th><th class="r">Credit</th></tr>
            </thead>
            <tbody>${jRows}</tbody>
        </table>

        <div class="ft">
            <span>PAS 2 / IAS 2 Inventories ¶10–16 Cost of Conversion</span>
            <span>Uncontrolled when printed. Verify against live system record.</span>
        </div>
    </div>`;
}

export function openJobCostPrintWindow(detail: JobCloseOutDetailResponse): boolean {
    const w = window.open("", "_blank", "width=1024,height=780");
    if (!w) return false;
    const html = buildJobCostSheetHtml(detail);
    w.document.open();
    w.document.write(
        `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(detail.job.jobOrderNo)} — Production Finalization</title><style>body{margin:16px;background:#fff}${COSTING_PRINT_CSS}</style></head><body>${html}</body></html>`
    );
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 250);
    return true;
}

export function exportJobCostWord(detail: JobCloseOutDetailResponse): string {
    const safeJo = detail.job.jobOrderNo.replace(/[^a-zA-Z0-9_-]+/g, "_");
    const filename = `Job_Close_Out_${safeJo}.doc`;
    const bodyHtml = buildJobCostSheetHtml(detail);
    const doc = [
        "<!DOCTYPE html>",
        '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">',
        `<head><meta charset="utf-8"><title>${esc(detail.job.jobOrderNo)}</title><style>body{margin:12mm;background:#fff}${COSTING_PRINT_CSS}</style></head>`,
        `<body>${bodyHtml}</body></html>`,
    ].join("");
    triggerDownload(new Blob(["\uFEFF", doc], { type: "application/msword;charset=utf-8" }), filename);
    return filename;
}

export async function exportJobCostExcel(detail: JobCloseOutDetailResponse): Promise<string> {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = "VOS Production Costing";
    wb.created = new Date();

    const border = {
        top: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        left: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        bottom: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        right: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
    };
    const darkFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF18181B" } };
    const subFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFF4F4F5" } };

    // Sheet 1: Job Cost Card
    const wsCard = wb.addWorksheet("Job Cost Card", { views: [{ state: "frozen", ySplit: 2 }] });
    wsCard.columns = [
        { key: "el", width: 42 },
        { key: "std", width: 22 },
        { key: "act", width: 22 },
        { key: "var", width: 22 },
    ];
    wsCard.mergeCells("A1:D1");
    wsCard.getCell("A1").value = `Production Finalization Cost Card — ${detail.job.jobOrderNo} (${detail.job.productDescription})`;
    wsCard.getCell("A1").font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    wsCard.getCell("A1").fill = darkFill;
    wsCard.getRow(1).height = 26;

    const hdr1 = wsCard.addRow(["Cost Element", "Standard for Good Output", "Actual", "Variance"]);
    hdr1.height = 22;
    hdr1.eachCell((c) => {
        c.fill = subFill;
        c.font = { bold: true, size: 10 };
        c.border = border;
    });

    for (const el of detail.costCard.elements) {
        const r = wsCard.addRow([
            el.label,
            el.standardCost ?? "-",
            el.actualCost ?? "-",
            fmtVar(el.variance),
        ]);
        r.height = 20;
        r.eachCell((c) => {
            c.border = border;
            c.font = { size: 10, bold: true };
        });
        if (el.subBreakdown) {
            const subs: Array<[string, number | null]> = [
                ["  of which price variance", el.subBreakdown.priceVariance],
                ["  of which usage variance", el.subBreakdown.usageVariance],
                ["  of which yield variance", el.subBreakdown.yieldVariance],
            ];
            for (const [label, v] of subs) {
                const sr = wsCard.addRow([label, "", "", fmtVar(v)]);
                sr.height = 18;
                sr.eachCell((c) => {
                    c.border = border;
                    c.font = { size: 9, italic: true };
                });
            }
        }
    }
    const totR = wsCard.addRow([
        "Total Production Cost",
        detail.costCard.totalStandardCost ?? "-",
        detail.costCard.totalActualCost ?? "-",
        fmtVar(detail.costCard.totalVariance),
    ]);
    totR.height = 22;
    totR.eachCell((c) => {
        c.fill = subFill;
        c.font = { bold: true, size: 10 };
        c.border = border;
    });

    // Sheet 2: FG Allocations
    const wsAlloc = wb.addWorksheet("FG Lot Allocations", { views: [{ state: "frozen", ySplit: 2 }] });
    wsAlloc.columns = [
        { key: "lot", width: 22 },
        { key: "batch", width: 26 },
        { key: "mfg", width: 15 },
        { key: "exp", width: 15 },
        { key: "qty", width: 14 },
        { key: "unit", width: 16 },
        { key: "tot", width: 18 },
    ];
    wsAlloc.mergeCells("A1:G1");
    wsAlloc.getCell("A1").value = `Finished Goods Lot Allocations — ${detail.job.jobOrderNo}`;
    wsAlloc.getCell("A1").font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    wsAlloc.getCell("A1").fill = darkFill;
    wsAlloc.getRow(1).height = 26;

    const hdr2 = wsAlloc.addRow(["Lot", "Batch No.", "Mfg Date", "Expiry Date", "Quantity", "Unit Cost", "Total Cost"]);
    hdr2.height = 22;
    hdr2.eachCell((c) => {
        c.fill = subFill;
        c.font = { bold: true, size: 10 };
        c.border = border;
    });
    for (const a of detail.postedAllocations) {
        const r = wsAlloc.addRow([a.lotNo, a.batchNo, a.manufacturingDate, a.expiryDate || "-", a.quantity, a.unitCost, a.totalCost]);
        r.height = 20;
        r.eachCell((c) => {
            c.border = border;
            c.font = { size: 10 };
        });
    }

    // Sheet 3: Journal Entry
    const wsJ = wb.addWorksheet("Costing Journal", { views: [{ state: "frozen", ySplit: 2 }] });
    wsJ.columns = [
        { key: "no", width: 6 },
        { key: "code", width: 24 },
        { key: "gl", width: 16 },
        { key: "acct", width: 38 },
        { key: "dr", width: 18 },
        { key: "cr", width: 18 },
        { key: "rem", width: 42 },
    ];
    wsJ.mergeCells("A1:G1");
    wsJ.getCell("A1").value = `Costing Journal — ${detail.job.jobOrderNo}`;
    wsJ.getCell("A1").font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    wsJ.getCell("A1").fill = darkFill;
    wsJ.getRow(1).height = 26;

    const hdr3 = wsJ.addRow(["#", "Line Code", "GL Code", "Account", "Debit", "Credit", "Remarks"]);
    hdr3.height = 22;
    hdr3.eachCell((c) => {
        c.fill = subFill;
        c.font = { bold: true, size: 10 };
        c.border = border;
    });
    for (const l of detail.journalPreview) {
        const r = wsJ.addRow([l.lineNo, l.lineCode, l.glCode || "-", l.accountLabel, l.debit, l.credit, l.remarks]);
        r.height = 20;
        r.eachCell((c) => {
            c.border = border;
            c.font = { size: 10 };
        });
    }

    const buffer = await wb.xlsx.writeBuffer();
    const safeJo = detail.job.jobOrderNo.replace(/[^a-zA-Z0-9_-]+/g, "_");
    const filename = `Job_Close_Out_${safeJo}.xlsx`;
    triggerDownload(
        new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
        filename
    );
    return filename;
}

export async function exportRegisterExcel(rows: JobCloseOutRegisterRow[]): Promise<string> {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Production Finalization Register", { views: [{ state: "frozen", ySplit: 2 }] });
    ws.columns = [
        { key: "jo", width: 22 },
        { key: "status", width: 24 },
        { key: "prod", width: 38 },
        { key: "branch", width: 22 },
        { key: "target", width: 14 },
        { key: "good", width: 14 },
        { key: "bad", width: 14 },
        { key: "wip", width: 18 },
        { key: "ready", width: 18 },
        { key: "closeNo", width: 20 },
    ];
    ws.mergeCells("A1:J1");
    ws.getCell("A1").value = `Production Costing — Production Finalization Register (${rows.length} Job Orders)`;
    ws.getCell("A1").font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    ws.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF18181B" } };
    ws.getRow(1).height = 26;

    const hdr = ws.addRow(["Job Order", "Status", "Product", "Branch", "Target Qty", "Verified Good", "Verified Bad", "Open WIP Value", "Readiness", "Close-Out No."]);
    hdr.height = 22;
    hdr.eachCell((c) => {
        c.font = { bold: true, size: 10 };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F4F5" } };
    });
    for (const r of rows) {
        ws.addRow([
            r.jobOrderNo,
            r.status,
            r.productDescription,
            r.branchName,
            r.targetQty,
            r.verifiedGoodQty,
            r.verifiedBadQty,
            r.openWipValue,
            r.readinessLabel,
            r.latestCloseNo || "-",
        ]);
    }
    const buf = await wb.xlsx.writeBuffer();
    const filename = `Job_Close_Out_Register_${new Date().toISOString().slice(0, 10)}.xlsx`;
    triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
    return filename;
}

export async function exportJournalEntriesExcel(entries: CostingJournalEntryRecord[]): Promise<string> {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Costing Journal", { views: [{ state: "frozen", ySplit: 2 }] });
    ws.columns = [
        { key: "entryNo", width: 22 },
        { key: "date", width: 14 },
        { key: "jo", width: 22 },
        { key: "type", width: 12 },
        { key: "status", width: 12 },
        { key: "gl", width: 14 },
        { key: "acct", width: 36 },
        { key: "dr", width: 16 },
        { key: "cr", width: 16 },
        { key: "rem", width: 38 },
    ];
    ws.mergeCells("A1:J1");
    ws.getCell("A1").value = `Production Costing Journal (${entries.length} Entries)`;
    ws.getCell("A1").font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    ws.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF18181B" } };
    ws.getRow(1).height = 26;

    const hdr = ws.addRow(["Entry No.", "Posting Date", "Job Order", "Type", "Status", "GL Code", "Account", "Debit", "Credit", "Remarks"]);
    hdr.height = 22;
    hdr.eachCell((c) => {
        c.font = { bold: true, size: 10 };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F4F5" } };
    });
    for (const e of entries) {
        for (const l of e.lines) {
            ws.addRow([e.entryNo, e.postingDate, e.jobOrderNo, e.entryType, e.status, l.glCode || "-", l.accountLabel, l.debit, l.credit, l.remarks]);
        }
    }
    const buf = await wb.xlsx.writeBuffer();
    const filename = `Costing_Journal_${new Date().toISOString().slice(0, 10)}.xlsx`;
    triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
    return filename;
}

export async function exportHistorySummaryExcel(runs: JobCloseRunRecord[]): Promise<string> {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Close-Out Summary", { views: [{ state: "frozen", ySplit: 2 }] });
    ws.columns = [
        { key: "closeNo", width: 20 },
        { key: "jo", width: 22 },
        { key: "prod", width: 36 },
        { key: "branch", width: 20 },
        { key: "status", width: 12 },
        { key: "good", width: 14 },
        { key: "bad", width: 14 },
        { key: "stdUnit", width: 16 },
        { key: "actUnit", width: 16 },
        { key: "fgCost", width: 18 },
        { key: "spoil", width: 16 },
        { key: "idle", width: 16 },
        { key: "date", width: 14 },
    ];
    ws.mergeCells("A1:M1");
    ws.getCell("A1").value = `Production Costing — Close-Out History (${runs.length} Runs)`;
    ws.getCell("A1").font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    ws.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF18181B" } };
    ws.getRow(1).height = 26;

    const hdr = ws.addRow(["Close No.", "Job Order", "Product", "Branch", "Status", "Good Qty", "Bad Qty", "Std Cost / Unit", "Actual / Good", "Capitalized FG", "Abnormal Spoilage", "Idle Capacity", "Posting Date"]);
    hdr.height = 22;
    hdr.eachCell((c) => {
        c.font = { bold: true, size: 10 };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F4F5" } };
    });
    for (const r of runs) {
        ws.addRow([
            r.closeNo,
            r.jobOrderNo,
            r.productDescription,
            r.branchName,
            r.status,
            r.verifiedGoodQty,
            r.verifiedBadQty,
            r.standardCostPerUnit,
            r.actualCostPerGoodUnit,
            r.capitalizedFgCost,
            r.abnormalSpoilageCost,
            r.idleCapacityCost,
            r.postingDate,
        ]);
    }
    const buf = await wb.xlsx.writeBuffer();
    const filename = `Close_Out_History_${new Date().toISOString().slice(0, 10)}.xlsx`;
    triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
    return filename;
}

export function openJournalEntryPrintWindow(entry: CostingJournalEntryRecord, timeZone: string | null): boolean {
    const w = window.open("", "_blank", "width=960,height=720");
    if (!w) return false;
    const rows = entry.lines
        .map(
            (l) => `<tr>
            <td class="c">${l.lineNo}</td>
            <td>${esc(l.glCode || "-")}</td>
            <td>${esc(l.accountLabel)}</td>
            <td class="r">${l.debit > 0 ? esc(formatPeso(l.debit)) : "-"}</td>
            <td class="r">${l.credit > 0 ? esc(formatPeso(l.credit)) : "-"}</td>
            <td>${esc(l.remarks)}</td>
        </tr>`
        )
        .join("");
    const html = `<div class="pcr">
        <table>
            <tr>
                <td style="width:55%"><span class="lbl">Production Costing Journal Entry</span><span class="title">${esc(entry.entryNo)} (${esc(entry.entryType)})</span></td>
                <td><span class="lbl">Status</span><strong>${esc(entry.status)}</strong></td>
                <td><span class="lbl">Posting Date</span>${esc(entry.postingDate)}</td>
            </tr>
            <tr>
                <td><span class="lbl">Job Order &amp; Product</span>${esc(entry.jobOrderNo)} — ${esc(entry.productDescription)}</td>
                <td><span class="lbl">Close-Out No.</span>${esc(entry.closeNo)}</td>
                <td><span class="lbl">Posted By / At</span>${esc(entry.postedByName)} · ${esc(formatInZone(entry.postedAt, timeZone))}</td>
            </tr>
        </table>
        <table>
            <thead><tr><th class="c">#</th><th>GL Code</th><th>Account</th><th class="r">Debit</th><th class="r">Credit</th><th>Remarks</th></tr></thead>
            <tbody>
                ${rows}
                <tr class="tot"><td colspan="3">Totals</td><td class="r">${esc(formatPeso(entry.totalDebit))}</td><td class="r">${esc(formatPeso(entry.totalCredit))}</td><td></td></tr>
            </tbody>
        </table>
    </div>`;
    w.document.open();
    w.document.write(
        `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(entry.entryNo)}</title><style>body{margin:16px;background:#fff}${COSTING_PRINT_CSS}</style></head><body>${html}</body></html>`
    );
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 250);
    return true;
}
