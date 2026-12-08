import { DefectClass, QAParameterDraft, QASectionDraft } from "../../shared/types";

export const REACTION_PLAN_PRESETS: string[] = [
    "Stop line, quarantine lot back to last good check, notify QA",
    "Segregate, 100 % sort, raise NCR",
    "Record, notify supervisor, continue",
    "Adjust process, re-check 5 consecutive pieces, record",
    "Hold product since last good check, re-verify equipment, notify food safety team leader",
    "Reject lot, return to supplier, raise SCAR",
];

export const DEFAULT_REACTION_BY_CLASS: Record<DefectClass, string> = {
    Critical: "Stop line, quarantine lot back to last good check, notify QA",
    Major: "Segregate, 100 % sort, raise NCR",
    Minor: "Record, notify supervisor, continue",
};

export function createClientId(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function makeParam(
    test_name: string,
    specification: string,
    measurement_method: string,
    defect_class: DefectClass,
    check_kind: "Measured" | "Attribute",
    special_characteristic: "SC" | "CC" | "" = "",
    control_tag: "CCP" | "OPRP" | "" = "",
    reaction_plan?: string
): QAParameterDraft {
    return {
        client_id: createClientId(),
        test_name,
        specification,
        measurement_method,
        defect_class,
        check_kind,
        special_characteristic,
        control_tag,
        reaction_plan: reaction_plan ?? DEFAULT_REACTION_BY_CLASS[defect_class],
        min_value: "",
        max_value: "",
        uom_id: null,
    };
}

function makeSection(section_title: string, parameters: QAParameterDraft[]): QASectionDraft {
    return {
        client_id: createClientId(),
        section_title,
        parameters,
    };
}

export function createCcpParameter(): QAParameterDraft {
    return makeParam(
        "Metal detection",
        "Fe 1.5 / non-Fe 2.0 / SS 2.5 mm test pieces rejected",
        "Test-piece challenge",
        "Critical",
        "Attribute",
        "",
        "CCP",
        "Hold product since last good check, re-verify equipment, notify food safety team leader"
    );
}

export function buildStarterChecklist(inspectionType: string): QASectionDraft[] {
    switch (inspectionType) {
        case "iqc":
            return [
                makeSection("Documentation", [
                    makeParam(
                        "Certificate of conformance",
                        "Received; item code and qty match PO",
                        "Document review",
                        "Major",
                        "Attribute",
                        "",
                        "",
                        "Hold lot, request CoC from supplier"
                    ),
                    makeParam(
                        "Material / COA certificate",
                        "Matches approved material specification",
                        "Certificate review",
                        "Critical",
                        "Attribute",
                        "",
                        "",
                        "Reject lot, return to supplier, raise SCAR"
                    ),
                    makeParam(
                        "Quantity received",
                        "Matches delivery note",
                        "Physical count",
                        "Minor",
                        "Attribute",
                        "",
                        "",
                        "Record shortage, notify purchasing"
                    ),
                ]),
                makeSection("Visual & Packaging", [
                    makeParam("Transit damage", "None visible", "Visual", "Major", "Attribute"),
                    makeParam("Contamination or moisture", "None visible", "Visual", "Major", "Attribute"),
                ]),
                makeSection("Measurements / Quality", [
                    makeParam("Key dimension / net weight", "Within approved drawing or spec", "Calibrated gauge / scale", "Major", "Measured"),
                ]),
            ];
        case "ini":
            return [
                makeSection("Set-up verification", [
                    makeParam(
                        "Set-up sheet and routing revision",
                        "Matches current approved job order revision",
                        "Record review",
                        "Major",
                        "Attribute",
                        "",
                        "",
                        "Stop, correct set-up, repeat initial inspection"
                    ),
                    makeParam(
                        "Equipment & sanitation readiness",
                        "Clean, calibrated, and undamaged",
                        "Visual",
                        "Major",
                        "Attribute",
                        "",
                        "",
                        "Stop, correct set-up, repeat initial inspection"
                    ),
                ]),
                makeSection("First pieces: key characteristics", [
                    makeParam(
                        "Primary critical characteristic",
                        "Within specification limits",
                        "Calibrated instrument",
                        "Critical",
                        "Measured",
                        "CC",
                        "",
                        "Do not release production; adjust and repeat initial inspection"
                    ),
                    makeParam(
                        "Appearance / workmanship",
                        "No defects or foreign matter",
                        "Visual",
                        "Major",
                        "Attribute",
                        "",
                        "",
                        "Do not release production; adjust and repeat initial inspection"
                    ),
                ]),
            ];
        case "ipqc":
            return [
                makeSection("Process parameters", [
                    makeParam(
                        "Operating temperature / speed",
                        "Within control plan operating window",
                        "Machine display / calibrated probe",
                        "Minor",
                        "Measured",
                        "",
                        "",
                        "Adjust process, re-check 5 consecutive pieces, record"
                    ),
                ]),
                makeSection("In-process checks", [
                    makeParam("Critical product check", "Within tolerance limits", "Calibrated gauge", "Critical", "Measured", "CC"),
                    makeParam("Visual condition", "No visible defects", "Visual", "Major", "Attribute"),
                ]),
            ];
        default:
            return [
                makeSection("Product specifications", [
                    makeParam("Primary specification", "Within approved specification limits", "Calibrated instrument", "Major", "Measured"),
                    makeParam("Critical safety / functional check", "100% compliant with critical limit", "Test instrument", "Critical", "Measured", "CC"),
                ]),
                makeSection("Visual & cosmetic", [
                    makeParam("Appearance & finish", "Matches approved master sample", "Visual", "Major", "Attribute"),
                ]),
                makeSection("Packaging & labelling", [
                    makeParam(
                        "Label content & legibility",
                        "Product name, lot, expiry/date, and qty legible",
                        "Visual",
                        "Major",
                        "Attribute",
                        "",
                        "",
                        "Hold carton, relabel, re-verify"
                    ),
                    makeParam("Pack quantity", "Matches pack specification", "Count / checkweigher", "Minor", "Attribute", "", "", "Correct count, record"),
                ]),
            ];
    }
}
