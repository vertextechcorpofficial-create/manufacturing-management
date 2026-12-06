export const EQUIPMENT_STATUSES = [
    "Draft",
    "For Approval",
    "Approved",
    "Active or Available",
    "Assigned or In Use",
    "Under Maintenance",
    "Breakdown",
    "Calibration Hold",
    "Inactive",
    "Decommissioned",
    "Disposed",
] as const;

export type EquipmentStatus = (typeof EQUIPMENT_STATUSES)[number];

export const PRODUCTION_ALLOWED_STATUSES: readonly EquipmentStatus[] = [
    "Active or Available",
    "Assigned or In Use",
];

export const EQUIPMENT_CRITICALITIES = ["Critical", "High", "Medium", "Low"] as const;
export type EquipmentCriticality = (typeof EQUIPMENT_CRITICALITIES)[number];

export const OWNERSHIP_TYPES = [
    "Owned",
    "Leased",
    "Rented",
    "Consigned",
    "Customer-Supplied",
] as const;
export type OwnershipType = (typeof OWNERSHIP_TYPES)[number];

export const EQUIPMENT_DOC_TYPES = [
    "Photo",
    "Manual",
    "Technical Drawing",
    "Calibration Certificate",
    "Permit",
    "Warranty",
    "Inspection Checklist",
    "Service Contract",
    "Safety Document",
] as const;
export type EquipmentDocType = (typeof EQUIPMENT_DOC_TYPES)[number];

export const METER_TYPES = [
    "Hour Meter",
    "Production Counter",
    "Energy Meter",
] as const;
export type MeterType = (typeof METER_TYPES)[number];

export const METER_SOURCES = ["Manual", "Shop Floor", "Maintenance"] as const;
export type MeterSource = (typeof METER_SOURCES)[number];

export const TRANSFER_STATUSES = [
    "Pending",
    "Approved",
    "Acknowledged",
    "Rejected",
    "Cancelled",
] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export const LIFECYCLE_EVENT_TYPES = [
    "Created",
    "Submitted",
    "Approved",
    "Returned",
    "Commissioned",
    "Status Change",
    "Transfer",
    "Overhaul",
    "Calibration Hold",
    "Critical Field Revision",
    "Decommissioned",
    "Disposed",
] as const;
export type LifecycleEventType = (typeof LIFECYCLE_EVENT_TYPES)[number];

export const STATUS_PRODUCTION_USE: Record<
    EquipmentStatus,
    { label: string; allowed: boolean; badgeVariant: "default" | "secondary" | "destructive" | "outline"; colorClass: string }
> = {
    Draft: { label: "Not allowed", allowed: false, badgeVariant: "outline", colorClass: "bg-slate-100 text-slate-700 border-slate-300" },
    "For Approval": { label: "Not allowed", allowed: false, badgeVariant: "secondary", colorClass: "bg-blue-50 text-blue-700 border-blue-200" },
    Approved: { label: "Not allowed", allowed: false, badgeVariant: "secondary", colorClass: "bg-indigo-50 text-indigo-700 border-indigo-200" },
    "Active or Available": { label: "Allowed", allowed: true, badgeVariant: "default", colorClass: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    "Assigned or In Use": { label: "Allowed", allowed: true, badgeVariant: "default", colorClass: "bg-teal-50 text-teal-700 border-teal-200" },
    "Under Maintenance": { label: "Blocked", allowed: false, badgeVariant: "destructive", colorClass: "bg-amber-50 text-amber-800 border-amber-200" },
    Breakdown: { label: "Blocked", allowed: false, badgeVariant: "destructive", colorClass: "bg-rose-50 text-rose-700 border-rose-200" },
    "Calibration Hold": { label: "Blocked for controlled processes", allowed: false, badgeVariant: "destructive", colorClass: "bg-purple-50 text-purple-700 border-purple-200" },
    Inactive: { label: "Blocked", allowed: false, badgeVariant: "outline", colorClass: "bg-zinc-100 text-zinc-600 border-zinc-300" },
    Decommissioned: { label: "Blocked", allowed: false, badgeVariant: "outline", colorClass: "bg-stone-100 text-stone-600 border-stone-300" },
    Disposed: { label: "Blocked and archived", allowed: false, badgeVariant: "outline", colorClass: "bg-neutral-100 text-neutral-500 border-neutral-300" },
};

export const CRITICALITY_BADGE_CLASSES: Record<EquipmentCriticality, string> = {
    Critical: "bg-rose-50 text-rose-700 border-rose-200",
    High: "bg-orange-50 text-orange-700 border-orange-200",
    Medium: "bg-amber-50 text-amber-700 border-amber-200",
    Low: "bg-sky-50 text-sky-700 border-sky-200",
};

export const STATUS_TRANSITIONS: Record<EquipmentStatus, readonly EquipmentStatus[]> = {
    Draft: ["For Approval"],
    "For Approval": ["Approved", "Draft"],
    Approved: ["Active or Available", "Draft"],
    "Active or Available": [
        "Assigned or In Use",
        "Under Maintenance",
        "Breakdown",
        "Calibration Hold",
        "Inactive",
        "Decommissioned",
    ],
    "Assigned or In Use": [
        "Active or Available",
        "Under Maintenance",
        "Breakdown",
        "Calibration Hold",
        "Inactive",
        "Decommissioned",
    ],
    "Under Maintenance": ["Active or Available", "Breakdown", "Inactive", "Decommissioned"],
    Breakdown: ["Under Maintenance", "Active or Available", "Decommissioned"],
    "Calibration Hold": ["Active or Available", "Under Maintenance", "Inactive", "Decommissioned"],
    Inactive: ["Active or Available", "Under Maintenance", "Decommissioned"],
    Decommissioned: ["Disposed"],
    Disposed: [],
};

export const CRITICAL_REVISION_FIELDS = [
    "rated_capacity",
    "actual_capacity",
    "output_per_hour",
    "criticality",
    "ownership_type",
    "acquisition_cost",
    "additional_cap_cost",
    "machine_hour_rate",
    "calibration_required",
    "calibration_frequency_days",
] as const;

export const DEFAULT_EQUIPMENT_CLASSES = [
    {
        code: "PROD-MACH",
        name: "Production Machinery",
        examples: "Mixers, fillers, extruders, ovens, presses, cutters, packers",
        specialTracking: ["capacity", "cycle_time", "compatible_products", "work_center", "downtime"],
    },
    {
        code: "UTILITIES",
        name: "Utilities",
        examples: "Boilers, compressors, generators, chillers, water-treatment systems",
        specialTracking: ["output_rating", "consumption", "service_area", "regulatory_inspection"],
    },
    {
        code: "MAT-HANDLING",
        name: "Material Handling",
        examples: "Forklifts, conveyors, pallet jacks, cranes",
        specialTracking: ["load_capacity", "operator_certification", "inspection_schedule"],
    },
    {
        code: "QA-LAB",
        name: "Quality and Laboratory Equipment",
        examples: "Scales, analyzers, gauges, test instruments",
        specialTracking: ["calibration_interval", "tolerance", "certificates"],
    },
    {
        code: "PACKAGING",
        name: "Packaging Equipment",
        examples: "Labelers, sealers, coding machines, carton erectors",
        specialTracking: ["packaging_formats", "line_compatibility", "speed"],
    },
    {
        code: "SUPPORTING",
        name: "Supporting Equipment",
        examples: "Pumps, motors, tools, auxiliary equipment",
        specialTracking: ["parent_machine", "criticality", "maintenance_class"],
    },
] as const;
