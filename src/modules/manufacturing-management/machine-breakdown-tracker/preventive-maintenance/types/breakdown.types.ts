import type { TicketPartUsage } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";

export type MachineLiveStatus =
    | "running"
    | "down"
    | "degraded"
    | "repair"
    | "verify"
    | "maintenance";

export type TicketSource = "manual" | "sfe";

export type TicketStage =
    | "reported"
    | "acknowledged"
    | "inrepair"
    | "verify"
    | "resolved";

export type TicketSeverity = "Critical" | "Major" | "Minor";

export type MediaType = "image" | "video";

export type BreakdownViewTab = "floor" | "report" | "board" | "parts" | "pm" | "reports";

export interface AuthenticatedActor {
    id: number | null;
    name: string;
    role: string;
}

export interface TechnicianOption {
    userId: number;
    name: string;
    position: string;
}

export interface WorkStationInfo {
    workCenterId: number;
    workCenterName: string;
    assetId: number | null;
    departmentId: number | null;
    capacityPerHour: number;
    overheadCostPerHour: number;
    isActive: boolean;
}

export interface RoutingInfo {
    versionId: number;
    code: string;
    productName: string;
    versionName: string;
    steps: number[]; // ordered work_center_id list
}

export interface MachineItem {
    id: number;
    name: string;
    itemType: string;
    classification: string;
    departmentId: number | null;
    departmentName: string;
    serial: string;
    barcode: string;
    condition: string;
    assetType: string;
    workCenterId: number | null;
    workCenterName: string | null;
    workCenterActive: boolean;
    capacityPerHour: number;
    overheadCostPerHour: number;
    status: MachineLiveStatus;
}

export interface TicketMedia {
    id: number;
    ticketId: number;
    updateId: number | null;
    directusFileId: string;
    mediaType: MediaType;
    fileName: string;
    createdAt: string;
}

export interface TicketUpdate {
    id: number;
    ticketId: number;
    authorId: number | null;
    authorName: string;
    remarkText: string;
    createdAt: string;
    media: TicketMedia[];
}

export interface TicketLog {
    id: number;
    ticketId: number;
    actorName: string;
    message: string;
    createdAt: string;
}

export interface BreakdownTicket {
    id: number;
    ticketNo: string;
    assetId: number;
    workCenterId: number | null;
    source: TicketSource;
    stage: TicketStage;
    category: string;
    severity: TicketSeverity;
    description: string;
    productionStopped: boolean;
    sfeReason: string | null;
    sfeYieldAtHalt: number | null;
    sfeRouteCode: string | null;
    sfeSourceHistoryId: number | null;
    sfeSourceEpisodeId: number | null;
    reportedById: number | null;
    reportedByName: string;
    operatorDetailsBy: string | null;
    technicianId: number | null;
    technicianName: string | null;
    rootCause: string | null;
    rootCauseDetails: string | null;
    actionTaken: string | null;
    verifiedByName: string | null;
    reworkCount: number;
    reportedAt: string;
    acknowledgedAt: string | null;
    repairStartedAt: string | null;
    repairedAt: string | null;
    resolvedAt: string | null;
    createdAt: string;
    updatedAt: string;
    media: TicketMedia[];
    updates: TicketUpdate[];
    logs: TicketLog[];
    parts: TicketPartUsage[];
}

export interface RouteImpact {
    level: 0 | 1 | 2; // 0 = none, 1 = slows, 2 = halts
    routes: RoutingInfo[];
    text: string;
}

export interface EstimatedLoss {
    units: number;
    overheadCost: number;
    workCenterName: string;
    capacityPerHour: number;
    overheadCostPerHour: number;
}

export interface OverdueInfo {
    kind: "ack" | "fix";
    short: string;
    text: string;
}

export interface RepeatInfo {
    previousTicketId: number;
    previousTicketNo: string;
    previousRootCause: string | null;
    previousActionTaken: string | null;
    count: number;
}

export interface TrackerSnapshot {
    machines: MachineItem[];
    workStations: WorkStationInfo[];
    routes: RoutingInfo[];
    tickets: BreakdownTicket[];
    technicians: TechnicianOption[];
    currentUser: AuthenticatedActor;
    lastSyncedAt: string;
}

export interface SfeSyncResult {
    syncedAt: string;
    createdTickets: Array<{ id: number; ticketNo: string; assetName: string }>;
    attachedTickets: Array<{ id: number; ticketNo: string; assetName: string }>;
    closedTickets: Array<{ id: number; ticketNo: string; assetName: string }>;
    message: string;
}

export interface MediaAttachmentInput {
    directusFileId: string;
    mediaType: MediaType;
    fileName?: string;
}
