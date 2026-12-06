export type WarehouseReceiptType = "full" | "partial";

export type WarehouseReceivingStatus = "Approved" | "Partially Received" | "Warehouse Receiving" | "QA Receiving" | "Received";

export interface WarehouseReceiptTypeOption {
    id: number;
    type: string;
    shortcut: string;
    label: string;
    maxLength: number;
    isOfficial?: boolean | null;
    isThermal?: boolean;
}

export interface WarehouseReceivingSupplierOption {
    id: number;
    name: string;
}

export interface WarehouseReceivingLine {
    lineId: number;
    productId: number;
    productName: string;
    productCode: string;
    orderedQuantity: number;
    previouslyReceivedQuantity: number;
    currentReceivedQuantity: number;
    remainingQuantity: number;
    allowableQuantity: number;
    unitPrice: number;
    totalAmount: number;
    isUnlisted?: boolean;
}

export interface WarehouseReceivingUnlistedLine {
    clientId: string;
    receivingLineId?: number;
    productId: number | "";
    productName: string;
    productCode: string;
    uom: string;
    receivedQuantity: string;
    unitPrice: number;
    isUnlisted: true;
}

export interface WarehouseReceivingProductOption {
    productId: number;
    productName: string;
    productCode: string;
    uom: string;
    unitPrice: number;
    supplierLinked: boolean;
}

export interface WarehouseReceivingDraft {
    id: number;
    receiptNumber: string;
    receiptDate: string;
    receiptType: WarehouseReceiptType;
    supplierDocumentTypeId?: number | null;
    supplierDocumentTypeCode?: string | null;
    quantityStatus: "FULL" | "PARTIAL";
    postingStatus: string;
}

export type WarehouseReceiptHistoryStatus = "Current Draft" | "Awaiting QA" | "Posted" | "Legacy";

export interface WarehouseReceivingReceiptHistoryLine {
    lineId: number;
    productId: number;
    productName: string;
    productCode: string;
    receivedQuantity: number;
    isUnlisted?: boolean;
}

export interface WarehouseReceivingReceiptHistory {
    id: number | null;
    receiptNumber: string;
    receiptDate: string | null;
    receiptType: string | null;
    supplierDocumentTypeId?: number | null;
    supplierDocumentTypeCode?: string | null;
    status: WarehouseReceiptHistoryStatus;
    isCurrent: boolean;
    totalReceivedQuantity: number;
    lines: WarehouseReceivingReceiptHistoryLine[];
}

export interface WarehouseReceivingOrder {
    id: number;
    poNumber: string;
    purchaseOrderNumber: string;
    referenceNumber: string | null;
    supplierName: string;
    branch: { id: number; name: string; code: string };
    branchId: number;
    supplierId: number | null;
    status: WarehouseReceivingStatus;
    inventoryStatus: number;
    workflowRevision: number;
    currencyCode: string;
    totalAmount: number;
    totalPhpAmount: number;
    totalForeignAmount: number | null;
    dateApproved: string | null;
    warehouseReceivingAt: string | null;
    warehouseReceivedBy: number | null;
    remarks: string;
    lines: WarehouseReceivingLine[];
    unlistedLines: WarehouseReceivingUnlistedLine[];
    receiptHistory: WarehouseReceivingReceiptHistory[];
    draft: WarehouseReceivingDraft | null;
    pendingQaReceipt: WarehouseReceivingDraft | null;
}

export interface WarehouseReceivingQueueResponse {
    items: WarehouseReceivingOrder[];
    page: number;
    limit: number;
    total: number;
    supplierOptions: WarehouseReceivingSupplierOption[];
    currencyOptions?: string[];
    receiptTypeOptions?: WarehouseReceiptTypeOption[];
}

export interface WarehouseReceivingCommand {
    action: "start" | "save_draft" | "submit_to_qa";
    purchaseOrderId: number;
    workflowRevision: number;
    idempotencyKey?: string;
    receiptNumber?: string;
    receiptType?: WarehouseReceiptType;
    supplierDocumentTypeId?: number | null;
    receiptDate?: string;
    branchId?: number;
    lines?: Array<{
        lineId: number;
        productId: number;
        receivedQuantity: number;
    }>;
    unlistedLines?: Array<{
        productId: number;
        receivedQuantity: number;
        reason?: string | null;
    }>;
}
