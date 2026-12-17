export type SparePartMovementType = "in" | "out" | "memo";

export type SparePartMovementKind =
    | "opening"
    | "received"
    | "used"
    | "returned"
    | "adjust"
    | "issued"
    | "custret";

export type PurchaseRequestStatus = "open" | "partial" | "received" | "cancelled";

export type PurchaseRequestSource = "Local" | "Imported" | "Online";

export type PurchaseRequestUrgency = "Normal" | "Urgent" | "Critical";

export type CustodyPurpose = "ticket" | "pm" | "standby";

export type SparePartsSubTab = "list" | "order" | "rcv" | "custody" | "tech";

export interface SparePart {
    id: number;
    itemCode: string;
    mfrPartNo: string;
    name: string;
    category: string;
    unit: string;
    unitCost: number;
    storeroomQty: number;
    maintainingLevel: number;
    storageLocation: string;
    supplierName: string;
    isGeneralUse: boolean;
    machineIds: number[];
    notes: string;
    createdById: number | null;
    createdByName: string;
    createdAt: string;
    updatedAt: string;
}

export interface SparePartCustody {
    id: number;
    partId: number;
    technicianId: number | null;
    technicianName: string;
    qty: number;
    lastIssuedAt: string | null;
    updatedAt: string;
}

export interface SparePartMovement {
    id: number;
    partId: number;
    movementType: SparePartMovementType;
    movementKind: SparePartMovementKind;
    qty: number;
    unitCost: number | null;
    refCode: string;
    ticketId: number | null;
    assetId: number | null;
    fromCustody: boolean;
    actorName: string;
    issuedByName: string | null;
    note: string;
    movedAt: string;
}

export interface TicketPartUsage {
    partId: number;
    itemCode: string;
    partName: string;
    unit: string;
    qty: number;
    unitCost: number;
}

export interface PurchaseRequestLine {
    partId: number;
    itemCode: string;
    particular: string;
    unit: string;
    qty: number;
    unitCost: number;
    receivedQty: number;
}

export interface PurchaseRequestAdjustment {
    type: "fee" | "disc" | "voucher" | "charge" | "deduct";
    label: string;
    amount: number;
    sign: 1 | -1;
}

export interface PurchaseRequestSignatory {
    name: string;
    pos: string;
}

export interface PurchaseRequestSignatories {
    req: PurchaseRequestSignatory;
    ver: PurchaseRequestSignatory;
    note: PurchaseRequestSignatory;
}

export interface PurchaseRequestAttachment {
    directusFileId: string;
    fileName: string;
}

export interface PurchaseRequestLog {
    at: string;
    text: string;
}

export interface PurchaseRequest {
    id: number;
    requestNo: string;
    status: PurchaseRequestStatus;
    supplierName: string;
    subtitle: string;
    requestDate: string; // YYYY-MM-DD
    requestingDept: string;
    sourceType: PurchaseRequestSource;
    poRefNo: string;
    plannedPurchaseDate: string;
    targetDeliveryDate: string;
    neededByDate: string;
    urgency: PurchaseRequestUrgency;
    paymentTerms: string;
    justification: string;
    lines: PurchaseRequestLine[];
    adjustments: PurchaseRequestAdjustment[];
    signatories: PurchaseRequestSignatories;
    attachments: PurchaseRequestAttachment[];
    logs: PurchaseRequestLog[];
    requestedById: number | null;
    requestedByName: string;
    createdAt: string;
    updatedAt: string;
}

export interface ReceiptLine {
    partId: number;
    itemCode: string;
    partName: string;
    unit: string;
    qty: number;
    unitCost: number;
}

export interface SparePartReceipt {
    id: number;
    receiptNo: string;
    supplierName: string;
    drNo: string;
    poNo: string;
    purchaseRequestId: number | null;
    receivedDate: string;
    receivedById: number | null;
    receivedByName: string;
    lines: ReceiptLine[];
    note: string;
    createdAt: string;
}

export interface CustodyDocLine {
    partId: number;
    itemCode: string;
    partName: string;
    unit: string;
    qty: number;
}

export interface SparePartCustodyDoc {
    id: number;
    docNo: string;
    docType: "issue" | "return";
    technicianId: number | null;
    technicianName: string;
    purpose: CustodyPurpose | null;
    refCode: string;
    ticketId: number | null;
    lines: CustodyDocLine[];
    note: string;
    actorId: number | null;
    actorName: string;
    createdAt: string;
}

export interface SparePartsSnapshot {
    parts: SparePart[];
    custody: SparePartCustody[];
    movements: SparePartMovement[];
    purchaseRequests: PurchaseRequest[];
    receipts: SparePartReceipt[];
    custodyDocs: SparePartCustodyDoc[];
    suppliers: string[];
}
