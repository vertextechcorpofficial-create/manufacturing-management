import { z } from "zod";

export const registerPartSchema = z.object({
    itemCode: z.string().trim().max(64).optional().default(""),
    mfrPartNo: z.string().trim().max(120).optional().default(""),
    name: z.string().trim().min(1, "Part name is required").max(255),
    category: z.string().trim().min(1, "Category is required").max(64),
    unit: z.string().trim().min(1, "Unit is required").max(32).default("pc"),
    unitCost: z.coerce.number().min(0, "Unit cost must be 0 or more"),
    openingStock: z.coerce.number().int().min(0, "Opening stock must be 0 or more").default(0),
    maintainingLevel: z.coerce.number().int().min(0, "Maintaining level must be 0 or more"),
    storageLocation: z.string().trim().max(120).optional().default(""),
    supplierName: z.string().trim().max(160).optional().default(""),
    isGeneralUse: z.boolean().default(false),
    machineIds: z.array(z.coerce.number().int().positive()).optional().default([]),
    notes: z.string().trim().max(2000).optional().default(""),
});

export const editPartSchema = z.object({
    action: z.literal("edit"),
    mfrPartNo: z.string().trim().max(120).optional().default(""),
    name: z.string().trim().min(1, "Part name is required").max(255),
    category: z.string().trim().min(1, "Category is required").max(64),
    unit: z.string().trim().min(1, "Unit is required").max(32),
    unitCost: z.coerce.number().min(0, "Unit cost must be 0 or more"),
    maintainingLevel: z.coerce.number().int().min(0, "Maintaining level must be 0 or more"),
    storageLocation: z.string().trim().max(120).optional().default(""),
    supplierName: z.string().trim().max(160).optional().default(""),
    isGeneralUse: z.boolean().default(false),
    machineIds: z.array(z.coerce.number().int().positive()).optional().default([]),
    notes: z.string().trim().max(2000).optional().default(""),
});

export const adjustCountSchema = z.object({
    action: z.literal("adjust"),
    countedQty: z.coerce.number().int().min(0, "Counted quantity must be 0 or more"),
    reason: z.string().trim().min(1, "Reason is required").max(120),
    note: z.string().trim().max(1000).optional().default(""),
});

export const partPatchSchema = z.discriminatedUnion("action", [
    editPartSchema,
    adjustCountSchema,
]);

export const prLineInputSchema = z.object({
    partId: z.coerce.number().int().positive(),
    particular: z.string().trim().min(1, "Particular is required").max(255),
    qty: z.coerce.number().int().min(1, "Quantity must be at least 1"),
    unitCost: z.coerce.number().min(0, "Unit cost must be 0 or more"),
});

export const prAdjustmentInputSchema = z.object({
    type: z.enum(["fee", "disc", "voucher", "charge", "deduct"]),
    label: z.string().trim().min(1, "Label is required").max(120),
    amount: z.coerce.number().positive("Amount must be greater than 0"),
    sign: z.union([z.literal(1), z.literal(-1)]),
});

export const prSignatoriesSchema = z.object({
    req: z.object({
        name: z.string().trim().max(120),
        pos: z.string().trim().min(1, "Requester position is required").max(120),
    }),
    ver: z.object({
        name: z.string().trim().max(120).default(""),
        pos: z.string().trim().max(120).default(""),
    }),
    note: z.object({
        name: z.string().trim().max(120).default(""),
        pos: z.string().trim().max(120).default(""),
    }),
});

export const prAttachmentSchema = z.object({
    directusFileId: z.string().trim().min(1).max(64),
    fileName: z.string().trim().max(255).default("Attachment"),
});

export const createPurchaseRequestSchema = z.object({
    requestNo: z
        .string()
        .trim()
        .min(1, "Request No. is required")
        .max(64)
        .regex(/^[A-Za-z0-9][A-Za-z0-9\-/_.]*$/, "Only letters, numbers and - / _ . allowed"),
    supplierName: z.string().trim().min(1, "Supplier is required").max(160),
    subtitle: z.string().trim().max(160).optional().default("MAINTENANCE SPARE PARTS"),
    requestDate: z.string().trim().min(10, "Request date is required"),
    requestingDept: z.string().trim().min(1, "Requesting department is required").max(120),
    sourceType: z.enum(["Local", "Imported", "Online"]).default("Local"),
    poRefNo: z.string().trim().max(64).optional().default(""),
    plannedPurchaseDate: z.string().trim().min(10, "Planned purchase date is required"),
    targetDeliveryDate: z.string().trim().min(10, "Target delivery date is required"),
    neededByDate: z.string().trim().min(10, "Required / need date is required"),
    urgency: z.enum(["Normal", "Urgent", "Critical"]).default("Normal"),
    paymentTerms: z.string().trim().min(1, "Payment terms are required").max(120),
    justification: z.string().trim().min(1, "Justification is required").max(4000),
    lines: z.array(prLineInputSchema).min(1, "Add at least one item"),
    adjustments: z.array(prAdjustmentInputSchema).optional().default([]),
    signatories: prSignatoriesSchema,
    attachments: z.array(prAttachmentSchema).optional().default([]),
});

export const editPurchaseRequestSchema = createPurchaseRequestSchema.extend({
    action: z.literal("edit"),
});

export const cancelPurchaseRequestSchema = z.object({
    action: z.literal("cancel"),
    reason: z.string().trim().min(1, "Cancellation reason is required").max(1000),
});

export const purchaseRequestPatchSchema = z.discriminatedUnion("action", [
    editPurchaseRequestSchema,
    cancelPurchaseRequestSchema,
]);

export const receiveDeliverySchema = z.object({
    supplierName: z.string().trim().min(1, "Supplier is required").max(160),
    drNo: z.string().trim().min(1, "Delivery receipt (DR) no. is required").max(120),
    poNo: z.string().trim().max(120).optional().default(""),
    purchaseRequestId: z.coerce.number().int().positive().nullable().optional().default(null),
    receivedDate: z.string().trim().min(10, "Date received is required"),
    updateRegisterCost: z.boolean().default(true),
    note: z.string().trim().max(2000).optional().default(""),
    lines: z
        .array(
            z.object({
                partId: z.coerce.number().int().positive(),
                qty: z.coerce.number().int().min(1, "Quantity must be at least 1"),
                unitCost: z.coerce.number().min(0, "Unit cost must be 0 or more"),
            })
        )
        .min(1, "Add at least one item"),
});

export const issueCustodySchema = z.object({
    action: z.literal("issue"),
    technicianId: z.coerce.number().int().positive().nullable().optional().default(null),
    technicianName: z.string().trim().min(1, "Technician is required").max(120),
    purpose: z.enum(["ticket", "pm", "standby"]),
    ticketId: z.coerce.number().int().positive().nullable().optional().default(null),
    refCode: z.string().trim().max(64).optional().default(""),
    note: z.string().trim().max(1000).optional().default(""),
    lines: z
        .array(
            z.object({
                partId: z.coerce.number().int().positive(),
                qty: z.coerce.number().int().min(1, "Quantity must be at least 1"),
            })
        )
        .min(1, "Add at least one part"),
});

export const returnCustodySchema = z.object({
    action: z.literal("return"),
    technicianName: z.string().trim().min(1, "Technician is required").max(120),
    note: z.string().trim().max(1000).optional().default(""),
    lines: z
        .array(
            z.object({
                partId: z.coerce.number().int().positive(),
                qty: z.coerce.number().int().min(1, "Quantity must be at least 1"),
            })
        )
        .min(1, "Enter at least one quantity to return"),
});

export const custodyActionSchema = z.discriminatedUnion("action", [
    issueCustodySchema,
    returnCustodySchema,
]);

export type RegisterPartInput = z.input<typeof registerPartSchema>;
export type RegisterPartPayload = z.infer<typeof registerPartSchema>;
export type PartPatchInput = z.input<typeof partPatchSchema>;
export type PartPatchPayload = z.infer<typeof partPatchSchema>;
export type CreatePurchaseRequestInput = z.input<typeof createPurchaseRequestSchema>;
export type CreatePurchaseRequestPayload = z.infer<typeof createPurchaseRequestSchema>;
export type PurchaseRequestPatchInput = z.input<typeof purchaseRequestPatchSchema>;
export type PurchaseRequestPatchPayload = z.infer<typeof purchaseRequestPatchSchema>;
export type ReceiveDeliveryInput = z.input<typeof receiveDeliverySchema>;
export type ReceiveDeliveryPayload = z.infer<typeof receiveDeliverySchema>;
export type CustodyActionInput = z.input<typeof custodyActionSchema>;
export type CustodyActionPayload = z.infer<typeof custodyActionSchema>;
