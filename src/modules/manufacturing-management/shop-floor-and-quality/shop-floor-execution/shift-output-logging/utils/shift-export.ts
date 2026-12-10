import type {
    JobOrderDetail,
    OperatorUser,
    ProductionStep,
    ShiftReservationRow,
    StatusHistoryItem,
    StepOperatorRecord,
    SubmittedShiftRecord,
} from "../../shared/types";
import {
    dash,
    formatHoursDuration,
    formatQty,
    formatZoneDateOnly,
    formatZoneDateTime,
    getOperatorFullName,
} from "../../shared/labels";
import {
    downloadExcelWorkbook,
    downloadWordDocument,
    escHtml,
    openConfigurablePrintWindow,
    type ExportColumnDef,
} from "../../shared/utils/export-utils";

/* --- 1. Shift Closure Report Export --- */
export interface ShiftClosureExportInput {
    detail: JobOrderDetail;
    sessionKey: string;
    productionDay: string;
    shiftName: string;
    productionDate: string;
    goodQty: number;
    rejectedQty: number;
    rejectionReasonLabel: string;
    rejectionRemarks: string;
    sessionRemarks: string;
    varianceReason: string;
    evidenceFileNames: string[];
    steps: ProductionStep[];
    operators: StepOperatorRecord[];
    users: OperatorUser[];
    reservations: ShiftReservationRow[];
    expectedByKey: Record<string, number>;
    actualQtyMap: Record<string, string>;
    statusHistory: StatusHistoryItem[];
    timeZone: string | null;
}

const CLOSURE_STEP_COLS: ExportColumnDef[] = [
    { header: "Step", key: "step", width: 8, align: "center" },
    { header: "Operation", key: "operation", width: 26 },
    { header: "Status", key: "status", width: 15 },
    { header: "Workstation", key: "workstation", width: 24 },
    { header: "Planned Hours", key: "planned", width: 15, align: "right" },
    { header: "Actual Hours", key: "actual", width: 15, align: "right" },
];

const CLOSURE_OP_COLS: ExportColumnDef[] = [
    { header: "Operator", key: "operator", width: 24 },
    { header: "Step", key: "step", width: 24 },
    { header: "Time In", key: "timeIn", width: 22 },
    { header: "Time Out", key: "timeOut", width: 22 },
    { header: "Duration", key: "duration", width: 14, align: "center" },
];

const CLOSURE_MAT_COLS: ExportColumnDef[] = [
    { header: "Material Description", key: "material", width: 34 },
    { header: "Unit", key: "uom", width: 10, align: "center" },
    { header: "Storage Location", key: "lot", width: 20 },
    { header: "Batch No.", key: "batch", width: 20 },
    { header: "Expected Qty", key: "expected", width: 14, align: "right" },
    { header: "Actual Used", key: "actual", width: 14, align: "right" },
    { header: "Difference", key: "variance", width: 14, align: "right" },
];

export function buildShiftClosureSections(input: ShiftClosureExportInput) {
    const unit = input.detail.uom_shortcut || "";
    const stepMap = new Map<number, string>();
    input.steps.forEach((s) => stepMap.set(s.id, `Step ${s.sequence_order}: ${s.name}`));

    const stepRows = input.steps.map((s) => ({
        step: s.sequence_order,
        operation: dash(s.name),
        status: dash(s.status),
        workstation: dash(s.work_center?.work_center_name || s.work_center_name),
        planned: formatHoursDuration(Number(s.planned_setup_hours || 0) + Number(s.planned_run_hours || 0)),
        actual: formatHoursDuration(Number(s.actual_setup_hours || 0) + Number(s.actual_run_hours || 0)),
    }));

    const operatorRows = input.operators
        .filter((o) => !o.is_placeholder)
        .map((o) => {
            const user = input.users.find((u) => Number(u.user_id || u.id) === Number(o.user_id));
            return {
                operator: o.user_name?.trim() || getOperatorFullName(user),
                step: stepMap.get(Number(o.task_id)) || "-",
                timeIn: formatZoneDateTime(o.started_at, input.timeZone),
                timeOut: o.stopped_at ? formatZoneDateTime(o.stopped_at, input.timeZone) : o.started_at ? "Running" : "-",
                duration: formatHoursDuration(o.actual_hours),
            };
        });

    const materialRows = input.reservations.map((r) => {
        const expected = input.expectedByKey[r.key] ?? 0;
        const actual = Number(input.actualQtyMap[r.key] ?? expected);
        const variance = Math.round((actual - expected) * 1_000_000) / 1_000_000;
        return {
            material: dash(r.product_description),
            uom: dash(r.unit_shortcut),
            lot: dash(r.mm_lot_name),
            batch: dash(r.batch_no),
            expected,
            actual,
            variance,
        };
    });

    const breakdownEvents = input.statusHistory.filter((h) =>
        String(h.workflow_action || "").toLowerCase().includes("breakdown")
    );

    const meta = [
        { label: "Order No.", value: dash(input.detail.job_order_no || input.detail.jo_id) },
        { label: "Product", value: dash(input.detail.product_description) },
        { label: "Shift / Day", value: `Day ${dash(input.productionDay)} · ${dash(input.shiftName)}` },
        { label: "Production Date", value: dash(input.productionDate) },
        { label: "Good Output", value: `${formatQty(input.goodQty)} ${unit}`.trim() },
        { label: "Rejected Output", value: `${formatQty(input.rejectedQty)} ${unit}`.trim() },
        { label: "Shift Reference", value: dash(input.sessionKey.slice(0, 12)) },
        { label: "Attachments", value: input.evidenceFileNames.length > 0 ? input.evidenceFileNames.join(", ") : "-" },
    ];

    const sectionsHtml = `
        <h2>Production Steps (${stepRows.length})</h2>
        <table>
            <thead><tr>${CLOSURE_STEP_COLS.map((c) => `<th>${escHtml(c.header)}</th>`).join("")}</tr></thead>
            <tbody>
                ${
                    stepRows.length === 0
                        ? `<tr><td colspan="${CLOSURE_STEP_COLS.length}" class="empty">No production steps recorded.</td></tr>`
                        : stepRows
                              .map(
                                  (r) =>
                                      `<tr><td class="center">${escHtml(r.step)}</td><td><strong>${escHtml(r.operation)}</strong></td><td>${escHtml(r.status)}</td><td>${escHtml(r.workstation)}</td><td class="num">${escHtml(r.planned)}</td><td class="num">${escHtml(r.actual)}</td></tr>`
                              )
                              .join("")
                }
            </tbody>
        </table>

        <h2>Operator Time Log (${operatorRows.length})</h2>
        <table>
            <thead><tr>${CLOSURE_OP_COLS.map((c) => `<th>${escHtml(c.header)}</th>`).join("")}</tr></thead>
            <tbody>
                ${
                    operatorRows.length === 0
                        ? `<tr><td colspan="${CLOSURE_OP_COLS.length}" class="empty">No operator timers recorded.</td></tr>`
                        : operatorRows
                              .map(
                                  (r) =>
                                      `<tr><td><strong>${escHtml(r.operator)}</strong></td><td>${escHtml(r.step)}</td><td>${escHtml(r.timeIn)}</td><td>${escHtml(r.timeOut)}</td><td class="center">${escHtml(r.duration)}</td></tr>`
                              )
                              .join("")
                }
            </tbody>
        </table>

        <h2>Floor Material Usage (${materialRows.length})</h2>
        <table>
            <thead><tr>${CLOSURE_MAT_COLS.map((c) => `<th>${escHtml(c.header)}</th>`).join("")}</tr></thead>
            <tbody>
                ${
                    materialRows.length === 0
                        ? `<tr><td colspan="${CLOSURE_MAT_COLS.length}" class="empty">No materials recorded for this shift.</td></tr>`
                        : materialRows
                              .map(
                                  (r) =>
                                      `<tr><td><strong>${escHtml(r.material)}</strong></td><td class="center">${escHtml(r.uom)}</td><td>${escHtml(r.lot)}</td><td>${escHtml(r.batch)}</td><td class="num">${escHtml(formatQty(r.expected))}</td><td class="num">${escHtml(formatQty(r.actual))}</td><td class="num">${escHtml(formatQty(r.variance))}</td></tr>`
                              )
                              .join("")
                }
            </tbody>
        </table>

        <h2>Notes &amp; Quality Details</h2>
        <table>
            <tbody>
                <tr><th style="width:24%">Rejection Reason</th><td>${escHtml(dash(input.rejectionReasonLabel))}</td></tr>
                <tr><th>Rejection Notes</th><td>${escHtml(dash(input.rejectionRemarks))}</td></tr>
                <tr><th>Shift Notes</th><td>${escHtml(dash(input.sessionRemarks))}</td></tr>
                <tr><th>Material Variance Reason</th><td>${escHtml(dash(input.varianceReason))}</td></tr>
                <tr><th>Machine Breakdown Events</th><td>${breakdownEvents.length > 0 ? breakdownEvents.map((b) => `${formatZoneDateTime(b.changed_at, input.timeZone)} — ${dash(b.remarks)}`).map(escHtml).join("<br/>") : "-"}</td></tr>
            </tbody>
        </table>
    `;

    return { meta, sectionsHtml, stepRows, operatorRows, materialRows };
}

export function printShiftClosureReport(input: ShiftClosureExportInput) {
    const built = buildShiftClosureSections(input);
    openConfigurablePrintWindow({
        title: `Shift Closure Report — ${dash(input.detail.job_order_no || input.detail.jo_id)}`,
        subtitle: dash(input.detail.product_description),
        meta: built.meta,
        sectionsHtml: built.sectionsHtml,
        timeZone: input.timeZone,
        showSignatures: true,
    });
}

export function exportShiftClosureWord(input: ShiftClosureExportInput) {
    const built = buildShiftClosureSections(input);
    const safeJo = (input.detail.job_order_no || input.detail.jo_id || "Order").replace(/[^a-zA-Z0-9_-]/g, "_");
    downloadWordDocument({
        filename: `Shift_Closure_Report_${safeJo}_${input.productionDate || "report"}.doc`,
        title: `Shift Closure Report — ${dash(input.detail.job_order_no || input.detail.jo_id)}`,
        subtitle: dash(input.detail.product_description),
        meta: built.meta,
        sectionsHtml: built.sectionsHtml,
        timeZone: input.timeZone,
        showSignatures: true,
    });
}

export async function exportShiftClosureExcel(input: ShiftClosureExportInput) {
    const built = buildShiftClosureSections(input);
    const safeJo = (input.detail.job_order_no || input.detail.jo_id || "Order").replace(/[^a-zA-Z0-9_-]/g, "_");
    await downloadExcelWorkbook({
        filename: `Shift_Closure_Report_${safeJo}_${input.productionDate || "report"}.xlsx`,
        timeZone: input.timeZone,
        sheets: [
            {
                sheetName: "Material Usage",
                title: `Floor Material Usage — ${dash(input.detail.job_order_no || input.detail.jo_id)}`,
                subtitle: `${dash(input.detail.product_description)} · ${dash(input.shiftName)} (${dash(input.productionDate)})`,
                columns: CLOSURE_MAT_COLS,
                rows: built.materialRows,
            },
            {
                sheetName: "Production Steps",
                title: `Production Steps — ${dash(input.detail.job_order_no || input.detail.jo_id)}`,
                columns: CLOSURE_STEP_COLS,
                rows: built.stepRows,
            },
            {
                sheetName: "Operator Timers",
                title: `Operator Time Log — ${dash(input.detail.job_order_no || input.detail.jo_id)}`,
                columns: CLOSURE_OP_COLS,
                rows: built.operatorRows,
            },
        ],
    });
}

/* --- 2. Submitted Shift History Export --- */
const HISTORY_COLS: ExportColumnDef[] = [
    { header: "Shift Reference", key: "ref", width: 18 },
    { header: "Production Date", key: "date", width: 16, align: "center" },
    { header: "Shift", key: "shift", width: 20 },
    { header: "Recorded At", key: "loggedAt", width: 22 },
    { header: "Recorded By", key: "recordedBy", width: 22 },
    { header: "Good Output", key: "good", width: 14, align: "right" },
    { header: "Rejected Output", key: "rejected", width: 15, align: "right" },
    { header: "Evidence Files", key: "evidence", width: 15, align: "center" },
    { header: "Quality Status", key: "qaStatus", width: 16, align: "center" },
    { header: "Notes", key: "remarks", width: 32 },
];

function buildHistoryHtml(shifts: SubmittedShiftRecord[], timeZone: string | null): string {
    if (shifts.length === 0) {
        return `<table><thead><tr>${HISTORY_COLS.map((c) => `<th>${escHtml(c.header)}</th>`).join("")}</tr></thead><tbody><tr><td colspan="${HISTORY_COLS.length}" class="empty">No submitted shifts recorded yet.</td></tr></tbody></table>`;
    }
    const rows = shifts
        .map(
            (s) => `<tr>
                <td><strong>${escHtml(dash(s.sessionKey.slice(0, 12)))}</strong></td>
                <td class="center">${escHtml(formatZoneDateOnly(s.productionDate, timeZone))}</td>
                <td>${escHtml(dash(s.shiftName))}</td>
                <td>${escHtml(formatZoneDateTime(s.loggedAt, timeZone))}</td>
                <td>${escHtml(dash(s.recordedBy))}</td>
                <td class="num">${escHtml(formatQty(s.goodQuantity))}</td>
                <td class="num">${escHtml(formatQty(s.rejectedQuantity))}</td>
                <td class="center">${escHtml(s.evidenceCount)}</td>
                <td class="center">${escHtml(dash(s.qaStatus))}</td>
                <td>${escHtml(dash(s.remarks))}</td>
            </tr>`
        )
        .join("");
    return `<h2>Submitted Shift History (${shifts.length})</h2><table><thead><tr>${HISTORY_COLS.map((c) => `<th>${escHtml(c.header)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`;
}

export function printSubmittedShiftHistory(detail: JobOrderDetail, shifts: SubmittedShiftRecord[], timeZone: string | null) {
    openConfigurablePrintWindow({
        title: `Submitted Shift History — ${dash(detail.job_order_no || detail.jo_id)}`,
        subtitle: dash(detail.product_description),
        meta: [
            { label: "Order No.", value: dash(detail.job_order_no || detail.jo_id) },
            { label: "Product", value: dash(detail.product_description) },
            { label: "Total Submitted Shifts", value: String(shifts.length) },
        ],
        sectionsHtml: buildHistoryHtml(shifts, timeZone),
        timeZone,
    });
}

export function exportSubmittedShiftHistoryWord(detail: JobOrderDetail, shifts: SubmittedShiftRecord[], timeZone: string | null) {
    const safeJo = (detail.job_order_no || detail.jo_id || "Order").replace(/[^a-zA-Z0-9_-]/g, "_");
    downloadWordDocument({
        filename: `Shift_History_${safeJo}.doc`,
        title: `Submitted Shift History — ${dash(detail.job_order_no || detail.jo_id)}`,
        subtitle: dash(detail.product_description),
        meta: [
            { label: "Order No.", value: dash(detail.job_order_no || detail.jo_id) },
            { label: "Product", value: dash(detail.product_description) },
            { label: "Total Submitted Shifts", value: String(shifts.length) },
        ],
        sectionsHtml: buildHistoryHtml(shifts, timeZone),
        timeZone,
    });
}

export async function exportSubmittedShiftHistoryExcel(detail: JobOrderDetail, shifts: SubmittedShiftRecord[], timeZone: string | null) {
    const safeJo = (detail.job_order_no || detail.jo_id || "Order").replace(/[^a-zA-Z0-9_-]/g, "_");
    await downloadExcelWorkbook({
        filename: `Shift_History_${safeJo}.xlsx`,
        timeZone,
        sheets: [
            {
                sheetName: "Shift History",
                title: `Submitted Shift History — ${dash(detail.job_order_no || detail.jo_id)}`,
                subtitle: dash(detail.product_description),
                columns: HISTORY_COLS,
                rows: shifts.map((s) => ({
                    ref: dash(s.sessionKey.slice(0, 12)),
                    date: formatZoneDateOnly(s.productionDate, timeZone),
                    shift: dash(s.shiftName),
                    loggedAt: formatZoneDateTime(s.loggedAt, timeZone),
                    recordedBy: dash(s.recordedBy),
                    good: s.goodQuantity,
                    rejected: s.rejectedQuantity,
                    evidence: s.evidenceCount,
                    qaStatus: dash(s.qaStatus),
                    remarks: dash(s.remarks),
                })),
            },
        ],
    });
}
