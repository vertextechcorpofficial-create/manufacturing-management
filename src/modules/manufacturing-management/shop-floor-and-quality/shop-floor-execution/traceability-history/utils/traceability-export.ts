import type {
    JobOrderDetail,
    StatusHistoryItem,
    StockMovementRecord,
    TraceabilityBatchRecord,
} from "../../shared/types";
import { dash, formatActionLabel, formatQty, formatZoneDateTime } from "../../shared/labels";
import {
    downloadExcelWorkbook,
    downloadWordDocument,
    escHtml,
    openConfigurablePrintWindow,
    type ExportColumnDef,
} from "../../shared/utils/export-utils";

const BATCH_COLS: ExportColumnDef[] = [
    { header: "Finished Output Batch", key: "finishedBatch", width: 22 },
    { header: "Material Description", key: "material", width: 34 },
    { header: "Source Material Batch", key: "sourceBatch", width: 22 },
    { header: "Quantity Used", key: "qty", width: 15, align: "right" },
    { header: "Unit", key: "uom", width: 10, align: "center" },
    { header: "Recorded By", key: "recordedBy", width: 22 },
    { header: "Recorded At", key: "createdAt", width: 22 },
];

const MOVEMENT_COLS: ExportColumnDef[] = [
    { header: "Material Description", key: "material", width: 34 },
    { header: "Batch No.", key: "batch", width: 20 },
    { header: "Movement Type", key: "type", width: 20 },
    { header: "Quantity", key: "qty", width: 14, align: "right" },
    { header: "Unit", key: "uom", width: 10, align: "center" },
    { header: "Recorded By", key: "recordedBy", width: 22 },
    { header: "Date & Time", key: "createdAt", width: 22 },
    { header: "Notes", key: "remarks", width: 30 },
];

const HISTORY_COLS: ExportColumnDef[] = [
    { header: "Date & Time", key: "changedAt", width: 22 },
    { header: "Previous Status", key: "prevStatus", width: 18 },
    { header: "New Status", key: "status", width: 20 },
    { header: "Event", key: "action", width: 24 },
    { header: "Workstation", key: "workstation", width: 22 },
    { header: "Updated By", key: "changedBy", width: 22 },
    { header: "Notes", key: "remarks", width: 34 },
];

function buildAuditBundle(
    detail: JobOrderDetail,
    genealogy: TraceabilityBatchRecord[],
    movements: StockMovementRecord[],
    history: StatusHistoryItem[],
    timeZone: string | null
) {
    const batchRows = genealogy.map((g) => ({
        finishedBatch: dash(g.finished_batch_no),
        material: dash(g.raw_product_description),
        sourceBatch: dash(g.raw_batch_no),
        qty: Number(g.quantity_consumed || 0),
        uom: dash(g.unit_shortcut),
        recordedBy: dash(g.created_by_name),
        createdAt: formatZoneDateTime(g.created_at, timeZone),
    }));

    const movementRows = movements.map((m) => ({
        material: dash(m.product_description),
        batch: dash(m.batch_no),
        type: dash(m.movement_type || m.transaction_type),
        qty: Number(m.quantity || 0),
        uom: dash(m.unit_shortcut),
        recordedBy: dash(m.created_by_name),
        createdAt: formatZoneDateTime(m.created_at, timeZone),
        remarks: dash(m.remarks),
    }));

    const historyRows = history.map((h) => ({
        changedAt: formatZoneDateTime(h.changed_at, timeZone),
        prevStatus: dash(h.previous_status),
        status: dash(h.status),
        action: formatActionLabel(h.workflow_action),
        workstation: dash(h.work_center_names?.join(" · ") || h.work_center_name),
        changedBy: dash(h.changed_by_name),
        remarks: dash(h.remarks),
    }));

    const meta = [
        { label: "Order No.", value: dash(detail.job_order_no || detail.jo_id) },
        { label: "Product", value: dash(detail.product_description) },
        { label: "Status", value: dash(detail.status) },
        { label: "Target Qty", value: `${formatQty(detail.target_quantity ?? detail.quantity)} ${detail.uom_shortcut || ""}`.trim() },
    ];

    const sectionsHtml = `
        <h2>Material Batches Used (${batchRows.length})</h2>
        <table>
            <thead><tr>${BATCH_COLS.map((c) => `<th>${escHtml(c.header)}</th>`).join("")}</tr></thead>
            <tbody>
                ${
                    batchRows.length === 0
                        ? `<tr><td colspan="${BATCH_COLS.length}" class="empty">No batch usage records recorded yet.</td></tr>`
                        : batchRows
                              .map(
                                  (r) =>
                                      `<tr><td><strong>${escHtml(r.finishedBatch)}</strong></td><td>${escHtml(r.material)}</td><td>${escHtml(r.sourceBatch)}</td><td class="num">${escHtml(formatQty(r.qty))}</td><td class="center">${escHtml(r.uom)}</td><td>${escHtml(r.recordedBy)}</td><td>${escHtml(r.createdAt)}</td></tr>`
                              )
                              .join("")
                }
            </tbody>
        </table>

        <h2>Activity &amp; Status History (${historyRows.length})</h2>
        <table>
            <thead><tr>${HISTORY_COLS.map((c) => `<th>${escHtml(c.header)}</th>`).join("")}</tr></thead>
            <tbody>
                ${
                    historyRows.length === 0
                        ? `<tr><td colspan="${HISTORY_COLS.length}" class="empty">No activity history recorded yet.</td></tr>`
                        : historyRows
                              .map(
                                  (r) =>
                                      `<tr><td>${escHtml(r.changedAt)}</td><td>${escHtml(r.prevStatus)}</td><td><strong>${escHtml(r.status)}</strong></td><td>${escHtml(r.action)}</td><td>${escHtml(r.workstation)}</td><td>${escHtml(r.changedBy)}</td><td>${escHtml(r.remarks)}</td></tr>`
                              )
                              .join("")
                }
            </tbody>
        </table>
    `;

    return { batchRows, movementRows, historyRows, meta, sectionsHtml };
}

export function printTraceabilityReport(
    detail: JobOrderDetail,
    genealogy: TraceabilityBatchRecord[],
    movements: StockMovementRecord[],
    history: StatusHistoryItem[],
    timeZone: string | null
) {
    const built = buildAuditBundle(detail, genealogy, movements, history, timeZone);
    openConfigurablePrintWindow({
        title: `Material Traceability & Activity Report — ${dash(detail.job_order_no || detail.jo_id)}`,
        subtitle: dash(detail.product_description),
        meta: built.meta,
        sectionsHtml: built.sectionsHtml,
        timeZone,
    });
}

export function exportTraceabilityWord(
    detail: JobOrderDetail,
    genealogy: TraceabilityBatchRecord[],
    movements: StockMovementRecord[],
    history: StatusHistoryItem[],
    timeZone: string | null
) {
    const built = buildAuditBundle(detail, genealogy, movements, history, timeZone);
    const safeJo = (detail.job_order_no || detail.jo_id || "Order").replace(/[^a-zA-Z0-9_-]/g, "_");
    downloadWordDocument({
        filename: `Traceability_History_${safeJo}.doc`,
        title: `Material Traceability & Activity Report — ${dash(detail.job_order_no || detail.jo_id)}`,
        subtitle: dash(detail.product_description),
        meta: built.meta,
        sectionsHtml: built.sectionsHtml,
        timeZone,
    });
}

export async function exportTraceabilityExcel(
    detail: JobOrderDetail,
    genealogy: TraceabilityBatchRecord[],
    movements: StockMovementRecord[],
    history: StatusHistoryItem[],
    timeZone: string | null
) {
    const built = buildAuditBundle(detail, genealogy, movements, history, timeZone);
    const safeJo = (detail.job_order_no || detail.jo_id || "Order").replace(/[^a-zA-Z0-9_-]/g, "_");
    await downloadExcelWorkbook({
        filename: `Traceability_History_${safeJo}.xlsx`,
        timeZone,
        sheets: [
            {
                sheetName: "Material Batches Used",
                title: `Material Batch Traceability — ${dash(detail.job_order_no || detail.jo_id)}`,
                subtitle: dash(detail.product_description),
                columns: BATCH_COLS,
                rows: built.batchRows,
            },
            {
                sheetName: "Stock Movements",
                title: `Stock Movements — ${dash(detail.job_order_no || detail.jo_id)}`,
                subtitle: dash(detail.product_description),
                columns: MOVEMENT_COLS,
                rows: built.movementRows,
            },
            {
                sheetName: "Activity History",
                title: `Activity & Status History — ${dash(detail.job_order_no || detail.jo_id)}`,
                subtitle: dash(detail.product_description),
                columns: HISTORY_COLS,
                rows: built.historyRows,
            },
        ],
    });
}
