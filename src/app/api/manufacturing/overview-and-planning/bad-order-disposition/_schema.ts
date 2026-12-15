import { z } from "zod";

export const sourceTypeSchema = z.enum(["PURCHASE_ORDER", "JOB_ORDER", "SALES_RETURN"]);

export const queueQuerySchema = z.object({
    search: z.string().trim().max(120).optional(),
    sourceType: sourceTypeSchema.optional(),
    productId: z.coerce.number().int().positive().optional(),
    branchId: z.coerce.number().int().positive().optional(),
    status: z.enum(["all", "Pending", "Partial", "Completed"]).optional(),
    dateFrom: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
    dateTo: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
});

export const commitDispositionSchema = z
    .object({
        sourceType: sourceTypeSchema,
        sourceReferenceId: z.coerce.number().int().positive(),
        sourceDetailId: z.coerce.number().int().positive(),
        action: z.enum(["REWORK", "REJECT", "APPROVE"]),
        quantity: z.coerce.number().positive("Disposition quantity must be greater than 0."),
        reworkRouteIds: z.array(z.coerce.number().int().positive()).optional().default([]),
        targetBranchId: z.coerce.number().int().positive().nullable().optional(),
        targetMmLotId: z.coerce.number().int().positive().nullable().optional(),
        targetBatchNo: z.string().trim().max(255).nullable().optional(),
        targetManufacturingDate: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .nullable()
            .optional(),
        targetExpiryDate: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .nullable()
            .optional(),
        allocations: z
            .array(
                z.object({
                    targetMmLotId: z.coerce.number().int().positive().nullable().optional(),
                    quantity: z.coerce.number().positive("Allocation quantity must be > 0."),
                    targetBatchNo: z.string().trim().max(255).nullable().optional(),
                    targetManufacturingDate: z
                        .string()
                        .regex(/^\d{4}-\d{2}-\d{2}$/)
                        .nullable()
                        .optional(),
                    targetExpiryDate: z
                        .string()
                        .regex(/^\d{4}-\d{2}-\d{2}$/)
                        .nullable()
                        .optional(),
                })
            )
            .optional(),
        rejectionReasonId: z.coerce.number().int().positive().nullable().optional(),
        remarks: z.string().trim().max(2000).optional(),
        idempotencyKey: z.string().trim().min(8).max(120).optional(),
    })
    .superRefine((data, ctx) => {
        if (data.action === "REWORK" && (!data.reworkRouteIds || data.reworkRouteIds.length === 0)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["reworkRouteIds"],
                message: "Select at least one product-aligned route for Rework.",
            });
        }
        if (data.action === "REJECT") {
            if (!data.rejectionReasonId) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["rejectionReasonId"],
                    message: "A rejection reason is required when moving to Bad Order.",
                });
            }
            if (!data.remarks || data.remarks.trim().length === 0) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["remarks"],
                    message: "Remarks are required when moving to Bad Order.",
                });
            }
        }
        if (data.action === "APPROVE" && !data.targetBranchId) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["targetBranchId"],
                message: "Select a target Good / Finished Goods branch.",
            });
        }
    });

export type CommitDispositionInput = z.infer<typeof commitDispositionSchema>;
