import type { QueueJobOrderItem } from "../../shared/types";
import { dash, formatQty, formatZoneDateOnly } from "../../shared/labels";
import {
    downloadExcelWorkbook,
    downloadWordDocument,
    escHtml,
    openConfigurablePrintWindow,
    type ExportColumnDef,
} from "../../shared/utils/export-utils";

const QUEUE_EXCEL_COLUMNS: ExportColumnDef[] = [
    { header: "Order No.", key: "orderNo", width: 20 },
    { header: "Status", key: "status", width: 20 },
    { header: "Product Description", key: "product", width: 38 },
    { header: "Recipe Version", key: "version", width: 18 },
    { header: "Target Qty", key: "target", width: 14, align: "right" },
    { header: "Produced Qty", key: "produced", width: 14, align: "right" },
    { header: "Unit", key: "uom", width: 10, align: "center" },
    { header: "Steps Done", key: "steps", width: 14, align: "center" },
    { header: "Crew Staffed", key: "crew", width: 14, align: "center" },
    { header: "Open Breakdowns", key: "breakdowns", width: 16, align: "center" },
    { header: "Due Date", key: "dueDate", width: 15, align: "center" },
];

function queueRowToRecord(jo: QueueJobOrderItem, timeZone: string | null) {
    const tasks = jo.routing_tasks || [];
    const done = tasks.filter((t) => ["completed", "done", "closed"].includes(String(t.status || "").trim().toLowerCase())).length;
    const produced = jo.producedQty ?? jo.completed_quantity ?? jo.productionOutputQuantity ?? 0;
    return {
        orderNo: dash(jo.job_order_no || jo.jo_id),
        status: dash(jo.status),
        product: dash(jo.product_description),
        version: dash(jo.version_name),
        target: Number(jo.target_quantity || jo.quantity || 0),
        produced: Number(produced || 0),
        uom: dash(jo.uom_shortcut),
        steps: `${done} / ${tasks.length}`,
        crew: `${jo.crew_summary?.staffed ?? 0} / ${jo.crew_summary?.required ?? 0}`,
        breakdowns: jo.open_breakdown_count || 0,
        dueDate: formatZoneDateOnly(jo.due_date, timeZone),
    };
}

function buildQueueHtmlTable(rows: QueueJobOrderItem[], timeZone: string | null): string {
    if (rows.length === 0) {
        return `<table><thead><tr>${QUEUE_EXCEL_COLUMNS.map((c) => `<th>${escHtml(c.header)}</th>`).join("")}</tr></thead><tbody><tr><td colspan="${QUEUE_EXCEL_COLUMNS.length}" class="empty">No production orders match the selected filters.</td></tr></tbody></table>`;
    }
    const body = rows
        .map((jo) => {
            const rec = queueRowToRecord(jo, timeZone);
            return `<tr>
                <td><strong>${escHtml(rec.orderNo)}</strong></td>
                <td>${escHtml(rec.status)}</td>
                <td>${escHtml(rec.product)}</td>
                <td>${escHtml(rec.version)}</td>
                <td class="num">${escHtml(formatQty(rec.target))}</td>
                <td class="num">${escHtml(formatQty(rec.produced))}</td>
                <td class="center">${escHtml(rec.uom)}</td>
                <td class="center">${escHtml(rec.steps)}</td>
                <td class="center">${escHtml(rec.crew)}</td>
                <td class="center">${escHtml(rec.breakdowns)}</td>
                <td class="center">${escHtml(rec.dueDate)}</td>
            </tr>`;
        })
        .join("");

    return `<h2>Production Orders (${rows.length})</h2>
        <table>
            <thead><tr>${QUEUE_EXCEL_COLUMNS.map((c) => `<th class="${c.align === "right" ? "num" : c.align === "center" ? "center" : ""}">${escHtml(c.header)}</th>`).join("")}</tr></thead>
            <tbody>${body}</tbody>
        </table>`;
}

export function printProductionQueue(rows: QueueJobOrderItem[], filterSummary: string, timeZone: string | null) {
    openConfigurablePrintWindow({
        title: "Shop Floor Production Queue",
        subtitle: `Filter: ${filterSummary}`,
        meta: [
            { label: "Total Orders", value: String(rows.length) },
            { label: "Filters Applied", value: filterSummary },
        ],
        sectionsHtml: buildQueueHtmlTable(rows, timeZone),
        timeZone,
    });
}

export function exportProductionQueueWord(rows: QueueJobOrderItem[], filterSummary: string, timeZone: string | null) {
    const dateTag = new Date().toISOString().slice(0, 10);
    downloadWordDocument({
        filename: `Production_Queue_${dateTag}.doc`,
        title: "Shop Floor Production Queue",
        subtitle: `Filter: ${filterSummary}`,
        meta: [
            { label: "Total Orders", value: String(rows.length) },
            { label: "Filters Applied", value: filterSummary },
        ],
        sectionsHtml: buildQueueHtmlTable(rows, timeZone),
        timeZone,
    });
}

export async function exportProductionQueueExcel(
    rows: QueueJobOrderItem[],
    filterSummary: string,
    timeZone: string | null
) {
    const dateTag = new Date().toISOString().slice(0, 10);
    await downloadExcelWorkbook({
        filename: `Production_Queue_${dateTag}.xlsx`,
        timeZone,
        sheets: [
            {
                sheetName: "Production Queue",
                title: `Shop Floor Production Queue (${rows.length} orders)`,
                subtitle: `Filters: ${filterSummary}`,
                columns: QUEUE_EXCEL_COLUMNS,
                rows: rows.map((jo) => queueRowToRecord(jo, timeZone)),
            },
        ],
    });
}
