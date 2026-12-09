import { formatInZone } from "@/lib/datetime";
import { QARevisionRecord } from "../../shared/types";
import { RevisionDiffResult } from "./revision-diff";

function esc(value: string | number | null | undefined): string {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => {
        if (ch === "&") return "&amp;";
        if (ch === "<") return "&lt;";
        if (ch === ">") return "&gt;";
        if (ch === '"') return "&quot;";
        return "&#39;";
    });
}

export interface RevisionDiffExportInput {
    documentNo: string | null;
    base: QARevisionRecord;
    target: QARevisionRecord;
    diff: RevisionDiffResult;
    timeZone: string | null;
}

export function buildRevisionDiffPrintHtml(input: RevisionDiffExportInput): string {
    const { documentNo, base, target, diff, timeZone } = input;
    const docLabel = documentNo || target.document_no || base.document_no || "QA Template";
    const exportedAt = formatInZone(new Date().toISOString(), timeZone);

    const renderFieldTable = (title: string, rows: Array<{ label: string; before: string; after: string }>) => {
        if (rows.length === 0) return "";
        return `
            <h3>${esc(title)}</h3>
            <table>
                <thead>
                    <tr>
                        <th style="width:28%">Field</th>
                        <th style="width:36%">Before (Rev ${esc(base.revision_code)})</th>
                        <th style="width:36%">After (Rev ${esc(target.revision_code)})</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows
                        .map(
                            (r) => `<tr>
                                <td><strong>${esc(r.label)}</strong></td>
                                <td class="del">${esc(r.before)}</td>
                                <td class="add">${esc(r.after)}</td>
                            </tr>`
                        )
                        .join("")}
                </tbody>
            </table>
        `;
    };

    const standardsHtml =
        diff.standardsAdded.length > 0 || diff.standardsRemoved.length > 0
            ? `
                <h3>Quality Standards</h3>
                <table>
                    <thead><tr><th style="width:20%">Change</th><th>Standard</th></tr></thead>
                    <tbody>
                        ${diff.standardsAdded
                            .map((s) => `<tr><td class="add"><strong>Added</strong></td><td>${esc(s)}</td></tr>`)
                            .join("")}
                        ${diff.standardsRemoved
                            .map((s) => `<tr><td class="del"><strong>Removed</strong></td><td>${esc(s)}</td></tr>`)
                            .join("")}
                    </tbody>
                </table>
            `
            : "";

    const paramsHtml =
        diff.parameterDiffs.length > 0
            ? `
                <h3>Inspection Characteristics (${diff.parameterDiffs.length})</h3>
                <table>
                    <thead>
                        <tr>
                            <th style="width:12%">Change</th>
                            <th style="width:20%">Section</th>
                            <th style="width:22%">Characteristic</th>
                            <th>Details</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${diff.parameterDiffs
                            .map((item) => {
                                const detailText =
                                    item.details.length > 0
                                        ? item.details
                                              .map(
                                                  (d) =>
                                                      `<div><strong>${esc(d.label)}:</strong> <span class="del">${esc(
                                                          d.before
                                                      )}</span> &rarr; <span class="add">${esc(d.after)}</span></div>`
                                              )
                                              .join("")
                                        : esc(item.summary || "-");
                                const cls =
                                    item.status === "added" ? "add" : item.status === "removed" ? "del" : "mod";
                                return `<tr>
                                    <td class="${cls}"><strong>${esc(item.status.toUpperCase())}</strong></td>
                                    <td>${esc(item.sectionTitle)}</td>
                                    <td><strong>${esc(item.testName)}</strong></td>
                                    <td>${detailText}</td>
                                </tr>`;
                            })
                            .join("")}
                    </tbody>
                </table>
            `
            : "";

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${esc(docLabel)} — Revision Comparison (Rev ${esc(base.revision_code)} vs Rev ${esc(target.revision_code)})</title>
<style>
  body { font: 12px/1.45 Arial, Helvetica, sans-serif; color: #111; margin: 20px; background: #fff; }
  h1 { font-size: 16px; margin: 0 0 4px; }
  h3 { font-size: 12px; margin: 14px 0 6px; text-transform: uppercase; letter-spacing: 0.4px; color: #333; }
  .meta { font-size: 11px; color: #555; margin-bottom: 12px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  th, td { border: 1px solid #333; padding: 5px 7px; text-align: left; vertical-align: top; }
  th { background: #ecebe8; font-size: 11px; }
  .add { background: #ecfdf5; color: #065f46; }
  .del { background: #fef2f2; color: #991b1b; }
  .mod { background: #fffbeb; color: #92400e; }
  .ft { margin-top: 16px; font-size: 10px; color: #555; display: flex; justify-content: space-between; }
  @media print { body { margin: 0; } }
</style>
</head>
<body>
  <h1>Revision Comparison Report — ${esc(docLabel)}</h1>
  <div class="meta">
    Comparing <strong>Rev ${esc(base.revision_code)}</strong> (${esc(formatInZone(base.saved_at, timeZone))})
    &rarr; <strong>Rev ${esc(target.revision_code)}</strong> (${esc(formatInZone(target.saved_at, timeZone))})
    &middot; Total changes: <strong>${diff.totalChanges}</strong>
  </div>
  <table>
    <thead>
      <tr><th>Revision</th><th>Saved By</th><th>Saved At</th><th>Coverage</th><th>Change Summary</th></tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Rev ${esc(base.revision_code)} (Before)</strong></td>
        <td>${esc(base.saved_by_name || (base.saved_by ? `User #${base.saved_by}` : "-"))}</td>
        <td>${esc(formatInZone(base.saved_at, timeZone))}</td>
        <td>${base.compliance_score}%</td>
        <td>${esc(base.change_summary?.trim() || "No revision change summary")}</td>
      </tr>
      <tr>
        <td><strong>Rev ${esc(target.revision_code)} (After)</strong></td>
        <td>${esc(target.saved_by_name || (target.saved_by ? `User #${target.saved_by}` : "-"))}</td>
        <td>${esc(formatInZone(target.saved_at, timeZone))}</td>
        <td>${target.compliance_score}%</td>
        <td>${esc(target.change_summary?.trim() || "No revision change summary")}</td>
      </tr>
    </tbody>
  </table>
  ${renderFieldTable("Document Control & Product Scope", diff.headerChanges)}
  ${standardsHtml}
  ${renderFieldTable("Sampling Plan", diff.samplingChanges)}
  ${renderFieldTable("Record Fields", diff.recordFieldChanges)}
  ${paramsHtml}
  <div class="ft">
    <span>VOS Manufacturing Management · Revision Change Control Report</span>
    <span>Generated: ${esc(exportedAt)}${timeZone ? ` (${esc(timeZone)})` : ""}</span>
  </div>
</body>
</html>`;
}

export async function buildRevisionDiffExcelBuffer(input: RevisionDiffExportInput): Promise<ArrayBuffer> {
    const { documentNo, base, target, diff, timeZone } = input;
    const docLabel = documentNo || target.document_no || base.document_no || "QA Template";
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = "VOS Manufacturing Management";
    wb.created = new Date();

    const ws = wb.addWorksheet("Revision Diff", {
        views: [{ state: "frozen", ySplit: 3 }],
    });
    ws.columns = [
        { key: "category", width: 26 },
        { key: "change", width: 14 },
        { key: "field", width: 32 },
        { key: "before", width: 36 },
        { key: "after", width: 36 },
    ];

    const thinBorder = {
        top: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        left: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        bottom: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        right: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
    };
    const headerFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF18181B" } };
    const subHeaderFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFF4F4F5" } };

    ws.mergeCells("A1:E1");
    const banner = ws.getCell("A1");
    banner.value = `${docLabel} — Revision Comparison (Rev ${base.revision_code} -> Rev ${target.revision_code})`;
    banner.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
    banner.fill = headerFill;
    banner.alignment = { vertical: "middle", indent: 1 };
    ws.getRow(1).height = 28;

    ws.mergeCells("A2:E2");
    const meta = ws.getCell("A2");
    meta.value = `Total Changes: ${diff.totalChanges}  |  Before: Rev ${base.revision_code} (${formatInZone(
        base.saved_at,
        timeZone
    )})  |  After: Rev ${target.revision_code} (${formatInZone(target.saved_at, timeZone)})`;
    meta.font = { italic: true, size: 10, color: { argb: "FF52525B" } };
    meta.fill = subHeaderFill;
    meta.alignment = { vertical: "middle", indent: 1 };
    ws.getRow(2).height = 20;

    const hdr = ws.addRow([
        "Area",
        "Change Type",
        "Field / Characteristic",
        `Before (Rev ${base.revision_code})`,
        `After (Rev ${target.revision_code})`,
    ]);
    hdr.height = 24;
    hdr.eachCell((c) => {
        c.fill = subHeaderFill;
        c.font = { bold: true, size: 10 };
        c.border = thinBorder;
        c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });

    const addDiffRow = (
        area: string,
        changeType: "Added" | "Removed" | "Modified",
        field: string,
        before: string,
        after: string
    ) => {
        const row = ws.addRow([area, changeType, field, before, after]);
        row.height = Math.max(22, Math.ceil(Math.max(before.length, after.length, field.length) / 36) * 16);
        row.eachCell((c, col) => {
            c.border = thinBorder;
            c.font = { size: 10, bold: col === 2 || col === 3 };
            c.alignment = { vertical: "middle", wrapText: true, horizontal: col === 2 ? "center" : "left" };
        });
        const badgeCell = row.getCell(2);
        if (changeType === "Added") {
            badgeCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFECFDF5" } };
            badgeCell.font = { bold: true, size: 10, color: { argb: "FF047857" } };
        } else if (changeType === "Removed") {
            badgeCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF2F2" } };
            badgeCell.font = { bold: true, size: 10, color: { argb: "FFB91C1C" } };
        } else {
            badgeCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFBEB" } };
            badgeCell.font = { bold: true, size: 10, color: { argb: "FFB45309" } };
        }
    };

    for (const r of diff.headerChanges) {
        addDiffRow("Document Control & Scope", "Modified", r.label, r.before, r.after);
    }
    for (const s of diff.standardsAdded) {
        addDiffRow("Quality Standards", "Added", s, "-", s);
    }
    for (const s of diff.standardsRemoved) {
        addDiffRow("Quality Standards", "Removed", s, s, "-");
    }
    for (const r of diff.samplingChanges) {
        addDiffRow("Sampling Plan", "Modified", r.label, r.before, r.after);
    }
    for (const r of diff.recordFieldChanges) {
        addDiffRow("Record Fields", "Modified", r.label, r.before, r.after);
    }
    for (const item of diff.parameterDiffs) {
        const label = `${item.testName} (${item.sectionTitle})`;
        if (item.status === "added") {
            addDiffRow("Inspection Characteristics", "Added", label, "-", item.summary || "Added characteristic");
        } else if (item.status === "removed") {
            addDiffRow("Inspection Characteristics", "Removed", label, item.summary || "Removed characteristic", "-");
        } else if (item.details.length > 0) {
            for (const d of item.details) {
                addDiffRow("Inspection Characteristics", "Modified", `${label} — ${d.label}`, d.before, d.after);
            }
        }
    }

    return wb.xlsx.writeBuffer();
}
