import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { quarantineService } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.service";
import {
  addAttachmentSchema,
  approvalDecisionSchema,
  executePostingSchema,
  expandRelatedLotsSchema,
  postHoldSchema,
  recordInspectionSchema,
  reopenCaseSchema,
  submitDispositionSchema,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function resolveActorUserId(): Promise<number> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("vos_mm_access_token")?.value;
    if (!token) return 1;
    const parts = token.split(".");
    if (parts.length < 2) return 1;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as Record<string, unknown>;
    const rawId = payload.user_id ?? payload.userId ?? payload.id ?? payload.sub;
    const num = Number(rawId);
    return Number.isFinite(num) && num > 0 ? num : 1;
  } catch {
    return 1;
  }
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const caseId = Number(id);
    if (!Number.isFinite(caseId) || caseId <= 0) {
      return NextResponse.json({ error: "Invalid case ID." }, { status: 400 });
    }

    const detail = await quarantineService.getCaseDetail(caseId);
    if (!detail) {
      return NextResponse.json({ error: "Quarantine case not found." }, { status: 404 });
    }
    return NextResponse.json({ data: detail });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load case detail.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const caseId = Number(id);
    if (!Number.isFinite(caseId) || caseId <= 0) {
      return NextResponse.json({ error: "Invalid case ID." }, { status: 400 });
    }

    const action = req.nextUrl.searchParams.get("action") ?? "";
    const body = await req.json();
    const actorId = await resolveActorUserId();

    switch (action) {
      case "post_hold": {
        const parsed = postHoldSchema.safeParse(body);
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "Invalid hold payload." },
            { status: 400 }
          );
        }
        const data = await quarantineService.postHold(caseId, parsed.data, actorId);
        return NextResponse.json({ data });
      }

      case "record_inspection": {
        const parsed = recordInspectionSchema.safeParse(body);
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "Invalid inspection payload." },
            { status: 400 }
          );
        }
        const data = await quarantineService.recordInspection(caseId, parsed.data, actorId);
        return NextResponse.json({ data });
      }

      case "submit_disposition": {
        const parsed = submitDispositionSchema.safeParse(body);
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "Invalid disposition payload." },
            { status: 400 }
          );
        }
        const data = await quarantineService.submitDisposition(caseId, parsed.data, actorId);
        return NextResponse.json({ data });
      }

      case "decide_approval": {
        const parsed = approvalDecisionSchema.safeParse(body);
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "Invalid approval payload." },
            { status: 400 }
          );
        }
        const data = await quarantineService.decideApproval(caseId, parsed.data, actorId);
        return NextResponse.json({ data });
      }

      case "execute_posting": {
        const parsed = executePostingSchema.safeParse(body);
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "Invalid execution payload." },
            { status: 400 }
          );
        }
        const data = await quarantineService.executePosting(caseId, parsed.data, actorId);
        return NextResponse.json({ data });
      }

      case "reopen_case": {
        const parsed = reopenCaseSchema.safeParse(body);
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "Invalid reopen payload." },
            { status: 400 }
          );
        }
        const data = await quarantineService.reopenCase(caseId, parsed.data, actorId);
        return NextResponse.json({ data });
      }

      case "expand_related_lots": {
        const parsed = expandRelatedLotsSchema.safeParse(body);
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "Invalid related lots payload." },
            { status: 400 }
          );
        }
        const data = await quarantineService.expandRelatedLots(caseId, parsed.data);
        return NextResponse.json({ data });
      }

      case "add_attachment": {
        const parsed = addAttachmentSchema.safeParse(body);
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "Invalid attachment payload." },
            { status: 400 }
          );
        }
        const data = await quarantineService.addAttachment(caseId, parsed.data, actorId);
        return NextResponse.json({ data });
      }

      default:
        return NextResponse.json(
          { error: `Unsupported action "${action}".` },
          { status: 400 }
        );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update quarantine case.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const caseId = Number(id);
    if (!Number.isFinite(caseId) || caseId <= 0) {
      return NextResponse.json({ error: "Invalid case ID." }, { status: 400 });
    }

    const actorId = await resolveActorUserId();
    const data = await quarantineService.cancelDraft(caseId, actorId);
    return NextResponse.json({ data });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to cancel draft case.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
