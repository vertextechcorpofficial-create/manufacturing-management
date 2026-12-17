import { z } from "zod";
import {
    PROBLEM_CATEGORIES,
    ROOT_CAUSES,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.constants";

export const mediaAttachmentSchema = z.object({
    directusFileId: z.string().trim().min(1, "File ID is required").max(64),
    mediaType: z.enum(["image", "video"]),
    fileName: z.string().trim().max(255).optional().default(""),
});

export const createTicketSchema = z.object({
    assetId: z.coerce.number().int().positive("Select a machine"),
    category: z.string().trim().min(1, "Select a problem type").max(64),
    severity: z.enum(["Critical", "Major", "Minor"]),
    description: z.string().trim().min(1, "Describe what happened").max(5000),
    productionStopped: z.boolean().default(true),
    media: z.array(mediaAttachmentSchema).max(20).optional().default([]),
});

export const ticketStageEnum = z.enum([
    "reported",
    "acknowledged",
    "inrepair",
    "verify",
    "resolved",
]);

export const ticketPartInputSchema = z.object({
    partId: z.coerce.number().int().positive(),
    qty: z.coerce.number().int().min(1),
});

export const saveDraftActionSchema = z.object({
    action: z.literal("save_draft"),
    technicianId: z.number().int().positive().nullable().optional(),
    technicianName: z.string().trim().max(120).nullable().optional(),
    rootCause: z.string().trim().max(120).nullable().optional(),
    rootCauseDetails: z.string().trim().max(5000).nullable().optional(),
    actionTaken: z.string().trim().max(5000).nullable().optional(),
    remarkText: z.string().trim().max(5000).optional().default(""),
    remarkMedia: z.array(mediaAttachmentSchema).max(20).optional().default([]),
    parts: z.array(ticketPartInputSchema).optional(),
});

export const transitionActionSchema = z.object({
    action: z.literal("transition"),
    targetStage: ticketStageEnum,
    technicianId: z.number().int().positive().nullable().optional(),
    technicianName: z.string().trim().max(120).nullable().optional(),
    rootCause: z.string().trim().max(120).nullable().optional(),
    rootCauseDetails: z.string().trim().max(5000).nullable().optional(),
    actionTaken: z.string().trim().max(5000).nullable().optional(),
    remarkText: z.string().trim().max(5000).optional().default(""),
    remarkMedia: z.array(mediaAttachmentSchema).max(20).optional().default([]),
    parts: z.array(ticketPartInputSchema).optional(),
});

export const notFixedActionSchema = z.object({
    action: z.literal("not_fixed"),
    reason: z.string().trim().min(1, "Enter what is still wrong").max(2000),
    technicianId: z.number().int().positive().nullable().optional(),
    technicianName: z.string().trim().max(120).nullable().optional(),
    remarkText: z.string().trim().max(5000).optional().default(""),
    remarkMedia: z.array(mediaAttachmentSchema).max(20).optional().default([]),
});

export const reopenActionSchema = z.object({
    action: z.literal("reopen"),
    reason: z.string().trim().max(2000).optional().default("Reopened after closing"),
});

export const addDetailsActionSchema = z.object({
    action: z.literal("add_details"),
    description: z.string().trim().min(1, "Describe what happened").max(5000),
    severity: z.enum(["Critical", "Major", "Minor"]).optional(),
    media: z.array(mediaAttachmentSchema).max(20).optional().default([]),
});

export const ticketPatchSchema = z.discriminatedUnion("action", [
    saveDraftActionSchema,
    transitionActionSchema,
    notFixedActionSchema,
    reopenActionSchema,
    addDetailsActionSchema,
]);

export type CreateTicketInput = z.input<typeof createTicketSchema>;
export type CreateTicketPayload = z.infer<typeof createTicketSchema>;
export type TicketPatchInput = z.input<typeof ticketPatchSchema>;
export type TicketPatchPayload = z.infer<typeof ticketPatchSchema>;

export function isKnownCategory(val: string): boolean {
    return (PROBLEM_CATEGORIES as readonly string[]).includes(val);
}

export function isKnownRootCause(val: string): boolean {
    return (ROOT_CAUSES as readonly string[]).includes(val);
}
