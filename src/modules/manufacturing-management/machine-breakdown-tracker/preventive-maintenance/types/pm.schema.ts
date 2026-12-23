import { z } from "zod";
import { mediaAttachmentSchema } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.schema";

const ymdSchema = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

export const pmChecklistGroupSchema = z.object({
    name: z.string().trim().max(100),
    items: z.array(z.string().trim().min(1)).min(1, "Each checklist needs at least one check"),
});

export const pmPlannedPartSchema = z.object({
    partId: z.number().int().positive(),
    qty: z.number().int().positive(),
});

export const createPmRegistrationSchema = z
    .object({
        assetId: z.number().int().positive(),
        title: z.string().trim().min(2, "Maintenance task title is required").max(255),
        mode: z.enum(["count", "interval", "usage", "specific_days"]),
        timesPerPeriod: z.number().int().positive().nullable().optional(),
        periodUnit: z.enum(["week", "month", "year"]).nullable().optional(),
        everyN: z.number().int().positive().nullable().optional(),
        intervalUnit: z.enum(["days", "weeks", "months", "years"]).nullable().optional(),
        specificDays: z.array(z.number().int().min(1).max(31)).nullable().optional(),
        maxDaysPerCycle: z.number().int().min(1).max(31).nullable().optional(),
        clampToMonthEnd: z.boolean().default(true),
        usageEvery: z.number().int().positive().nullable().optional(),
        meterUnit: z.string().trim().max(32).nullable().optional(),
        meterBaseline: z.number().int().nonnegative().nullable().optional(),
        meterPerDay: z.number().positive().nullable().optional(),
        defaultTechId: z.number().int().positive().nullable().optional(),
        defaultTechName: z.string().trim().max(120).nullable().optional(),
        estMinutes: z.number().int().positive().max(24 * 60),
        lateBasis: z.enum(["fixed", "shift"]).default("fixed"),
        checklists: z.array(pmChecklistGroupSchema).min(1, "Add at least one checklist item"),
        plannedParts: z.array(pmPlannedPartSchema).default([]),
        notes: z.string().trim().max(4000).default(""),
        effFrom: ymdSchema,
        reason: z.string().trim().max(2000).default("Initial registration"),
    })
    .superRefine((data, ctx) => {
        if (data.mode === "count" && (!data.timesPerPeriod || !data.periodUnit)) {
            ctx.addIssue({
                code: "custom",
                message: "Specify times per period and period unit.",
                path: ["timesPerPeriod"],
            });
        }
        if (data.mode === "interval" && (!data.everyN || !data.intervalUnit)) {
            ctx.addIssue({
                code: "custom",
                message: "Specify interval value and unit.",
                path: ["everyN"],
            });
        }
        if (data.mode === "usage" && (!data.usageEvery || !data.meterUnit)) {
            ctx.addIssue({
                code: "custom",
                message: "Specify counter interval and unit.",
                path: ["usageEvery"],
            });
        }
        if (data.mode === "specific_days") {
            const days = data.specificDays ?? [];
            if (days.length === 0) {
                ctx.addIssue({
                    code: "custom",
                    message: "Select at least one calendar day for Specific days mode.",
                    path: ["specificDays"],
                });
            }
            const maxDays = data.maxDaysPerCycle ?? 2;
            if (days.length > maxDays) {
                ctx.addIssue({
                    code: "custom",
                    message: `Selected days (${days.length}) exceed max days per cycle (${maxDays}).`,
                    path: ["specificDays"],
                });
            }
        }
        if (data.checklists.length > 1) {
            const seen = new Set<string>();
            for (const g of data.checklists) {
                const nm = g.name.trim();
                if (!nm) {
                    ctx.addIssue({
                        code: "custom",
                        message: "When using multiple checklists, every checklist needs a name.",
                        path: ["checklists"],
                    });
                } else {
                    const key = nm.toLowerCase();
                    if (seen.has(key)) {
                        ctx.addIssue({
                            code: "custom",
                            message: `Duplicate checklist name "${nm}".`,
                            path: ["checklists"],
                        });
                    }
                    seen.add(key);
                }
            }
        }
        for (const g of data.checklists) {
            const seenItems = new Set<string>();
            for (const item of g.items) {
                const key = item.trim().toLowerCase();
                if (seenItems.has(key)) {
                    ctx.addIssue({
                        code: "custom",
                        message: `Duplicate check "${item}" in checklist "${g.name || "General"}".`,
                        path: ["checklists"],
                    });
                }
                seenItems.add(key);
            }
        }
    });

export const revisePmRegistrationSchema = z.object({
    action: z.literal("revise"),
    title: z.string().trim().min(2).max(255),
    mode: z.enum(["count", "interval", "usage", "specific_days"]),
    timesPerPeriod: z.number().int().positive().nullable().optional(),
    periodUnit: z.enum(["week", "month", "year"]).nullable().optional(),
    everyN: z.number().int().positive().nullable().optional(),
    intervalUnit: z.enum(["days", "weeks", "months", "years"]).nullable().optional(),
    specificDays: z.array(z.number().int().min(1).max(31)).nullable().optional(),
    maxDaysPerCycle: z.number().int().min(1).max(31).nullable().optional(),
    clampToMonthEnd: z.boolean().default(true),
    usageEvery: z.number().int().positive().nullable().optional(),
    meterUnit: z.string().trim().max(32).nullable().optional(),
    meterBaseline: z.number().int().nonnegative().nullable().optional(),
    meterPerDay: z.number().positive().nullable().optional(),
    defaultTechId: z.number().int().positive().nullable().optional(),
    defaultTechName: z.string().trim().max(120).nullable().optional(),
    estMinutes: z.number().int().positive().max(24 * 60),
    lateBasis: z.enum(["fixed", "shift"]).default("fixed"),
    checklists: z.array(pmChecklistGroupSchema).min(1),
    plannedParts: z.array(pmPlannedPartSchema).default([]),
    notes: z.string().trim().max(4000).default(""),
    effFrom: ymdSchema,
    reason: z.string().trim().min(3, "Reason for change is required").max(2000),
});

export const endPmRegistrationSchema = z.object({
    action: z.literal("end"),
    endDate: ymdSchema,
    endReason: z.string().trim().min(3, "Reason for ending PM is required").max(2000),
});

export const pmRegistrationPatchSchema = z.discriminatedUnion("action", [
    revisePmRegistrationSchema,
    endPmRegistrationSchema,
]);

export const pmChecklistResultSchema = z.object({
    checklist: z.string().trim().min(1),
    item: z.string().trim().min(1),
    ok: z.boolean(),
    note: z.string().trim().max(1000).default(""),
    extra: z.boolean().optional(),
});

export const pmOccurrencePatchSchema = z.discriminatedUnion("action", [
    z.object({
        action: z.literal("start"),
    }),
    z.object({
        action: z.literal("move"),
        newDueDate: ymdSchema,
        reason: z.string().trim().min(3, "Reason for moving date is required").max(1000),
    }),
    z.object({
        action: z.literal("reassign"),
        techId: z.number().int().positive().nullable().optional(),
        techName: z.string().trim().max(120).nullable(),
    }),
    z.object({
        action: z.literal("skip"),
        reason: z.string().trim().min(3, "Reason for skipping PM is required").max(1000),
    }),
    z.object({
        action: z.literal("complete"),
        actualMinutes: z.number().int().positive().max(24 * 60),
        completionMeter: z.number().int().nonnegative().nullable().optional(),
        checklistResults: z.array(pmChecklistResultSchema).min(1),
        partsUsed: z.array(pmPlannedPartSchema).default([]),
        remark: z.string().trim().max(4000).default(""),
        media: z.array(mediaAttachmentSchema).default([]),
        createFollowUpTicket: z.boolean().default(false),
    }),
]);

export const createPmHolidaySchema = z.object({
    date: ymdSchema,
    name: z.string().trim().min(2, "Holiday name is required").max(160),
    type: z.enum(["regular", "special", "company"]).default("company"),
});

export type CreatePmRegistrationInput = z.input<typeof createPmRegistrationSchema>;
export type CreatePmRegistrationPayload = z.infer<typeof createPmRegistrationSchema>;
export type PmRegistrationPatchInput = z.input<typeof pmRegistrationPatchSchema>;
export type PmRegistrationPatchPayload = z.infer<typeof pmRegistrationPatchSchema>;
export type PmOccurrencePatchInput = z.input<typeof pmOccurrencePatchSchema>;
export type PmOccurrencePatchPayload = z.infer<typeof pmOccurrencePatchSchema>;
export type CreatePmHolidayInput = z.input<typeof createPmHolidaySchema>;
export type CreatePmHolidayPayload = z.infer<typeof createPmHolidaySchema>;
