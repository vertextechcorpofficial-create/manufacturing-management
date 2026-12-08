import { ComplianceReport } from "../../shared/compliance";
import {
    buildIsoLookupTable,
    calculateSamplingPlan,
    DEFECT_CLASSES,
    formatCount,
    getClassAqlValue,
    isFixedSamplingMode,
} from "../../shared/iso2859";
import {
    QAInspectionTypeOption,
    QARecordFields,
    QAStandardOption,
    QATemplateFormState,
    UnitOption,
} from "../../shared/types";

function esc(value: string | number | null | undefined): string {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => {
        if (ch === "&") return "&amp;";
        if (ch === "<") return "&lt;";
        if (ch === ">") return "&gt;";
        if (ch === '"') return "&quot;";
        return "&#39;";
    });
}

export function formatNumericRange(
    minRaw: string | number | null | undefined,
    maxRaw: string | number | null | undefined,
    unitShortcut: string
): string {
    const minStr = minRaw !== null && minRaw !== undefined ? String(minRaw).trim() : "";
    const maxStr = maxRaw !== null && maxRaw !== undefined ? String(maxRaw).trim() : "";
    const unitSuffix = unitShortcut ? ` ${unitShortcut}` : "";
    if (minStr && maxStr) return `${minStr} to ${maxStr}${unitSuffix}`;
    if (minStr) return `>= ${minStr}${unitSuffix}`;
    if (maxStr) return `<= ${maxStr}${unitSuffix}`;
    return "";
}

export const PRINT_FORM_CSS = `
.qf{font:13px/1.4 Arial,Helvetica,sans-serif;color:#111;min-width:760px;position:relative}
.qf table{width:100%;border-collapse:collapse;margin:0 0 10px}
.qf td,.qf th{border:1px solid #333;padding:5px 6px;vertical-align:top;text-align:left}
.qf th{background:#ecebe8;font-size:11px;font-weight:700}
.qf .t{font-size:18px;font-weight:700}
.qf .l{font-size:10px;color:#555;display:block}
.qf .h2{font-weight:700;background:#f6f5f3}
.qf .c{text-align:center}.qf .r{text-align:right}
.qf .bx{display:inline-block;width:11px;height:11px;border:1px solid #333;vertical-align:-1px;margin:0 3px 0 8px}
.qf .tg{font-size:10px;font-weight:700;color:#c8371e;border:1px solid #c8371e;padding:0 3px;margin-left:4px}
.qf .rx{font-size:11px}
.qf .rng{display:block;margin-top:2px;font-size:11px;color:#444}
.qf .lu td,.qf .lu th{text-align:right;padding:3px 6px;font-size:11px}
.qf .lu td:first-child,.qf .lu th:first-child{text-align:left}
.qf .ft{font-size:10px;color:#555;display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px}
`;

export interface FormRenderOptions {
    inspectionType?: QAInspectionTypeOption;
    standardsCatalog: QAStandardOption[];
    units: UnitOption[];
    productTypeName: string;
    productName: string;
    previewLotSize: number;
}

export function buildControlledFormHtml(form: QATemplateFormState, options: FormRenderOptions): string {
    const rec = form.record_fields;
    const has16949 = form.standards.includes("16949");
    const showScCol = rec.rec_special_char && has16949;
    const isReceiving = form.inspection_category === "receiving";
    const isFixed = isFixedSamplingMode(form.sampling.sampling_mode, form.inspection_type);

    const stdNameMap = new Map(options.standardsCatalog.map((s) => [s.standard_code, s.standard_name]));
    const stdNames = form.standards.map((code) => stdNameMap.get(code) || code);
    const unitMap = new Map(options.units.map((u) => [u.unit_id, u.unit_shortcut]));

    const cell = (label: string, val: string) =>
        `<td><span class="l">${esc(label)}</span>${esc(val) || "&nbsp;"}</td>`;
    const box = (label: string) => `<span class="bx"></span>${esc(label)}`;

    const prodCells: Array<[string, string]> = [
        ["Product type", options.productTypeName || "-"],
        [
            "Product",
            options.productName ||
                (options.productTypeName ? `All ${options.productTypeName.toLowerCase()} products` : "-"),
        ],
        ["Drawing / rev", form.drawing_ref.trim()],
    ];
    if (has16949) {
        prodCells.push(["Control plan", form.control_plan_ref.trim()]);
    }

    const recLabels: string[] = [];
    if (rec.rec_lot) recLabels.push(isReceiving ? "Receiving lot / GR no." : "Production lot / batch no.");
    if (rec.rec_qty) recLabels.push(isReceiving ? "Quantity received" : "Lot quantity");
    if (rec.rec_source_ref) {
        recLabels.push(isReceiving ? "PO no." : "Job order no.");
        recLabels.push(isReceiving ? "Supplier" : "Line / work center");
    }
    recLabels.push("Inspection date");

    const buildGridRows = <T,>(arr: T[], renderCell: (item: T) => string) => {
        let out = "";
        for (let i = 0; i < arr.length; i += 4) {
            const chunk = arr.slice(i, i + 4);
            out += `<tr>${chunk.map(renderCell).join("")}${"<td></td>".repeat((4 - chunk.length) % 4)}</tr>`;
        }
        return out;
    };

    const cols = 8 + (showScCol ? 1 : 0) + (rec.rec_gauge ? 1 : 0);
    let lineNo = 0;

    const sectionBodyHtml = form.sections
        .map((sec) => {
            const rowsHtml = sec.parameters
                .map((p) => {
                    lineNo++;
                    const unitShortcut = p.uom_id ? unitMap.get(p.uom_id) || "" : "";
                    const numericRange =
                        p.check_kind === "Measured"
                            ? formatNumericRange(p.min_value, p.max_value, unitShortcut)
                            : "";
                    return `<tr>
                        <td class="c">${lineNo}</td>
                        <td>${esc(p.test_name)}${p.control_tag ? `<span class="tg">${esc(p.control_tag)}</span>` : ""}</td>
                        <td>${esc(p.specification)}${
                            numericRange ? `<span class="rng">Range: ${esc(numericRange)}</span>` : ""
                        }</td>
                        <td class="c">${esc(unitShortcut) || "-"}</td>
                        <td>${esc(p.measurement_method)}</td>
                        ${rec.rec_gauge ? "<td></td>" : ""}
                        <td>${esc(p.defect_class)}</td>
                        ${showScCol ? `<td class="c">${esc(p.special_characteristic)}</td>` : ""}
                        <td>${p.check_kind === "Measured" ? "" : `${box("OK")}${box("NG")}`}</td>
                        <td class="rx">${esc(p.reaction_plan)}</td>
                    </tr>`;
                })
                .join("");
            return `<tr><td class="h2" colspan="${cols}">${esc(sec.section_title || "Untitled Section")}</td></tr>${rowsHtml}`;
        })
        .join("");

    const lutRows = buildIsoLookupTable(form.sampling, options.previewLotSize, form.inspection_type);
    const samplingTableHtml = isFixed
        ? `<table><tr><th style="text-align:left">Sample: ${Math.max(
              1,
              Math.floor(Number(form.sampling.fixed_sample_size) || 5)
          )} pieces ${
              form.inspection_type === "ini" ? "(the first pieces after set-up)" : "per check"
          }. Check every characteristic on every piece; zero defects allowed. Any defect: stop, follow the reaction plan, correct and repeat the check.</th></tr></table>`
        : `<table class="lu">
            <tr><th colspan="8" style="text-align:left">Sampling plan, ISO 2859-1, single sampling, normal inspection, level ${esc(
                form.sampling.sampling_level
            )}. Find the lot size, take n units at random, accept if defects &le; Ac for every class, reject if any class reaches Re. If n &ge; lot, inspect all units.</th></tr>
            <tr><th>Lot size</th><th>Code</th>${DEFECT_CLASSES.map((c) => {
                const aql = getClassAqlValue(form.sampling, c);
                return `<th>${c} n (${aql === "100" ? "100 %" : `AQL ${esc(aql)}`})</th><th>Ac / Re</th>`;
            }).join("")}</tr>
            ${lutRows
                .map(
                    (row) =>
                        `<tr><td>${esc(row.lotRangeLabel)}</td><td>${esc(row.codeLetter)}</td>${DEFECT_CLASSES.map((c) => {
                            const p = row.plans[c];
                            return `<td>${p.isFullLot ? "All" : formatCount(p.sampleSize)}</td><td>${p.ac} / ${p.re}</td>`;
                        }).join("")}</tr>`
                )
                .join("")}
        </table>`;

    const typeLabel = options.inspectionType
        ? `${options.inspectionType.category_label} · ${options.inspectionType.short_label}`
        : `${isReceiving ? "Receiving" : "Production"} · ${form.inspection_type.toUpperCase()}`;

    return `<div class="qf">
        <table>
            <tr>
                <td rowspan="2" style="width:44%"><span class="t">${esc(form.template_name.trim() || "Untitled template")}</span></td>
                ${cell("Document no.", form.document_no || "Assigned on first save")}
                ${cell("Revision", form.revision || "1")}
            </tr>
            <tr>
                ${cell("Effective date", form.effective_date || "-")}
                ${cell("Inspection", typeLabel)}
            </tr>
        </table>
        <table>
            ${buildGridRows(prodCells, ([l, v]) => cell(l, v))}
            ${buildGridRows(recLabels, (l) => cell(l, ""))}
        </table>
        ${samplingTableHtml}
        <table>
            <tr>
                <th style="width:4%">#</th>
                <th>Characteristic</th>
                <th>Specification / Range</th>
                <th style="width:6%" class="c">Unit</th>
                <th>Method</th>
                ${rec.rec_gauge ? "<th>Gauge ID / cal due</th>" : ""}
                <th>Class</th>
                ${showScCol ? "<th>SC/CC</th>" : ""}
                <th style="width:15%">Result / readings</th>
                <th style="width:17%">Reaction if out of spec</th>
            </tr>
            ${sectionBodyHtml || `<tr><td colspan="${cols}">No characteristics added yet.</td></tr>`}
        </table>
        <table>
            <tr><th>Sampling result</th>${DEFECT_CLASSES.map((c) => `<th>${c}</th>`).join("")}</tr>
            <tr><td>Lot size ________ &nbsp; Code letter ____</td>${DEFECT_CLASSES.map(
                () => "<td>n ____ &nbsp; Ac ____ / Re ____</td>"
            ).join("")}</tr>
            <tr><td><b>Defective units found</b></td>${DEFECT_CLASSES.map(() => "<td>____</td>").join("")}</tr>
            <tr><td><b>Class result</b></td>${DEFECT_CLASSES.map(
                () => `<td>${box("Accept")}${box("Reject")}</td>`
            ).join("")}</tr>
        </table>
        ${
            rec.rec_disposition || rec.rec_ncr || rec.rec_car
                ? `<table><tr>${
                      rec.rec_disposition
                          ? `<td><span class="l">Disposition</span>${box("Accept")}${box("Reject")}${box("Hold")}${box(
                                "Rework and re-inspect"
                            )}</td>`
                          : ""
                  }${rec.rec_ncr ? cell("NCR no.", "") : ""}${rec.rec_car ? cell("CAR no.", "") : ""}</tr></table>`
                : ""
        }
        ${
            rec.rec_inspector || rec.rec_approver
                ? `<table><tr>${
                      rec.rec_inspector ? cell("Inspected by (name, signature, date)", "") : ""
                  }${rec.rec_approver ? cell("Release approved by (name, signature, date)", "") : ""}</tr></table>`
                : ""
        }
        <div class="ft">
            <span>Prepared to: ${esc(stdNames.join(" · ") || "-")}</span>
            <span>Uncontrolled when printed. Check the revision before use.</span>
            <span>${form.retention_period.trim() ? `Retain: ${esc(form.retention_period.trim())} · ` : ""}${esc(
                form.document_no || "Not yet numbered"
            )} rev ${esc(form.revision || "1")} · Page 1 of 1</span>
        </div>
    </div>`;
}

const RECORD_FIELD_LABELS: Array<{ key: keyof QARecordFields; label: string }> = [
    { key: "rec_lot", label: "Lot / batch number" },
    { key: "rec_qty", label: "Lot quantity" },
    { key: "rec_source_ref", label: "Source reference (PO & supplier, or job order & line)" },
    { key: "rec_gauge", label: "Gauge ID and calibration due, per line" },
    { key: "rec_inspector", label: "Inspector name, signature, date" },
    { key: "rec_approver", label: "Release approval signature" },
    { key: "rec_disposition", label: "Disposition: accept, reject, hold, rework" },
    { key: "rec_ncr", label: "NCR reference" },
    { key: "rec_car", label: "Corrective action (CAR) reference" },
    { key: "rec_special_char", label: "Special characteristic column (SC / CC)" },
];

export async function buildTemplateExcelBuffer(
    form: QATemplateFormState,
    options: FormRenderOptions & { compliance: ComplianceReport }
): Promise<ArrayBuffer> {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = "VOS Manufacturing Management";
    wb.created = new Date();

    const stdNameMap = new Map(options.standardsCatalog.map((s) => [s.standard_code, s.standard_name]));
    const unitMap = new Map(options.units.map((u) => [u.unit_id, u.unit_shortcut]));
    const isFixed = isFixedSamplingMode(form.sampling.sampling_mode, form.inspection_type);
    const stdNames = form.standards.map((code) => stdNameMap.get(code) || code).join(", ");
    const typeLabel = options.inspectionType
        ? `${options.inspectionType.category_label} — ${options.inspectionType.type_name}`
        : `${form.inspection_category} — ${form.inspection_type.toUpperCase()}`;

    const thinBorder = {
        top: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        left: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        bottom: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        right: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
    };

    const headerFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF18181B" } };
    const headerFont = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    const subHeaderFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFF4F4F5" } };

    // =========================================================================
    // Sheet 1: Document Control
    // =========================================================================
    const wsDoc = wb.addWorksheet("Document Control", {
        views: [{ state: "frozen", ySplit: 2 }],
    });
    wsDoc.columns = [
        { key: "field", width: 30 },
        { key: "value", width: 62 },
    ];

    wsDoc.mergeCells("A1:B1");
    const docBanner = wsDoc.getCell("A1");
    docBanner.value = `QA Inspection Template — ${form.template_name.trim() || "Untitled template"}`;
    docBanner.font = { bold: true, size: 14, color: { argb: "FFFFFFFF" } };
    docBanner.fill = headerFill;
    docBanner.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    wsDoc.getRow(1).height = 30;

    const docHeaderRow = wsDoc.addRow(["Document Field", "Specification / Value"]);
    docHeaderRow.height = 22;
    docHeaderRow.eachCell((c) => {
        c.fill = subHeaderFill;
        c.font = { bold: true, size: 10 };
        c.border = thinBorder;
        c.alignment = { vertical: "middle" };
    });

    const samplingSummary = isFixed
        ? `Fixed Sample Size: ${form.sampling.fixed_sample_size} pieces per check (zero defects allowed)`
        : `ISO 2859-1 Single Sampling (Normal) · Level ${form.sampling.sampling_level} · Critical ${
              form.sampling.aql_critical === "100" ? "100%" : `AQL ${form.sampling.aql_critical}%`
          }, Major AQL ${form.sampling.aql_major}%, Minor AQL ${form.sampling.aql_minor}%`;

    const metaRows: Array<[string, string]> = [
        ["Document Number", form.document_no || "Assigned on first save"],
        ["Revision", `Rev ${form.revision || "1"}`],
        ["Status", form.is_active ? "Active" : "Archived"],
        ["Template Title", form.template_name.trim() || "-"],
        ["Description / Scope Notes", form.description.trim() || "-"],
        ["Inspection Category & Type", typeLabel],
        ["Effective Date", form.effective_date || "-"],
        ["Product Type", options.productTypeName || "-"],
        [
            "Product",
            options.productName ||
                (options.productTypeName ? `All ${options.productTypeName.toLowerCase()} products` : "-"),
        ],
        ["Drawing & Revision", form.drawing_ref.trim() || "-"],
        ["Control Plan Reference", form.standards.includes("16949") ? form.control_plan_ref.trim() || "-" : "N/A"],
        ["Record Retention Period", form.retention_period.trim() || "-"],
        ["Applicable Standards", stdNames || "-"],
        ["Sampling Plan", samplingSummary],
        [
            "Compliance Coverage",
            `${options.compliance.percent}% (${options.compliance.met} of ${options.compliance.total} clauses met)`,
        ],
    ];

    for (const [k, v] of metaRows) {
        const row = wsDoc.addRow([k, v]);
        row.getCell(1).font = { bold: true, size: 10 };
        row.getCell(2).font = { size: 10 };
        row.eachCell((c) => {
            c.border = thinBorder;
            c.alignment = { vertical: "middle", wrapText: true };
        });
        row.height = Math.max(20, Math.ceil(v.length / 55) * 16);
    }

    wsDoc.addRow([]);
    const recTitleRow = wsDoc.addRow(["Record Field Block", "Included on Controlled Form"]);
    recTitleRow.height = 22;
    recTitleRow.eachCell((c) => {
        c.fill = headerFill;
        c.font = headerFont;
        c.border = thinBorder;
        c.alignment = { vertical: "middle" };
    });

    for (const item of RECORD_FIELD_LABELS) {
        const enabled = Boolean(form.record_fields[item.key]);
        const row = wsDoc.addRow([item.label, enabled ? "Yes" : "No"]);
        row.height = 20;
        row.eachCell((c) => {
            c.border = thinBorder;
            c.font = { size: 10 };
            c.alignment = { vertical: "middle", wrapText: true };
        });
        row.getCell(2).font = {
            bold: enabled,
            size: 10,
            color: { argb: enabled ? "FF047857" : "FF71717A" },
        };
    }

    // =========================================================================
    // Sheet 2: Inspection Checklist
    // =========================================================================
    const wsCheck = wb.addWorksheet("Inspection Checklist", {
        views: [{ state: "frozen", ySplit: 2 }],
    });
    wsCheck.columns = [
        { key: "no", width: 6 },
        { key: "section", width: 24 },
        { key: "characteristic", width: 28 },
        { key: "specification", width: 34 },
        { key: "min", width: 13 },
        { key: "max", width: 13 },
        { key: "unit", width: 12 },
        { key: "range", width: 22 },
        { key: "method", width: 24 },
        { key: "defect_class", width: 13 },
        { key: "check_kind", width: 13 },
        { key: "sc_cc", width: 10 },
        { key: "tag", width: 12 },
        { key: "sample_n", width: 14 },
        { key: "ac_re", width: 12 },
        { key: "reaction", width: 44 },
    ];

    wsCheck.mergeCells("A1:P1");
    const chkBanner = wsCheck.getCell("A1");
    chkBanner.value = `${form.document_no || "Draft"} · Rev ${form.revision || "1"} — Inspection Characteristics Checklist (Preview Lot Size: ${formatCount(options.previewLotSize)})`;
    chkBanner.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    chkBanner.fill = headerFill;
    chkBanner.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    wsCheck.getRow(1).height = 28;

    const chkHeaderRow = wsCheck.addRow([
        "#",
        "Section",
        "Characteristic",
        "Specification / Tolerance",
        "Min Value",
        "Max Value",
        "Unit (UOM)",
        "Numeric Range",
        "Method / Gauge",
        "Defect Class",
        "Check Type",
        "SC / CC",
        "Control Tag",
        "Sample (n)",
        "Ac / Re",
        "Reaction Plan if Out of Spec",
    ]);
    chkHeaderRow.height = 24;
    chkHeaderRow.eachCell((c) => {
        c.fill = subHeaderFill;
        c.font = { bold: true, size: 10 };
        c.border = thinBorder;
        c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });

    wsCheck.autoFilter = { from: "A2", to: "P2" };

    let lineNo = 0;
    for (const sec of form.sections) {
        for (const p of sec.parameters) {
            lineNo++;
            const plan = calculateSamplingPlan(form.sampling, p.defect_class, options.previewLotSize, form.inspection_type);
            const unitShortcut = p.uom_id ? unitMap.get(p.uom_id) || "" : "";
            const numericRange =
                p.check_kind === "Measured"
                    ? formatNumericRange(p.min_value, p.max_value, unitShortcut)
                    : "";
            const minNum = p.check_kind === "Measured" && p.min_value.trim() !== "" ? Number(p.min_value) : "";
            const maxNum = p.check_kind === "Measured" && p.max_value.trim() !== "" ? Number(p.max_value) : "";

            const row = wsCheck.addRow([
                lineNo,
                sec.section_title || "General",
                p.test_name,
                p.specification,
                Number.isFinite(minNum) ? minNum : "",
                Number.isFinite(maxNum) ? maxNum : "",
                unitShortcut || "-",
                numericRange || "-",
                p.measurement_method || "-",
                p.defect_class,
                p.check_kind,
                p.special_characteristic || "-",
                p.control_tag || "-",
                plan.isFullLot ? `All (${formatCount(plan.sampleSize)})` : plan.sampleSize,
                `${plan.ac} / ${plan.re}`,
                p.reaction_plan || "-",
            ]);

            const isCritical = p.defect_class === "Critical" || p.control_tag === "CCP";
            const maxTextLen = Math.max(p.specification.length, p.reaction_plan.length, p.test_name.length);
            row.height = Math.max(22, Math.ceil(maxTextLen / 38) * 16);

            row.eachCell((c, colNum) => {
                c.border = thinBorder;
                c.font = { size: 10, bold: isCritical && (colNum === 10 || colNum === 13) };
                c.alignment = {
                    vertical: "middle",
                    wrapText: true,
                    horizontal:
                        colNum === 1 || colNum === 7 || colNum === 10 || colNum === 11 || colNum === 12 || colNum === 13 || colNum === 15
                            ? "center"
                            : colNum === 5 || colNum === 6 || colNum === 14
                              ? "right"
                              : "left",
                };
                if (isCritical) {
                    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF1F2" } };
                }
            });
        }
    }

    // =========================================================================
    // Sheet 3: Sampling Plan
    // =========================================================================
    const wsSamp = wb.addWorksheet("Sampling Plan", {
        views: [{ state: "frozen", ySplit: 2 }],
    });

    if (isFixed) {
        wsSamp.columns = [
            { key: "field", width: 32 },
            { key: "value", width: 54 },
        ];
        wsSamp.mergeCells("A1:B1");
        const sBanner = wsSamp.getCell("A1");
        sBanner.value = "Fixed Sampling Plan (Initial / In-Process Control)";
        sBanner.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
        sBanner.fill = headerFill;
        sBanner.alignment = { vertical: "middle", indent: 1 };
        wsSamp.getRow(1).height = 28;

        const fixedRows: Array<[string, string | number]> = [
            ["Sampling Mode", "Fixed Sample Size"],
            ["Pieces per Check (n)", form.sampling.fixed_sample_size],
            ["Accept Number (Ac)", 0],
            ["Reject Number (Re)", 1],
            [
                "Rule",
                "Inspect every characteristic on every sampled piece. Zero defects allowed. Any defect stops the line until corrected and re-checked.",
            ],
        ];
        for (const [k, v] of fixedRows) {
            const row = wsSamp.addRow([k, v]);
            row.height = 24;
            row.getCell(1).font = { bold: true, size: 10 };
            row.eachCell((c) => {
                c.border = thinBorder;
                c.alignment = { vertical: "middle", wrapText: true };
            });
        }
    } else {
        wsSamp.columns = [
            { key: "lot_range", width: 24 },
            { key: "code", width: 10 },
            { key: "crit_n", width: 14 },
            { key: "crit_ac", width: 14 },
            { key: "maj_n", width: 14 },
            { key: "maj_ac", width: 14 },
            { key: "min_n", width: 14 },
            { key: "min_ac", width: 14 },
        ];

        wsSamp.mergeCells("A1:H1");
        const sBanner = wsSamp.getCell("A1");
        sBanner.value = `ISO 2859-1 Single Sampling Lookup Table — Normal Inspection, Level ${form.sampling.sampling_level}`;
        sBanner.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
        sBanner.fill = headerFill;
        sBanner.alignment = { vertical: "middle", indent: 1 };
        wsSamp.getRow(1).height = 28;

        const hdr = wsSamp.addRow([
            "Lot Size",
            "Code",
            `Critical n (${form.sampling.aql_critical === "100" ? "100%" : `AQL ${form.sampling.aql_critical}%`})`,
            "Critical Ac / Re",
            `Major n (AQL ${form.sampling.aql_major}%)`,
            "Major Ac / Re",
            `Minor n (AQL ${form.sampling.aql_minor}%)`,
            "Minor Ac / Re",
        ]);
        hdr.height = 24;
        hdr.eachCell((c) => {
            c.fill = subHeaderFill;
            c.font = { bold: true, size: 10 };
            c.border = thinBorder;
            c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
        });

        const lut = buildIsoLookupTable(form.sampling, options.previewLotSize, form.inspection_type);
        for (const r of lut) {
            const row = wsSamp.addRow([
                r.lotRangeLabel,
                r.codeLetter,
                r.plans.Critical.isFullLot ? "All" : r.plans.Critical.sampleSize,
                `${r.plans.Critical.ac} / ${r.plans.Critical.re}`,
                r.plans.Major.isFullLot ? "All" : r.plans.Major.sampleSize,
                `${r.plans.Major.ac} / ${r.plans.Major.re}`,
                r.plans.Minor.isFullLot ? "All" : r.plans.Minor.sampleSize,
                `${r.plans.Minor.ac} / ${r.plans.Minor.re}`,
            ]);
            row.height = 20;
            row.eachCell((c, colNum) => {
                c.border = thinBorder;
                c.font = { size: 10, bold: r.isHighlighted };
                c.alignment = {
                    vertical: "middle",
                    horizontal: colNum === 1 ? "left" : colNum === 2 ? "center" : "right",
                };
                if (r.isHighlighted) {
                    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDBEAFE" } };
                }
            });
        }
    }

    // =========================================================================
    // Sheet 4: Compliance Coverage
    // =========================================================================
    const wsCov = wb.addWorksheet("Compliance Coverage", {
        views: [{ state: "frozen", ySplit: 2 }],
    });
    wsCov.columns = [
        { key: "standard", width: 20 },
        { key: "clause", width: 12 },
        { key: "requirement", width: 66 },
        { key: "status", width: 14 },
    ];

    wsCov.mergeCells("A1:D1");
    const covBanner = wsCov.getCell("A1");
    covBanner.value = `Compliance Coverage — ${options.compliance.percent}% (${options.compliance.met} of ${options.compliance.total} clauses met)`;
    covBanner.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    covBanner.fill = headerFill;
    covBanner.alignment = { vertical: "middle", indent: 1 };
    wsCov.getRow(1).height = 28;

    const covHdr = wsCov.addRow(["Standard", "Clause", "Requirement", "Status"]);
    covHdr.height = 22;
    covHdr.eachCell((c) => {
        c.fill = subHeaderFill;
        c.font = { bold: true, size: 10 };
        c.border = thinBorder;
        c.alignment = { vertical: "middle", horizontal: "center" };
    });

    for (const std of options.compliance.byStandard) {
        for (const cl of std.clauses) {
            const row = wsCov.addRow([std.standard_name, cl.clause, cl.text, cl.met ? "Met" : "Missing"]);
            row.height = 22;
            row.eachCell((c, colNum) => {
                c.border = thinBorder;
                c.font = { size: 10 };
                c.alignment = {
                    vertical: "middle",
                    wrapText: true,
                    horizontal: colNum === 2 || colNum === 4 ? "center" : "left",
                };
            });
            const statusCell = row.getCell(4);
            statusCell.font = {
                bold: true,
                size: 10,
                color: { argb: cl.met ? "FF047857" : "FFB91C1C" },
            };
            statusCell.fill = {
                type: "pattern",
                pattern: "solid",
                fgColor: { argb: cl.met ? "FFECFDF5" : "FFFEF2F2" },
            };
        }
    }

    return wb.xlsx.writeBuffer();
}
