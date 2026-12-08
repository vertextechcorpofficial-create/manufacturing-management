import {
    buildIsoLookupTable,
    calculateSamplingPlan,
    DEFECT_CLASSES,
    formatCount,
    isFixedSamplingMode,
} from "../../shared/iso2859";
import { QAInspectionTypeOption, QAStandardOption, QATemplateFormState } from "../../shared/types";

function esc(value: string | number | null | undefined): string {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => {
        if (ch === "&") return "&amp;";
        if (ch === "<") return "&lt;";
        if (ch === ">") return "&gt;";
        if (ch === '"') return "&quot;";
        return "&#39;";
    });
}

export const PRINT_FORM_CSS = `
.qf{font:13px/1.4 Arial,Helvetica,sans-serif;color:#111;min-width:720px;position:relative}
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
.qf .lu td,.qf .lu th{text-align:right;padding:3px 6px;font-size:11px}
.qf .lu td:first-child,.qf .lu th:first-child{text-align:left}
.qf .ft{font-size:10px;color:#555;display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px}
`;

export function buildControlledFormHtml(
    form: QATemplateFormState,
    options: {
        inspectionType?: QAInspectionTypeOption;
        standardsCatalog: QAStandardOption[];
        productTypeName: string;
        productName: string;
        previewLotSize: number;
    }
): string {
    const rec = form.record_fields;
    const has16949 = form.standards.includes("16949");
    const showScCol = rec.rec_special_char && has16949;
    const isReceiving = form.inspection_category === "receiving";
    const isFixed = isFixedSamplingMode(form.sampling.sampling_mode, form.inspection_type);

    const stdNameMap = new Map(options.standardsCatalog.map((s) => [s.standard_code, s.standard_name]));
    const stdNames = form.standards.map((code) => stdNameMap.get(code) || code);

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

    const cols = 7 + (showScCol ? 1 : 0) + (rec.rec_gauge ? 1 : 0);
    let lineNo = 0;

    const sectionBodyHtml = form.sections
        .map((sec) => {
            const rowsHtml = sec.parameters
                .map((p) => {
                    lineNo++;
                    return `<tr>
                        <td class="c">${lineNo}</td>
                        <td>${esc(p.test_name)}${p.control_tag ? `<span class="tg">${esc(p.control_tag)}</span>` : ""}</td>
                        <td>${esc(p.specification)}</td>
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
                const aql = c === "Critical" ? form.sampling.aql_critical : c === "Major" ? form.sampling.aql_major : form.sampling.aql_minor;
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
                ${cell("Revision", form.revision || "A")}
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
                <th>Specification</th>
                <th>Method</th>
                ${rec.rec_gauge ? "<th>Gauge ID / cal due</th>" : ""}
                <th>Class</th>
                ${showScCol ? "<th>SC/CC</th>" : ""}
                <th style="width:16%">Result / readings</th>
                <th style="width:18%">Reaction if out of spec</th>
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
            )} rev ${esc(form.revision || "A")} · Page 1 of 1</span>
        </div>
    </div>`;
}

export function buildTemplateCsv(form: QATemplateFormState, previewLotSize: number): string {
    const q = (val: string | number | null | undefined) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const header = [
        "Section",
        "#",
        "Characteristic",
        "Specification",
        "Method",
        "Class",
        "SC/CC",
        "Type",
        "Tag",
        "Sample n",
        "Ac",
        "Re",
        "Reaction plan",
    ].join(",");

    let lineNo = 0;
    const rows = form.sections.flatMap((sec) =>
        sec.parameters.map((p) => {
            lineNo++;
            const plan = calculateSamplingPlan(form.sampling, p.defect_class, previewLotSize, form.inspection_type);
            return [
                sec.section_title,
                lineNo,
                p.test_name,
                p.specification,
                p.measurement_method,
                p.defect_class,
                p.special_characteristic,
                p.check_kind,
                p.control_tag,
                plan.sampleSize,
                plan.ac,
                plan.re,
                p.reaction_plan,
            ]
                .map(q)
                .join(",");
        })
    );

    return [header, ...rows].join("\n");
}
