import type {
    JobOrderDetail,
    JobOrderProgressData,
    OperatorUser,
    ProductionStep,
    StepOperatorRecord,
} from "../../shared/types";
import {
    dash,
    formatHoursDuration,
    formatQty,
    formatStockStatusLabel,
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

const STEP_COLUMNS: ExportColumnDef[] = [
    { header: "Step", key: "step", width: 9, align: "center" },
    { header: "Operation", key: "operation", width: 28 },
    { header: "Status", key: "status", width: 16 },
    { header: "Workstation", key: "workstation", width: 26 },
    { header: "Machine Condition", key: "condition", width: 18 },
    { header: "Required Crew", key: "crew", width: 14, align: "center" },
    { header: "Planned Hours", key: "planned", width: 15, align: "right" },
    { header: "Actual Hours", key: "actual", width: 15, align: "right" },
    { header: "Open Breakdown", key: "breakdown", width: 22 },
];

const OPERATOR_COLUMNS: ExportColumnDef[] = [
    { header: "Operator", key: "operator", width: 26 },
    { header: "Step", key: "step", width: 24 },
    { header: "Time In", key: "timeIn", width: 22 },
    { header: "Time Out", key: "timeOut", width: 22 },
    { header: "Duration", key: "duration", width: 14, align: "center" },
];

const MATERIAL_COLUMNS: ExportColumnDef[] = [
    { header: "Material Description", key: "material", width: 34 },
    { header: "Storage Location", key: "location", width: 20 },
    { header: "Batch No.", key: "batch", width: 20 },
    { header: "Status", key: "status", width: 18 },
    { header: "Unit", key: "uom", width: 10, align: "center" },
    { header: "Reserved", key: "reserved", width: 13, align: "right" },
    { header: "Added Stock", key: "added", width: 13, align: "right" },
    { header: "Used", key: "used", width: 13, align: "right" },
    { header: "Remaining", key: "remaining", width: 13, align: "right" },
];

function buildFloorData(
    detail: JobOrderDetail,
    steps: ProductionStep[],
    operators: StepOperatorRecord[],
    users: OperatorUser[],
    progress: JobOrderProgressData | null,
    timeZone: string | null
) {
    const stepRows = steps.map((step) => ({
        step: step.sequence_order,
        operation: dash(step.name),
        status: dash(step.status),
        workstation: dash(step.work_center?.work_center_name || step.work_center_name),
        condition: dash(step.work_center?.asset?.condition),
        crew: step.required_crew || 1,
        planned: formatHoursDuration(Number(step.planned_setup_hours || 0) + Number(step.planned_run_hours || 0)),
        actual: formatHoursDuration(Number(step.actual_setup_hours || 0) + Number(step.actual_run_hours || 0)),
        breakdown: step.open_breakdown ? `${step.open_breakdown.ticketNo} (${step.open_breakdown.stage})` : "-",
    }));

    const stepNameById = new Map<number, string>();
    steps.forEach((s) => stepNameById.set(s.id, `Step ${s.sequence_order}: ${s.name}`));

    const operatorRows = operators
        .filter((o) => !o.is_placeholder)
        .map((op) => {
            const user = users.find((u) => Number(u.user_id || u.id) === Number(op.user_id));
            return {
                operator: op.user_name?.trim() || getOperatorFullName(user),
                step: stepNameById.get(Number(op.task_id)) || "-",
                timeIn: formatZoneDateTime(op.started_at, timeZone),
                timeOut: op.stopped_at ? formatZoneDateTime(op.stopped_at, timeZone) : op.started_at ? "Running" : "-",
                duration: formatHoursDuration(op.actual_hours),
            };
        });

    const materialRows = (progress?.rawMaterials?.lines || []).flatMap((line) => {
        const lots = line.lots && line.lots.length > 0 ? line.lots : [null];
        return lots.map((lot) => ({
            material: dash(line.productDescription),
            location: dash(lot?.storageLocation || lot?.lotName),
            batch: dash(lot?.batchNo),
            status: formatStockStatusLabel(lot?.status),
            uom: dash(line.unitShortcut),
            reserved: lot ? lot.allocated : line.reserved,
            added: lot ? lot.additional : line.additional,
            used: lot ? lot.consumed : line.consumed,
            remaining: lot ? lot.remaining : line.remaining,
        }));
    });

    const sectionsHtml = `
        <h2>Production Steps (${stepRows.length})</h2>
        <table>
            <thead><tr>${STEP_COLUMNS.map((c) => `<th>${escHtml(c.header)}</th>`).join("")}</tr></thead>
            <tbody>
                ${
                    stepRows.length === 0
                        ? `<tr><td colspan="${STEP_COLUMNS.length}" class="empty">No production steps configured.</td></tr>`
                        : stepRows
                              .map(
                                  (r) =>
                                      `<tr><td class="center">${escHtml(r.step)}</td><td><strong>${escHtml(r.operation)}</strong></td><td>${escHtml(r.status)}</td><td>${escHtml(r.workstation)}</td><td>${escHtml(r.condition)}</td><td class="center">${escHtml(r.crew)}</td><td class="num">${escHtml(r.planned)}</td><td class="num">${escHtml(r.actual)}</td><td>${escHtml(r.breakdown)}</td></tr>`
                              )
                              .join("")
                }
            </tbody>
        </table>

        <h2>Operator Time Records (${operatorRows.length})</h2>
        <table>
            <thead><tr>${OPERATOR_COLUMNS.map((c) => `<th>${escHtml(c.header)}</th>`).join("")}</tr></thead>
            <tbody>
                ${
                    operatorRows.length === 0
                        ? `<tr><td colspan="${OPERATOR_COLUMNS.length}" class="empty">No operator timer records logged yet.</td></tr>`
                        : operatorRows
                              .map(
                                  (r) =>
                                      `<tr><td><strong>${escHtml(r.operator)}</strong></td><td>${escHtml(r.step)}</td><td>${escHtml(r.timeIn)}</td><td>${escHtml(r.timeOut)}</td><td class="center">${escHtml(r.duration)}</td></tr>`
                              )
                              .join("")
                }
            </tbody>
        </table>

        <h2>Floor Material Balances (${materialRows.length})</h2>
        <table>
            <thead><tr>${MATERIAL_COLUMNS.map((c) => `<th>${escHtml(c.header)}</th>`).join("")}</tr></thead>
            <tbody>
                ${
                    materialRows.length === 0
                        ? `<tr><td colspan="${MATERIAL_COLUMNS.length}" class="empty">No floor materials allocated.</td></tr>`
                        : materialRows
                              .map(
                                  (r) =>
                                      `<tr><td><strong>${escHtml(r.material)}</strong></td><td>${escHtml(r.location)}</td><td>${escHtml(r.batch)}</td><td>${escHtml(r.status)}</td><td class="center">${escHtml(r.uom)}</td><td class="num">${escHtml(formatQty(r.reserved))}</td><td class="num">${escHtml(formatQty(r.added))}</td><td class="num">${escHtml(formatQty(r.used))}</td><td class="num">${escHtml(formatQty(r.remaining))}</td></tr>`
                              )
                              .join("")
                }
            </tbody>
        </table>
    `;

    const meta = [
        { label: "Order No.", value: dash(detail.job_order_no || detail.jo_id) },
        { label: "Product", value: dash(detail.product_description) },
        { label: "Status", value: dash(detail.status) },
        {
            label: "Target / Produced",
            value: `${formatQty(detail.target_quantity ?? detail.quantity)} / ${formatQty(detail.producedQty ?? detail.completed_quantity ?? 0)} ${detail.uom_shortcut || ""}`.trim(),
        },
    ];

    return { stepRows, operatorRows, materialRows, sectionsHtml, meta };
}

export function printFloorExecutionSheet(
    detail: JobOrderDetail,
    steps: ProductionStep[],
    operators: StepOperatorRecord[],
    users: OperatorUser[],
    progress: JobOrderProgressData | null,
    timeZone: string | null
) {
    const built = buildFloorData(detail, steps, operators, users, progress, timeZone);
    openConfigurablePrintWindow({
        title: `Floor Execution Sheet — ${dash(detail.job_order_no || detail.jo_id)}`,
        subtitle: dash(detail.product_description),
        meta: built.meta,
        sectionsHtml: built.sectionsHtml,
        timeZone,
        showSignatures: true,
    });
}

export function exportFloorExecutionWord(
    detail: JobOrderDetail,
    steps: ProductionStep[],
    operators: StepOperatorRecord[],
    users: OperatorUser[],
    progress: JobOrderProgressData | null,
    timeZone: string | null
) {
    const built = buildFloorData(detail, steps, operators, users, progress, timeZone);
    const safeJo = (detail.job_order_no || detail.jo_id || "Order").replace(/[^a-zA-Z0-9_-]/g, "_");
    downloadWordDocument({
        filename: `Floor_Execution_${safeJo}.doc`,
        title: `Floor Execution Sheet — ${dash(detail.job_order_no || detail.jo_id)}`,
        subtitle: dash(detail.product_description),
        meta: built.meta,
        sectionsHtml: built.sectionsHtml,
        timeZone,
        showSignatures: true,
    });
}

export async function exportFloorExecutionExcel(
    detail: JobOrderDetail,
    steps: ProductionStep[],
    operators: StepOperatorRecord[],
    users: OperatorUser[],
    progress: JobOrderProgressData | null,
    timeZone: string | null
) {
    const built = buildFloorData(detail, steps, operators, users, progress, timeZone);
    const safeJo = (detail.job_order_no || detail.jo_id || "Order").replace(/[^a-zA-Z0-9_-]/g, "_");
    await downloadExcelWorkbook({
        filename: `Floor_Execution_${safeJo}.xlsx`,
        timeZone,
        sheets: [
            {
                sheetName: "Production Steps",
                title: `Production Steps — ${dash(detail.job_order_no || detail.jo_id)}`,
                subtitle: dash(detail.product_description),
                columns: STEP_COLUMNS,
                rows: built.stepRows,
            },
            {
                sheetName: "Operator Timers",
                title: `Operator Time Sheet — ${dash(detail.job_order_no || detail.jo_id)}`,
                subtitle: dash(detail.product_description),
                columns: OPERATOR_COLUMNS,
                rows: built.operatorRows,
            },
            {
                sheetName: "Floor Materials",
                title: `Floor Material Balances — ${dash(detail.job_order_no || detail.jo_id)}`,
                subtitle: dash(detail.product_description),
                columns: MATERIAL_COLUMNS,
                rows: built.materialRows,
            },
        ],
    });
}
