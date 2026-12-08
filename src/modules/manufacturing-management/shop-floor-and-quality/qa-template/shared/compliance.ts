import { QARecordFields, StandardCode } from "./types";

export interface ComplianceTargetInput {
    template_name: string;
    effective_date: string | null;
    retention_period: string | null;
    control_plan_ref: string | null;
    standards: StandardCode[];
    record_fields: QARecordFields;
    parameters: Array<{
        id: string;
        specification: string;
        measurement_method: string;
        defect_class: string;
        special_characteristic: string;
        control_tag: string;
        reaction_plan: string;
    }>;
}

export type ComplianceFixAction =
    | { kind: "header"; field: "template_name" | "effective_date" | "retention_period" | "control_plan_ref" }
    | { kind: "record_fields"; fields: Array<keyof QARecordFields> }
    | { kind: "param_field"; field: "specification" | "measurement_method" | "reaction_plan" | "special_characteristic"; paramIds: string[] }
    | { kind: "add_ccp" };

export interface ClauseEvaluation {
    key: string;
    standard_code: StandardCode;
    clause: string;
    text: string;
    met: boolean;
    fixAction: ComplianceFixAction | null;
}

export interface StandardBreakdown {
    standard_code: StandardCode;
    standard_name: string;
    met: number;
    total: number;
    percent: number;
    clauses: ClauseEvaluation[];
}

export interface ComplianceReport {
    percent: number;
    met: number;
    total: number;
    byStandard: StandardBreakdown[];
}

const DEFAULT_STANDARD_NAMES: Record<string, string> = {
    "9001": "ISO 9001:2015",
    "16949": "IATF 16949:2016",
    "22000": "ISO 22000:2018",
};

function trimmed(value: string | null | undefined): string {
    return (value || "").trim();
}

export function evaluateCompliance(
    input: ComplianceTargetInput,
    standardNameMap: Record<string, string> = DEFAULT_STANDARD_NAMES
): ComplianceReport {
    const selected = input.standards.length > 0 ? input.standards : [];
    const params = input.parameters;
    const rec = input.record_fields;
    const ccpParams = params.filter((p) => p.control_tag === "CCP" || p.control_tag === "OPRP");

    const allClauses: ClauseEvaluation[] = [
        // ISO 9001:2015 (8 clauses)
        {
            key: "9001-7.5.2",
            standard_code: "9001",
            clause: "7.5.2",
            text: "Record identified by title, number, revision and effective date (number and revision are automatic)",
            met: Boolean(trimmed(input.template_name) && trimmed(input.effective_date)),
            fixAction: !trimmed(input.template_name)
                ? { kind: "header", field: "template_name" }
                : { kind: "header", field: "effective_date" },
        },
        {
            key: "9001-7.5.3.2",
            standard_code: "9001",
            clause: "7.5.3.2",
            text: "Record retention period stated",
            met: Boolean(trimmed(input.retention_period)),
            fixAction: { kind: "header", field: "retention_period" },
        },
        {
            key: "9001-7.1.5",
            standard_code: "9001",
            clause: "7.1.5",
            text: "Measuring equipment identified with calibration status",
            met: Boolean(rec.rec_gauge),
            fixAction: { kind: "record_fields", fields: ["rec_gauge"] },
        },
        {
            key: "9001-8.5.2",
            standard_code: "9001",
            clause: "8.5.2",
            text: "Output traceable by lot or batch",
            met: Boolean(rec.rec_lot),
            fixAction: { kind: "record_fields", fields: ["rec_lot"] },
        },
        {
            key: "9001-8.6-spec",
            standard_code: "9001",
            clause: "8.6",
            text: "Acceptance criterion stated for every characteristic",
            met: params.length > 0 && params.every((p) => Boolean(trimmed(p.specification))),
            fixAction: {
                kind: "param_field",
                field: "specification",
                paramIds: params.filter((p) => !trimmed(p.specification)).map((p) => p.id),
            },
        },
        {
            key: "9001-8.6-auth",
            standard_code: "9001",
            clause: "8.6",
            text: "Person authorising release recorded",
            met: Boolean(rec.rec_inspector && rec.rec_approver),
            fixAction: {
                kind: "record_fields",
                fields: [
                    ...(!rec.rec_inspector ? (["rec_inspector"] as const) : []),
                    ...(!rec.rec_approver ? (["rec_approver"] as const) : []),
                ],
            },
        },
        {
            key: "9001-8.7",
            standard_code: "9001",
            clause: "8.7",
            text: "Nonconforming output identified and dispositioned",
            met: Boolean(rec.rec_disposition && rec.rec_ncr),
            fixAction: {
                kind: "record_fields",
                fields: [
                    ...(!rec.rec_disposition ? (["rec_disposition"] as const) : []),
                    ...(!rec.rec_ncr ? (["rec_ncr"] as const) : []),
                ],
            },
        },
        {
            key: "9001-10.2",
            standard_code: "9001",
            clause: "10.2",
            text: "Link to corrective action",
            met: Boolean(rec.rec_car),
            fixAction: { kind: "record_fields", fields: ["rec_car"] },
        },

        // IATF 16949:2016 (5 clauses)
        {
            key: "16949-8.3.3.3",
            standard_code: "16949",
            clause: "8.3.3.3",
            text: "Special characteristics marked on the form",
            met: Boolean(rec.rec_special_char && params.some((p) => Boolean(trimmed(p.special_characteristic)))),
            fixAction: !rec.rec_special_char
                ? { kind: "record_fields", fields: ["rec_special_char"] }
                : {
                      kind: "param_field",
                      field: "special_characteristic",
                      paramIds: (params.some((p) => p.defect_class === "Critical")
                          ? params.filter((p) => p.defect_class === "Critical")
                          : params
                      ).map((p) => p.id),
                  },
        },
        {
            key: "16949-8.5.1.1-cp",
            standard_code: "16949",
            clause: "8.5.1.1",
            text: "Control plan referenced",
            met: Boolean(trimmed(input.control_plan_ref)),
            fixAction: { kind: "header", field: "control_plan_ref" },
        },
        {
            key: "16949-8.5.1.1-rx",
            standard_code: "16949",
            clause: "8.5.1.1",
            text: "Reaction plan stated for every characteristic",
            met: params.length > 0 && params.every((p) => Boolean(trimmed(p.reaction_plan))),
            fixAction: {
                kind: "param_field",
                field: "reaction_plan",
                paramIds: params.filter((p) => !trimmed(p.reaction_plan)).map((p) => p.id),
            },
        },
        {
            key: "16949-7.1.5.1.1",
            standard_code: "16949",
            clause: "7.1.5.1.1",
            text: "Measurement method named for every characteristic (MSA)",
            met: params.length > 0 && params.every((p) => Boolean(trimmed(p.measurement_method))),
            fixAction: {
                kind: "param_field",
                field: "measurement_method",
                paramIds: params.filter((p) => !trimmed(p.measurement_method)).map((p) => p.id),
            },
        },
        {
            key: "16949-8.7.1",
            standard_code: "16949",
            clause: "8.7.1",
            text: "Reject, hold and rework disposition recorded",
            met: Boolean(rec.rec_disposition && rec.rec_ncr),
            fixAction: {
                kind: "record_fields",
                fields: [
                    ...(!rec.rec_disposition ? (["rec_disposition"] as const) : []),
                    ...(!rec.rec_ncr ? (["rec_ncr"] as const) : []),
                ],
            },
        },

        // ISO 22000:2018 (5 clauses)
        {
            key: "22000-8.3",
            standard_code: "22000",
            clause: "8.3",
            text: "Traceability by lot or batch",
            met: Boolean(rec.rec_lot),
            fixAction: { kind: "record_fields", fields: ["rec_lot"] },
        },
        {
            key: "22000-8.5.4.3",
            standard_code: "22000",
            clause: "8.5.4.3",
            text: "CCP or OPRP monitored against its critical limit",
            met: ccpParams.length > 0,
            fixAction: { kind: "add_ccp" },
        },
        {
            key: "22000-8.5.4.4",
            standard_code: "22000",
            clause: "8.5.4.4",
            text: "Action stated for when a critical limit is not met",
            met: ccpParams.length > 0 && ccpParams.every((p) => Boolean(trimmed(p.reaction_plan))),
            fixAction:
                ccpParams.length === 0
                    ? { kind: "add_ccp" }
                    : {
                          kind: "param_field",
                          field: "reaction_plan",
                          paramIds: ccpParams.filter((p) => !trimmed(p.reaction_plan)).map((p) => p.id),
                      },
        },
        {
            key: "22000-8.7",
            standard_code: "22000",
            clause: "8.7",
            text: "Monitoring equipment identified",
            met: Boolean(rec.rec_gauge),
            fixAction: { kind: "record_fields", fields: ["rec_gauge"] },
        },
        {
            key: "22000-8.9",
            standard_code: "22000",
            clause: "8.9",
            text: "Potentially unsafe product held and dispositioned",
            met: Boolean(rec.rec_disposition && rec.rec_ncr),
            fixAction: {
                kind: "record_fields",
                fields: [
                    ...(!rec.rec_disposition ? (["rec_disposition"] as const) : []),
                    ...(!rec.rec_ncr ? (["rec_ncr"] as const) : []),
                ],
            },
        },
    ];

    const byStandard: StandardBreakdown[] = selected.map((code) => {
        const clauses = allClauses.filter((c) => c.standard_code === code);
        const met = clauses.filter((c) => c.met).length;
        const total = clauses.length;
        return {
            standard_code: code,
            standard_name: standardNameMap[code] || DEFAULT_STANDARD_NAMES[code] || code,
            met,
            total,
            percent: total > 0 ? Math.round((met / total) * 100) : 0,
            clauses,
        };
    });

    const total = byStandard.reduce((acc, s) => acc + s.total, 0);
    const met = byStandard.reduce((acc, s) => acc + s.met, 0);
    const percent = total > 0 ? Math.round((met / total) * 100) : 0;

    return { percent, met, total, byStandard };
}
