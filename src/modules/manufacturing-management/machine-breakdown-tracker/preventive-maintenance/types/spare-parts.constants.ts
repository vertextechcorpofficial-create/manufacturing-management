import { API_BASE } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.constants";
import type {
    CustodyPurpose,
    PurchaseRequestStatus,
    SparePartMovementKind,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";

export const PART_CATEGORIES = [
    "Bearings",
    "Seals & gaskets",
    "Hydraulics",
    "Pneumatics",
    "Electrical",
    "Sensors",
    "Belts & drives",
    "Tooling",
    "Lubricants",
    "Heating",
    "Other",
] as const;

export const PART_UNITS = [
    "pc",
    "set",
    "L",
    "m",
    "kg",
    "cartridge",
    "roll",
] as const;

export const CATEGORY_PREFIX: Record<string, string> = {
    Bearings: "BRG",
    "Seals & gaskets": "SEL",
    Hydraulics: "HYD",
    Pneumatics: "PNE",
    Electrical: "ELE",
    Sensors: "SNS",
    "Belts & drives": "BLT",
    Tooling: "TLG",
    Lubricants: "LUB",
    Heating: "HTG",
    Other: "OTH",
};

export const ADJUST_REASONS = [
    "Miscount / correction",
    "Damaged",
    "Lost / missing",
    "Expired",
    "Found extra",
    "Other",
] as const;

export const MOVEMENT_KIND_LABEL: Record<SparePartMovementKind, string> = {
    opening: "Opening balance",
    received: "Received",
    used: "Used",
    returned: "Returned from ticket",
    adjust: "Count adjustment",
    issued: "Issued to technician",
    custret: "Returned by technician",
};

export const PR_STATUS_CONFIG: Record<
    PurchaseRequestStatus,
    { label: string; badgeClass: string }
> = {
    open: { label: "Requested", badgeClass: "bg-sky-100 text-sky-800" },
    partial: { label: "Partially received", badgeClass: "bg-amber-100 text-amber-800" },
    received: { label: "Received", badgeClass: "bg-emerald-100 text-emerald-800" },
    cancelled: { label: "Cancelled", badgeClass: "bg-slate-200 text-slate-600" },
};

export const PR_SOURCES = ["Local", "Imported", "Online"] as const;
export const PR_URGENCIES = ["Normal", "Urgent", "Critical"] as const;
export const PR_PAYMENT_TERMS = [
    "Cash on Delivery",
    "Cash",
    "Bank transfer",
    "Credit card",
    "15 days",
    "30 days",
    "60 days",
] as const;

export const PR_ADJUSTMENT_TYPES: Record<
    "fee" | "disc" | "voucher" | "charge" | "deduct",
    { label: string; sign: 1 | -1 }
> = {
    fee: { label: "Shipping Fee", sign: 1 },
    disc: { label: "Shipping Discount", sign: -1 },
    voucher: { label: "Voucher", sign: -1 },
    charge: { label: "Other charge", sign: 1 },
    deduct: { label: "Other deduction", sign: -1 },
};

export const CUSTODY_PURPOSE_LABELS: Record<CustodyPurpose, string> = {
    ticket: "Repair ticket",
    pm: "Preventive maintenance",
    standby: "Stand-by stock (tool kit)",
};

export const SPARE_PARTS_API_BASE = `${API_BASE}/spare-parts`;
