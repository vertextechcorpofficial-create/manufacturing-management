export type InspectionCategory = "receiving" | "production" | string;
export type InspectionTypeCode = "iqc" | "ini" | "ipqc" | "fqc" | string;
export type StandardCode = "9001" | "22000" | string;
export type SamplingMode = "iso_2859_1" | "fixed";
export type SamplingLevel = "I" | "II" | "III";
export type DefectClass = "Critical" | "Major" | "Minor";
export type CheckKind = "Measured" | "Attribute";
export type SpecialCharacteristic = "SC" | "CC" | "";
export type ControlTag = "CCP" | "OPRP" | "";
export type RevisionLifecycleStatus = "active" | "scheduled" | "obsolete" | "archived";
export type TemplateLifecycleStatus = "active" | "scheduled" | "archived";
export type TemplateStatusFilter = "active" | "scheduled" | "archived" | "all";
export type TemplateCoverageFilter = "all" | "compliant" | "attention";
export type TemplateSortOption = "updated" | "doc_no" | "coverage";

export interface QAInspectionTypeOption {
    type_code: InspectionTypeCode;
    category_code: InspectionCategory;
    category_label: string;
    type_name: string;
    short_label: string;
    doc_prefix: string;
    source_module: string;
    default_sampling_mode: SamplingMode;
    sort_order: number;
    is_active: boolean;
}

export interface QAStandardOption {
    standard_code: StandardCode;
    standard_name: string;
    description: string | null;
    sort_order: number;
    is_active: boolean;
}

export interface ProductTypeOption {
    id: number;
    name: string;
}

export interface ProductOption {
    product_id: number;
    product_name: string;
    description: string | null;
    product_code: string | null;
    product_type: number | null;
}

export interface UnitOption {
    unit_id: number;
    unit_name: string;
    unit_shortcut: string;
}

export interface QARecordFields {
    rec_lot: boolean;
    rec_qty: boolean;
    rec_source_ref: boolean;
    rec_gauge: boolean;
    rec_inspector: boolean;
    rec_approver: boolean;
    rec_disposition: boolean;
    rec_ncr: boolean;
    rec_car: boolean;
    rec_special_char: boolean;
}

export interface QASamplingConfig {
    sampling_mode: SamplingMode;
    sampling_level: SamplingLevel;
    fixed_sample_size: number;
    aql_critical: string;
    aql_major: string;
    aql_minor: string;
}

export interface QAParameterRecord {
    parameter_id: number;
    template_id: number;
    section_id: number | null;
    sequence_order: number;
    test_name: string;
    specification: string;
    measurement_method: string;
    defect_class: DefectClass;
    check_kind: CheckKind;
    special_characteristic: SpecialCharacteristic;
    control_tag: ControlTag;
    reaction_plan: string;
    test_type: "Numeric" | "Pass/Fail" | "Text";
    min_value: number | null;
    max_value: number | null;
    target_value: string | null;
    uom_id: number | null;
    is_critical: boolean;
    is_active: boolean;
}

export interface QASectionRecord {
    section_id: number;
    template_id: number;
    section_title: string;
    sequence_order: number;
    is_active: boolean;
    parameters: QAParameterRecord[];
}

export interface QARevisionSnapshot {
    template_id?: number;
    document_no?: string | null;
    revision?: string;
    template_name?: string;
    description?: string | null;
    inspection_category?: InspectionCategory;
    inspection_type?: InspectionTypeCode;
    effective_date?: string | null;
    product_type_id?: number | null;
    product_type_name?: string | null;
    product_id?: number | null;
    product_name?: string | null;
    drawing_ref?: string | null;
    control_plan_ref?: string | null;
    retention_period?: string | null;
    standards?: StandardCode[];
    sampling?: Partial<QASamplingConfig>;
    sampling_mode?: SamplingMode;
    sampling_level?: SamplingLevel;
    fixed_sample_size?: number;
    aql_critical?: string;
    aql_major?: string;
    aql_minor?: string;
    record_fields?: Partial<QARecordFields>;
    sections?: Array<{
        section_id?: number;
        section_title?: string;
        sequence_order?: number;
        parameters?: Array<{
            parameter_id?: number;
            test_name?: string;
            specification?: string | null;
            measurement_method?: string | null;
            defect_class?: DefectClass;
            check_kind?: CheckKind;
            special_characteristic?: SpecialCharacteristic | null;
            control_tag?: ControlTag | null;
            reaction_plan?: string | null;
            min_value?: number | null;
            max_value?: number | null;
            uom_id?: number | null;
            is_critical?: boolean | number;
            sequence_order?: number;
        }>;
    }>;
}

export interface QARevisionRecord {
    revision_id: number;
    template_id: number;
    document_no: string;
    revision_code: string;
    effective_date: string | null;
    change_summary: string | null;
    compliance_score: number;
    saved_by: number | null;
    saved_by_name?: string | null;
    saved_at: string;
    snapshot_json?: QARevisionSnapshot | null;
}

export interface QARevisionScheduleSummary {
    revision_id: number;
    revision_code: string;
    effective_date: string | null;
}

export interface QATemplateAggregate {
    template_id: number;
    document_no: string | null;
    revision: string;
    current_revision_id: number | null;
    template_name: string;
    description: string | null;
    inspection_category: InspectionCategory;
    inspection_type: InspectionTypeCode;
    effective_date: string | null;
    product_type_id: number | null;
    product_type_name: string | null;
    product_id: number | null;
    product_name: string | null;
    drawing_ref: string | null;
    control_plan_ref: string | null;
    retention_period: string | null;
    is_active: boolean;
    created_at: string | null;
    created_by: number | null;
    updated_at: string | null;
    updated_by: number | null;
    sampling: QASamplingConfig;
    record_fields: QARecordFields;
    standards: StandardCode[];
    sections: QASectionRecord[];
    revisions?: QARevisionRecord[];
    revision_summaries?: QARevisionScheduleSummary[];
}

export interface QATemplateListResponse {
    templates: QATemplateAggregate[];
    inspection_types: QAInspectionTypeOption[];
    standards: QAStandardOption[];
    product_types: ProductTypeOption[];
    timeZone: string | null;
}

export interface QAActiveScopeSummary {
    template_id: number;
    document_no: string | null;
    template_name: string;
    revision: string;
    inspection_type: InspectionTypeCode;
    product_type_id: number | null;
    product_id: number | null;
    effective_date: string | null;
}

export interface QATemplateCreationBootstrapResponse {
    template: QATemplateAggregate | null;
    duplicate_source?: QATemplateAggregate | null;
    inspection_types: QAInspectionTypeOption[];
    standards: QAStandardOption[];
    product_types: ProductTypeOption[];
    products: ProductOption[];
    units: UnitOption[];
    active_scopes: QAActiveScopeSummary[];
    timeZone: string | null;
}

export interface QAParameterDraft {
    client_id: string;
    parameter_id?: number;
    test_name: string;
    specification: string;
    measurement_method: string;
    defect_class: DefectClass;
    check_kind: CheckKind;
    special_characteristic: SpecialCharacteristic;
    control_tag: ControlTag;
    reaction_plan: string;
    min_value: string;
    max_value: string;
    uom_id: number | null;
}

export interface QASectionDraft {
    client_id: string;
    section_id?: number;
    section_title: string;
    parameters: QAParameterDraft[];
}

export interface QATemplateFormState {
    template_id: number | null;
    document_no: string | null;
    revision: string;
    current_revision_id: number | null;
    is_active: boolean;
    inspection_category: InspectionCategory;
    inspection_type: InspectionTypeCode;
    template_name: string;
    description: string;
    effective_date: string;
    product_type_id: number | null;
    product_id: number | null;
    drawing_ref: string;
    control_plan_ref: string;
    retention_period: string;
    standards: StandardCode[];
    sampling: QASamplingConfig;
    record_fields: QARecordFields;
    sections: QASectionDraft[];
    change_summary: string;
}

export interface QATemplateSavePayload {
    expectedRevision?: string;
    expectedRevisionId?: number | null;
    inspection_category: InspectionCategory;
    inspection_type: InspectionTypeCode;
    template_name: string;
    description: string | null;
    effective_date: string;
    product_type_id: number;
    product_id: number | null;
    drawing_ref: string | null;
    control_plan_ref: string | null;
    retention_period: string | null;
    standards: StandardCode[];
    sampling: QASamplingConfig;
    record_fields: QARecordFields;
    change_summary: string | null;
    compliance_score: number;
    sections: Array<{
        section_id?: number;
        section_title: string;
        sequence_order: number;
        parameters: Array<{
            parameter_id?: number;
            test_name: string;
            specification: string;
            measurement_method: string | null;
            defect_class: DefectClass;
            check_kind: CheckKind;
            special_characteristic: SpecialCharacteristic | null;
            control_tag: ControlTag | null;
            reaction_plan: string | null;
            min_value: number | null;
            max_value: number | null;
            uom_id: number | null;
            sequence_order: number;
        }>;
    }>;
}
