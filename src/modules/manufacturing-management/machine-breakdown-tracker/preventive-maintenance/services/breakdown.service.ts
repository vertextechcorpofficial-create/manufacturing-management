import { ensureConfiguredTimeZone, normalizeDbTimestamp, toDbDateTime } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/timezone";
import {
    BOARD_COLUMNS,
    SEVERITY_CONFIG,
    STAGE_INDEX,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.constants";
import type {
    CreateTicketPayload,
    TicketPatchPayload,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.schema";
import type {
    AuthenticatedActor,
    BreakdownTicket,
    MachineItem,
    MediaAttachmentInput,
    MediaType,
    RoutingInfo,
    SfeSyncResult,
    TechnicianOption,
    TicketLog,
    TicketMedia,
    TicketSeverity,
    TicketSource,
    TicketStage,
    TicketUpdate,
    TrackerSnapshot,
    WorkStationInfo,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type { TicketPartUsage } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";
import { syncTicketPartsUsage } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.service";
import {
    computeRepeatInfo,
    deriveMachineStatus,
    findOpenTicketForMachine,
    isTicketOpen,
    ordinal,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.helpers";
import {
    COLLECTIONS,
    createItem,
    type DirectusRecord,
    DirectusRepoError,
    fetchCollectionRows,
    fetchItemById,
    fetchOptionalRows,
    updateItem,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.repo";

export class BreakdownServiceError extends Error {
    constructor(
        message: string,
        readonly statusCode = 400,
        readonly code = "BREAKDOWN_ERROR"
    ) {
        super(message);
        this.name = "BreakdownServiceError";
    }
}

function isRecord(v: unknown): v is DirectusRecord {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string {
    return typeof v === "string" ? v.trim() : "";
}

function num(v: unknown, fallback = 0): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
}

function nullableInt(v: unknown, nestedKeys: string[] = ["id"]): number | null {
    const raw = isRecord(v)
        ? nestedKeys.map((k) => v[k]).find((x) => x !== undefined && x !== null)
        : v;
    const n = Number(raw);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function boolVal(v: unknown, defaultVal = false): boolean {
    if (v === undefined || v === null) return defaultVal;
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v !== 0;
    if (typeof v === "string") return v === "1" || v.toLowerCase() === "true";
    return defaultVal;
}

function toMysqlDateTime(date = new Date()): string { return toDbDateTime(date); }

function normalizeIso(v: unknown): string | null { return normalizeDbTimestamp(v); }

function wrapRepoError(err: unknown): never {
    if (err instanceof BreakdownServiceError) throw err;
    if (err instanceof DirectusRepoError) {
        if (
            err.status === 403 ||
            err.status === 404 ||
            /doesn't exist|not found|forbidden/i.test(err.responseBody)
        ) {
            throw new BreakdownServiceError(
                `Collection "${err.collection}" is not accessible in Directus. Ensure the 4 mm_breakdown_* tables are exposed with read/write permissions for your API token.`,
                503,
                "COLLECTIONS_NOT_READY"
            );
        }
        throw new BreakdownServiceError(
            `Directus request failed for ${err.collection}: ${err.message}`,
            502,
            "DIRECTUS_ERROR"
        );
    }
    throw new BreakdownServiceError(
        err instanceof Error ? err.message : "Unexpected server error",
        500,
        "INTERNAL_ERROR"
    );
}

function mapWorkStation(row: DirectusRecord): WorkStationInfo | null {
    const workCenterId = nullableInt(row.work_center_id, ["work_center_id", "id"]);
    if (!workCenterId) return null;
    return {
        workCenterId,
        workCenterName: str(row.work_center_name) || `WS-${workCenterId}`,
        assetId: nullableInt(row.asset_id, ["id"]),
        departmentId: nullableInt(row.department_id, ["department_id", "id"]),
        capacityPerHour: num(row.capacity_per_hour, 0),
        overheadCostPerHour: num(row.overhead_cost_per_hour, 0),
        isActive: boolVal(row.is_active, true),
    };
}

function mapMedia(row: DirectusRecord): TicketMedia | null {
    const id = nullableInt(row.id, ["id"]);
    const ticketId = nullableInt(row.ticket_id, ["id"]);
    const fileId = str(row.directus_file_id);
    if (!id || !ticketId || !fileId) return null;
    const rawType = str(row.media_type).toLowerCase();
    const mediaType: MediaType = rawType === "video" ? "video" : "image";
    return {
        id,
        ticketId,
        updateId: nullableInt(row.update_id, ["id"]),
        directusFileId: fileId,
        mediaType,
        fileName: str(row.file_name) || "Attachment",
        createdAt: normalizeIso(row.created_at) || new Date().toISOString(),
    };
}

function mapLog(row: DirectusRecord): TicketLog | null {
    const id = nullableInt(row.id, ["id"]);
    const ticketId = nullableInt(row.ticket_id, ["id"]);
    if (!id || !ticketId) return null;
    return {
        id,
        ticketId,
        actorName: str(row.actor_name) || "System",
        message: str(row.message),
        createdAt: normalizeIso(row.created_at) || new Date().toISOString(),
    };
}

function mapUpdate(
    row: DirectusRecord,
    mediaByUpdateId: Map<number, TicketMedia[]>
): TicketUpdate | null {
    const id = nullableInt(row.id, ["id"]);
    const ticketId = nullableInt(row.ticket_id, ["id"]);
    if (!id || !ticketId) return null;
    return {
        id,
        ticketId,
        authorId: nullableInt(row.author_id, ["user_id", "id"]),
        authorName: str(row.author_name) || "User",
        remarkText: str(row.remark_text),
        createdAt: normalizeIso(row.created_at) || new Date().toISOString(),
        media: mediaByUpdateId.get(id) ?? [],
    };
}

function mapTicket(
    row: DirectusRecord,
    mediaByTicketId: Map<number, TicketMedia[]>,
    updatesByTicketId: Map<number, TicketUpdate[]>,
    logsByTicketId: Map<number, TicketLog[]>,
    partsByTicketId: Map<number, TicketPartUsage[]>
): BreakdownTicket | null {
    const id = nullableInt(row.id, ["id"]);
    const assetId = nullableInt(row.asset_id, ["id"]);
    if (!id || !assetId) return null;

    const rawSource = str(row.source).toLowerCase();
    const source: TicketSource = rawSource === "sfe" ? "sfe" : "manual";

    const rawStage = str(row.stage).toLowerCase();
    const stage: TicketStage =
        rawStage === "acknowledged" ||
        rawStage === "inrepair" ||
        rawStage === "verify" ||
        rawStage === "resolved"
            ? rawStage
            : "reported";

    const rawSeverity = str(row.severity);
    const severity: TicketSeverity =
        rawSeverity === "Critical" || rawSeverity === "Minor" ? rawSeverity : "Major";

    const rawYield = row.sfe_yield_at_halt;
    const sfeYieldAtHalt =
        rawYield !== null && rawYield !== undefined && rawYield !== "" && Number.isFinite(Number(rawYield))
            ? Math.round(Number(rawYield))
            : null;

    return {
        id,
        ticketNo: str(row.ticket_no) || `BD-${id}`,
        assetId,
        workCenterId: nullableInt(row.work_center_id, ["work_center_id", "id"]),
        source,
        stage,
        category: str(row.category) || "Other",
        severity,
        description: str(row.description),
        productionStopped: boolVal(row.production_stopped, true),
        sfeReason: str(row.sfe_reason) || null,
        sfeYieldAtHalt,
        sfeRouteCode: str(row.sfe_route_code) || null,
        sfeSourceHistoryId: nullableInt(row.sfe_source_history_id, ["history_id", "id"]),
        sfeSourceEpisodeId: nullableInt(row.sfe_source_episode_id, ["id"]),
        reportedById: nullableInt(row.reported_by_id, ["user_id", "id"]),
        reportedByName: str(row.reported_by_name) || (source === "sfe" ? "Shop Floor Execution" : "Operator"),
        operatorDetailsBy: str(row.operator_details_by) || null,
        technicianId: nullableInt(row.technician_id, ["user_id", "id"]),
        technicianName: str(row.technician_name) || null,
        rootCause: str(row.root_cause) || null,
        rootCauseDetails: str(row.root_cause_details) || null,
        actionTaken: str(row.action_taken) || null,
        verifiedByName: str(row.verified_by_name) || null,
        reworkCount: Math.max(0, Math.round(num(row.rework_count, 0))),
        reportedAt: normalizeIso(row.reported_at) || new Date().toISOString(),
        acknowledgedAt: normalizeIso(row.acknowledged_at),
        repairStartedAt: normalizeIso(row.repair_started_at),
        repairedAt: normalizeIso(row.repaired_at),
        resolvedAt: normalizeIso(row.resolved_at),
        createdAt: normalizeIso(row.created_at) || new Date().toISOString(),
        updatedAt: normalizeIso(row.updated_at) || new Date().toISOString(),
        media: mediaByTicketId.get(id) ?? [],
        updates: updatesByTicketId.get(id) ?? [],
        logs: logsByTicketId.get(id) ?? [],
        parts: partsByTicketId.get(id) ?? [],
    };
}

function hydrateTickets(
    ticketRows: DirectusRecord[],
    updateRows: DirectusRecord[],
    logRows: DirectusRecord[],
    mediaRows: DirectusRecord[],
    ticketPartRows: DirectusRecord[],
    sparePartRows: DirectusRecord[]
): BreakdownTicket[] {
    const sparePartMeta = new Map<
        number,
        { itemCode: string; name: string; unit: string; unitCost: number }
    >();
    for (const sp of sparePartRows) {
        const id = nullableInt(sp.id, ["id"]);
        if (!id) continue;
        sparePartMeta.set(id, {
            itemCode: str(sp.item_code) || `PRT-${id}`,
            name: str(sp.name) || `Part #${id}`,
            unit: str(sp.unit) || "pc",
            unitCost: num(sp.unit_cost, 0),
        });
    }

    const partsByTicket = new Map<number, TicketPartUsage[]>();
    for (const tp of ticketPartRows) {
        const tid = nullableInt(tp.ticket_id, ["id"]);
        const pid = nullableInt(tp.part_id, ["id"]);
        const qty = Math.max(0, Math.round(num(tp.qty, 0)));
        if (!tid || !pid || qty <= 0) continue;
        const meta = sparePartMeta.get(pid);
        const list = partsByTicket.get(tid) ?? [];
        list.push({
            partId: pid,
            itemCode: meta?.itemCode ?? `PRT-${pid}`,
            partName: meta?.name ?? `Part #${pid}`,
            unit: meta?.unit ?? "pc",
            qty,
            unitCost: num(tp.unit_cost, meta?.unitCost ?? 0),
        });
        partsByTicket.set(tid, list);
    }
    const mediaByTicket = new Map<number, TicketMedia[]>();
    const mediaByUpdate = new Map<number, TicketMedia[]>();
    for (const row of mediaRows) {
        const media = mapMedia(row);
        if (!media) continue;
        if (media.updateId) {
            const list = mediaByUpdate.get(media.updateId) ?? [];
            list.push(media);
            mediaByUpdate.set(media.updateId, list);
        } else {
            const list = mediaByTicket.get(media.ticketId) ?? [];
            list.push(media);
            mediaByTicket.set(media.ticketId, list);
        }
    }

    const updatesByTicket = new Map<number, TicketUpdate[]>();
    for (const row of updateRows) {
        const upd = mapUpdate(row, mediaByUpdate);
        if (!upd) continue;
        const list = updatesByTicket.get(upd.ticketId) ?? [];
        list.push(upd);
        updatesByTicket.set(upd.ticketId, list);
    }

    const logsByTicket = new Map<number, TicketLog[]>();
    for (const row of logRows) {
        const log = mapLog(row);
        if (!log) continue;
        const list = logsByTicket.get(log.ticketId) ?? [];
        list.push(log);
        logsByTicket.set(log.ticketId, list);
    }

    const hydrated: BreakdownTicket[] = [];
    for (const row of ticketRows) {
        const t = mapTicket(row, mediaByTicket, updatesByTicket, logsByTicket, partsByTicket);
        if (t) hydrated.push(t);
    }
    return hydrated;
}

async function fetchHydratedTickets(): Promise<BreakdownTicket[]> {
    const [ticketRows, updateRows, logRows, mediaRows, ticketPartRows, sparePartRows] =
        await Promise.all([
            fetchCollectionRows(COLLECTIONS.TICKETS, { sort: "-reported_at" }),
            fetchCollectionRows(COLLECTIONS.UPDATES, { sort: "created_at" }),
            fetchCollectionRows(COLLECTIONS.LOGS, { sort: "created_at" }),
            fetchCollectionRows(COLLECTIONS.MEDIA, { sort: "created_at" }),
            fetchOptionalRows(COLLECTIONS.TICKET_PARTS),
            fetchOptionalRows(COLLECTIONS.SPARE_PARTS, {
                fields: "id,item_code,name,unit,unit_cost",
            }),
        ]);
    return hydrateTickets(
        ticketRows,
        updateRows,
        logRows,
        mediaRows,
        ticketPartRows,
        sparePartRows
    );
}

export async function fetchTicketById(ticketId: number): Promise<BreakdownTicket | null> {
    try {
        await ensureConfiguredTimeZone();
        const row = await fetchItemById(COLLECTIONS.TICKETS, ticketId);
        if (!row) return null;
        const [updateRows, logRows, mediaRows, ticketPartRows, sparePartRows] = await Promise.all([
            fetchCollectionRows(COLLECTIONS.UPDATES, {
                "filter[ticket_id][_eq]": String(ticketId),
                sort: "created_at",
            }),
            fetchCollectionRows(COLLECTIONS.LOGS, {
                "filter[ticket_id][_eq]": String(ticketId),
                sort: "created_at",
            }),
            fetchCollectionRows(COLLECTIONS.MEDIA, {
                "filter[ticket_id][_eq]": String(ticketId),
                sort: "created_at",
            }),
            fetchOptionalRows(COLLECTIONS.TICKET_PARTS, {
                "filter[ticket_id][_eq]": String(ticketId),
            }),
            fetchOptionalRows(COLLECTIONS.SPARE_PARTS, {
                fields: "id,item_code,name,unit,unit_cost",
            }),
        ]);
        const list = hydrateTickets(
            [row],
            updateRows,
            logRows,
            mediaRows,
            ticketPartRows,
            sparePartRows
        );
        return list[0] ?? null;
    } catch (err) {
        wrapRepoError(err);
    }
}

export async function fetchTrackerSnapshot(
    currentUser: AuthenticatedActor
): Promise<TrackerSnapshot> {
    try {
        await ensureConfiguredTimeZone();
        const [
            assetRows,
            workCenterRows,
            versionRows,
            productRows,
            routeRows,
            userRows,
            tickets,
        ] = await Promise.all([
            fetchCollectionRows(COLLECTIONS.ASSETS, {
                sort: "id",
                fields: [
                    "id",
                    "asset_type",
                    "condition",
                    "serial",
                    "barcode",
                    "item_id.id",
                    "item_id.item_name",
                    "item_id.item_type.type_name",
                    "item_id.item_classification.classification_name",
                    "department.department_id",
                    "department.department_name",
                ].join(","),
            }),
            fetchCollectionRows(COLLECTIONS.WORK_CENTERS, {
                fields:
                    "work_center_id,work_center_name,asset_id,department_id,capacity_per_hour,overhead_cost_per_hour,is_active",
            }),
            fetchOptionalRows(COLLECTIONS.VERSIONS, {
                "filter[status][_eq]": "Active",
                "filter[is_deleted][_eq]": "0",
                fields: "version_id,product_id,version_name",
            }),
            fetchOptionalRows(COLLECTIONS.PRODUCTS, {
                "filter[isActive][_eq]": "1",
                fields: "product_id,product_code,product_name",
            }),
            fetchOptionalRows(COLLECTIONS.ROUTES, {
                sort: "sequence_order",
                fields: "route_id,version_id,work_center_id,sequence_order",
            }),
            fetchOptionalRows(COLLECTIONS.USERS, {
                sort: "user_fname",
                fields: "user_id,user_fname,user_lname,user_position,is_blocked,is_deleted",
            }),
            fetchHydratedTickets(),
        ]);

        const workStations: WorkStationInfo[] = [];
        const wsByAssetId = new Map<number, WorkStationInfo>();
        for (const row of workCenterRows) {
            const ws = mapWorkStation(row);
            if (!ws) continue;
            workStations.push(ws);
            if (ws.assetId) {
                wsByAssetId.set(ws.assetId, ws);
            }
        }

        const productById = new Map<number, { code: string; name: string }>();
        for (const row of productRows) {
            const pid = nullableInt(row.product_id, ["product_id", "id"]);
            if (!pid) continue;
            productById.set(pid, {
                code: str(row.product_code) || `FG-${pid}`,
                name: str(row.product_name) || `Product #${pid}`,
            });
        }

        const stepsByVersion = new Map<number, number[]>();
        for (const row of routeRows) {
            const versionId = nullableInt(row.version_id, ["version_id", "id"]);
            const wcId = nullableInt(row.work_center_id, ["work_center_id", "id"]);
            if (!versionId || !wcId) continue;
            const list = stepsByVersion.get(versionId) ?? [];
            list.push(wcId);
            stepsByVersion.set(versionId, list);
        }

        const routes: RoutingInfo[] = [];
        for (const row of versionRows) {
            const versionId = nullableInt(row.version_id, ["version_id", "id"]);
            const productId = nullableInt(row.product_id, ["product_id", "id"]);
            if (!versionId || !productId) continue;
            const steps = stepsByVersion.get(versionId) ?? [];
            if (steps.length === 0) continue;
            const prod = productById.get(productId);
            const versionName = str(row.version_name);
            routes.push({
                versionId,
                code: prod?.code || `RT-${versionId}`,
                productName: prod?.name || versionName || `Routing #${versionId}`,
                versionName,
                steps,
            });
        }

        const technicians: TechnicianOption[] = [];
        for (const row of userRows) {
            const userId = nullableInt(row.user_id, ["user_id", "id"]);
            if (!userId) continue;
            if (boolVal(row.is_blocked, false) || boolVal(row.is_deleted, false)) continue;
            const name = [str(row.user_fname), str(row.user_lname)].filter(Boolean).join(" ").trim();
            if (!name) continue;
            technicians.push({
                userId,
                name,
                position: str(row.user_position),
            });
        }

        const machines: MachineItem[] = [];
        for (const row of assetRows) {
            const id = nullableInt(row.id, ["id"]);
            if (!id) continue;
            const item = isRecord(row.item_id) ? row.item_id : null;
            const itemTypeObj = item && isRecord(item.item_type) ? item.item_type : null;
            const itemClsObj =
                item && isRecord(item.item_classification) ? item.item_classification : null;
            const deptObj = isRecord(row.department) ? row.department : null;

            const ws = wsByAssetId.get(id) ?? null;
            const openTicket = findOpenTicketForMachine(id, tickets);

            const itemName =
                str(item?.item_name) || str(row.serial) || str(row.barcode) || `Asset #${id}`;
            const itemType = str(itemTypeObj?.type_name) || str(row.asset_type) || "Equipment";
            const classification = str(itemClsObj?.classification_name) || "Uncategorized";
            const departmentId = nullableInt(deptObj?.department_id ?? row.department, [
                "department_id",
                "id",
            ]);
            const departmentName = str(deptObj?.department_name) || "Unassigned";

            machines.push({
                id,
                name: itemName,
                itemType,
                classification,
                departmentId,
                departmentName,
                serial: str(row.serial),
                barcode: str(row.barcode),
                condition: str(row.condition) || "Good",
                assetType: str(row.asset_type) || "Production",
                workCenterId: ws?.workCenterId ?? null,
                workCenterName: ws?.workCenterName ?? null,
                workCenterActive: ws ? ws.isActive : false,
                capacityPerHour: ws?.capacityPerHour ?? 0,
                overheadCostPerHour: ws?.overheadCostPerHour ?? 0,
                status: deriveMachineStatus(openTicket),
            });
        }

        return {
            machines,
            workStations,
            routes,
            tickets,
            technicians,
            currentUser,
            lastSyncedAt: new Date().toISOString(),
        };
    } catch (err) {
        wrapRepoError(err);
    }
}

async function generateNextTicketNo(): Promise<string> {
    const existing = await fetchCollectionRows(COLLECTIONS.TICKETS, {
        fields: "ticket_no",
        sort: "-id",
        limit: "50",
    });
    let maxSeq = 999;
    for (const row of existing) {
        const match = /^BD-(\d+)$/i.exec(str(row.ticket_no));
        if (match) {
            const parsed = Number(match[1]);
            if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
        }
    }
    return `BD-${maxSeq + 1}`;
}

async function insertLog(ticketId: number, actorName: string, message: string): Promise<void> {
    await createItem(COLLECTIONS.LOGS, {
        ticket_id: ticketId,
        actor_name: actorName,
        message,
        created_at: toMysqlDateTime(),
    });
}

async function insertMediaList(
    ticketId: number,
    updateId: number | null,
    media: MediaAttachmentInput[]
): Promise<void> {
    if (!media.length) return;
    const now = toMysqlDateTime();
    await Promise.all(
        media.map((m) =>
            createItem(COLLECTIONS.MEDIA, {
                ticket_id: ticketId,
                update_id: updateId,
                directus_file_id: m.directusFileId,
                media_type: m.mediaType,
                file_name: m.fileName || "Attachment",
                created_at: now,
            })
        )
    );
}

export async function createManualTicket(
    input: CreateTicketPayload,
    actor: AuthenticatedActor
): Promise<BreakdownTicket> {
    try {
        await ensureConfiguredTimeZone();
        const asset = await fetchItemById(COLLECTIONS.ASSETS, input.assetId, "id");
        if (!asset) {
            throw new BreakdownServiceError("Selected machine was not found.", 404, "ASSET_NOT_FOUND");
        }

        const wsRows = await fetchOptionalRows(COLLECTIONS.WORK_CENTERS, {
            "filter[asset_id][_eq]": String(input.assetId),
            fields: "work_center_id",
            limit: "1",
        });
        const workCenterId = wsRows[0]
            ? nullableInt(wsRows[0].work_center_id, ["work_center_id", "id"])
            : null;

        const ticketNo = await generateNextTicketNo();
        const nowSql = toMysqlDateTime();

        const created = await createItem(COLLECTIONS.TICKETS, {
            ticket_no: ticketNo,
            asset_id: input.assetId,
            work_center_id: workCenterId,
            source: "manual",
            stage: "reported",
            category: input.category,
            severity: input.severity,
            description: input.description,
            production_stopped: input.productionStopped ? 1 : 0,
            reported_by_id: actor.id,
            reported_by_name: actor.name,
            rework_count: 0,
            reported_at: nowSql,
            created_at: nowSql,
            updated_at: nowSql,
        });

        const ticketId = nullableInt(created.id, ["id"]);
        if (!ticketId) {
            throw new BreakdownServiceError("Failed to confirm created ticket ID.", 502);
        }

        await insertMediaList(ticketId, null, input.media ?? []);
        await insertLog(ticketId, actor.name, `Reported manually by ${actor.name}`);

        // Check 7-day repeat rule
        const allTickets = await fetchHydratedTickets();
        const current = allTickets.find((t) => t.id === ticketId);
        if (current) {
            const repeat = computeRepeatInfo(current, allTickets);
            if (repeat) {
                await insertLog(
                    ticketId,
                    "System",
                    `Flagged as repeat — ${ordinal(repeat.count)} ${current.category} breakdown in 7 days (last: ${repeat.previousTicketNo})`
                );
            }
        }

        const hydrated = await fetchTicketById(ticketId);
        if (!hydrated) {
            throw new BreakdownServiceError("Created ticket could not be reloaded.", 502);
        }
        return hydrated;
    } catch (err) {
        wrapRepoError(err);
    }
}

export async function patchTicket(
    ticketId: number,
    input: TicketPatchPayload,
    actor: AuthenticatedActor
): Promise<BreakdownTicket> {
    try {
        await ensureConfiguredTimeZone();
        const ticket = await fetchTicketById(ticketId);
        if (!ticket) {
            throw new BreakdownServiceError("Breakdown ticket not found.", 404, "TICKET_NOT_FOUND");
        }

        const nowSql = toMysqlDateTime();

        if (input.action === "add_details") {
            if (!isTicketOpen(ticket)) {
                throw new BreakdownServiceError(
                    "Cannot add operator details to a resolved ticket.",
                    409,
                    "TICKET_CLOSED"
                );
            }
            const patch: DirectusRecord = {
                operator_details_by: actor.name,
                updated_at: nowSql,
            };
            const logs: string[] = [`Operator ${actor.name} added details: ${input.description}`];

            if (
                input.severity &&
                SEVERITY_CONFIG[input.severity].rank < SEVERITY_CONFIG[ticket.severity].rank
            ) {
                patch.severity = input.severity;
                logs.push(`Severity raised to ${input.severity} by ${actor.name}`);
            }

            await updateItem(COLLECTIONS.TICKETS, ticketId, patch);
            if (input.media.length > 0) {
                await insertMediaList(ticketId, null, input.media);
                logs.push(`${actor.name} attached ${input.media.length} photo/video file(s)`);
            }
            for (const msg of logs) {
                await insertLog(ticketId, actor.name, msg);
            }
            return (await fetchTicketById(ticketId)) ?? ticket;
        }

        if (input.action === "reopen") {
            if (ticket.stage !== "resolved") {
                throw new BreakdownServiceError("Only resolved tickets can be reopened.", 409);
            }
            await updateItem(COLLECTIONS.TICKETS, ticketId, {
                stage: "inrepair",
                repaired_at: null,
                resolved_at: null,
                verified_by_name: null,
                rework_count: ticket.reworkCount + 1,
                updated_at: nowSql,
            });
            await insertLog(
                ticketId,
                actor.name,
                `Reopened by ${actor.name}${input.reason ? ` — ${input.reason}` : ""}`
            );
            return (await fetchTicketById(ticketId)) ?? ticket;
        }

        if (input.action === "not_fixed") {
            if (ticket.stage !== "verify") {
                throw new BreakdownServiceError(
                    "Only tickets awaiting verification can be sent back to repair.",
                    409
                );
            }
            await updateItem(COLLECTIONS.TICKETS, ticketId, {
                stage: "inrepair",
                repaired_at: null,
                resolved_at: null,
                verified_by_name: null,
                rework_count: ticket.reworkCount + 1,
                updated_at: nowSql,
            });
            await insertLog(ticketId, actor.name, `Not fixed — ${input.reason}`);
            if (input.remarkText || input.remarkMedia.length > 0) {
                const upd = await createItem(COLLECTIONS.UPDATES, {
                    ticket_id: ticketId,
                    author_id: actor.id,
                    author_name: actor.name,
                    remark_text: input.remarkText || null,
                    created_at: nowSql,
                });
                const updId = nullableInt(upd.id, ["id"]);
                await insertMediaList(ticketId, updId, input.remarkMedia);
            }
            return (await fetchTicketById(ticketId)) ?? ticket;
        }

        // Shared draft persistence for save_draft and transition
        if (ticket.stage === "resolved" && input.action === "save_draft") {
            throw new BreakdownServiceError("Resolved tickets are locked. Reopen first to edit.", 409);
        }

        const nextTechId =
            input.technicianId !== undefined ? input.technicianId : ticket.technicianId;
        const nextTechName =
            input.technicianName !== undefined
                ? str(input.technicianName) || null
                : ticket.technicianName;
        const nextRootCause =
            input.rootCause !== undefined ? str(input.rootCause) || null : ticket.rootCause;
        const nextRootCauseDetails =
            input.rootCauseDetails !== undefined
                ? str(input.rootCauseDetails) || null
                : ticket.rootCauseDetails;
        const nextActionTaken =
            input.actionTaken !== undefined ? str(input.actionTaken) || null : ticket.actionTaken;

        const patch: DirectusRecord = { updated_at: nowSql };
        const pendingLogs: string[] = [];

        if (nextTechName !== ticket.technicianName || nextTechId !== ticket.technicianId) {
            patch.technician_id = nextTechId;
            patch.technician_name = nextTechName;
            pendingLogs.push(
                nextTechName
                    ? `Assigned to ${nextTechName} by ${actor.name}`
                    : `Unassigned by ${actor.name}`
            );
        }

        if (ticket.stage === "inrepair") {
            if (
                nextRootCause !== ticket.rootCause ||
                nextRootCauseDetails !== ticket.rootCauseDetails ||
                nextActionTaken !== ticket.actionTaken
            ) {
                patch.root_cause = nextRootCause;
                patch.root_cause_details = nextRootCauseDetails;
                patch.action_taken = nextActionTaken;
                pendingLogs.push(
                    `Findings updated by ${actor.name}${nextRootCause ? ` — root cause: ${nextRootCause}` : ""}`
                );
            }
        }

        if (input.action === "transition") {
            const fromStage = ticket.stage;
            const toStage = input.targetStage;

            if (fromStage !== toStage) {
                const isForward = STAGE_INDEX[toStage] > STAGE_INDEX[fromStage];

                // Stage guardrails
                if (isForward && toStage !== "reported" && !nextTechName) {
                    throw new BreakdownServiceError(
                        "Assign a technician before leaving Reported.",
                        400,
                        "TECHNICIAN_REQUIRED"
                    );
                }

                if (
                    isForward &&
                    (toStage === "verify" || (toStage === "resolved" && fromStage !== "verify"))
                ) {
                    if (!nextRootCause || !nextActionTaken) {
                        throw new BreakdownServiceError(
                            "Fill in root cause and action taken before marking repair done.",
                            400,
                            "FINDINGS_REQUIRED"
                        );
                    }
                    patch.root_cause = nextRootCause;
                    patch.root_cause_details = nextRootCauseDetails;
                    patch.action_taken = nextActionTaken;
                }

                patch.stage = toStage;

                if (!isForward) {
                    if (fromStage === "verify" || fromStage === "resolved") {
                        patch.rework_count = ticket.reworkCount + 1;
                        pendingLogs.push(`Moved back to ${BOARD_COLUMNS[STAGE_INDEX[toStage]].label} (rework)`);
                    } else {
                        pendingLogs.push(`Moved back to ${BOARD_COLUMNS[STAGE_INDEX[toStage]].label}`);
                    }
                }

                if (toStage === "reported") {
                    patch.acknowledged_at = null;
                    patch.repair_started_at = null;
                    patch.repaired_at = null;
                    patch.resolved_at = null;
                    patch.verified_by_name = null;
                } else if (toStage === "acknowledged") {
                    if (!ticket.acknowledgedAt) {
                        patch.acknowledged_at = nowSql;
                        pendingLogs.push(`Acknowledged — assigned to ${nextTechName}`);
                    }
                    patch.repair_started_at = null;
                    patch.repaired_at = null;
                    patch.resolved_at = null;
                    patch.verified_by_name = null;
                } else if (toStage === "inrepair") {
                    if (!ticket.acknowledgedAt) patch.acknowledged_at = nowSql;
                    if (!ticket.repairStartedAt || fromStage === "verify" || fromStage === "resolved") {
                        patch.repair_started_at = ticket.repairStartedAt
                            ? toMysqlDateTime(new Date(ticket.repairStartedAt))
                            : nowSql;
                        pendingLogs.push(`Repair started by ${nextTechName || actor.name}`);
                    }
                    patch.repaired_at = null;
                    patch.resolved_at = null;
                    patch.verified_by_name = null;
                } else if (toStage === "verify") {
                    if (!ticket.acknowledgedAt) patch.acknowledged_at = nowSql;
                    if (!ticket.repairStartedAt) patch.repair_started_at = nowSql;
                    patch.repaired_at = nowSql;
                    patch.resolved_at = null;
                    patch.verified_by_name = null;
                    pendingLogs.push(
                        `Repair done — root cause: ${nextRootCause}${nextRootCauseDetails ? ` (${nextRootCauseDetails})` : ""}. Waiting for ${
                            ticket.source === "sfe" ? "SFE run signal" : "operator verification"
                        }`
                    );
                } else if (toStage === "resolved") {
                    if (!ticket.acknowledgedAt) patch.acknowledged_at = nowSql;
                    if (!ticket.repairStartedAt) patch.repair_started_at = nowSql;
                    if (!ticket.repairedAt) patch.repaired_at = nowSql;
                    patch.resolved_at = nowSql;
                    patch.verified_by_name = actor.name;
                    pendingLogs.push(`Verified running by ${actor.name}`);
                }
            }
        }

        await updateItem(COLLECTIONS.TICKETS, ticketId, patch);

        if (input.parts !== undefined) {
            const partLogs = await syncTicketPartsUsage(
                ticket,
                input.parts,
                nextTechName,
                actor.name
            );
            pendingLogs.push(...partLogs);
        }

        if (input.remarkText || input.remarkMedia.length > 0) {
            const upd = await createItem(COLLECTIONS.UPDATES, {
                ticket_id: ticketId,
                author_id: actor.id,
                author_name: actor.name,
                remark_text: input.remarkText || null,
                created_at: nowSql,
            });
            const updId = nullableInt(upd.id, ["id"]);
            await insertMediaList(ticketId, updId, input.remarkMedia);
            pendingLogs.push(
                `Remark by ${actor.name}${input.remarkText ? `: ${input.remarkText}` : ""}${
                    input.remarkMedia.length
                        ? ` (+${input.remarkMedia.length} file${input.remarkMedia.length > 1 ? "s" : ""})`
                        : ""
                }`
            );
        }

        for (const msg of pendingLogs) {
            await insertLog(ticketId, actor.name, msg);
        }

        return (await fetchTicketById(ticketId)) ?? ticket;
    } catch (err) {
        wrapRepoError(err);
    }
}

export async function syncShopFloorExecution(
    actor: AuthenticatedActor
): Promise<SfeSyncResult> {
    try {
        await ensureConfiguredTimeZone();
        const [
            tickets,
            workCenterRows,
            assetRows,
            jobOrderRows,
            joRouteRows,
            holdHistoryRows,
            evidenceRows,
            episodeRows,
        ] = await Promise.all([
            fetchHydratedTickets(),
            fetchCollectionRows(COLLECTIONS.WORK_CENTERS, {
                fields: "work_center_id,work_center_name,asset_id",
            }),
            fetchCollectionRows(COLLECTIONS.ASSETS, {
                fields: "id,serial,barcode,item_id.item_name",
            }),
            fetchOptionalRows(COLLECTIONS.JOB_ORDERS, {
                fields: "job_order_id,job_order_no,status",
            }),
            fetchOptionalRows(COLLECTIONS.JO_ROUTES, {
                fields: "jo_route_id,job_order_id,work_center_id,status",
            }),
            fetchOptionalRows(COLLECTIONS.JO_STATUS_HISTORY, {
                "filter[workflow_action][_eq]": "place-on-hold",
                sort: "changed_at",
                fields:
                    "history_id,job_order_id,changed_at,remarks,work_center_id,jo_route_id,evidence_image_id,reported_yield_quantity",
            }),
            fetchOptionalRows(COLLECTIONS.JO_HISTORY_EVIDENCE, {
                fields: "status_history_id,directus_file_id,sort_order",
                sort: "sort_order",
            }),
            fetchOptionalRows(COLLECTIONS.MAINTENANCE_HISTORY, {
                fields:
                    "id,asset_id,started_at,ended_at,source_type,source_job_order_id,source_route_id,source_history_id,start_reason,breakdown_category,root_cause,open_asset_key",
            }),
        ]);

        const assetIdByWc = new Map<number, number>();
        for (const wc of workCenterRows) {
            const wcId = nullableInt(wc.work_center_id, ["work_center_id", "id"]);
            const aId = nullableInt(wc.asset_id, ["id"]);
            if (wcId && aId) assetIdByWc.set(wcId, aId);
        }

        const assetNameById = new Map<number, string>();
        for (const a of assetRows) {
            const id = nullableInt(a.id, ["id"]);
            if (!id) continue;
            const item = isRecord(a.item_id) ? a.item_id : null;
            assetNameById.set(
                id,
                str(item?.item_name) || str(a.serial) || str(a.barcode) || `Asset #${id}`
            );
        }

        const joById = new Map<number, { no: string; status: string }>();
        for (const jo of jobOrderRows) {
            const id = nullableInt(jo.job_order_id, ["job_order_id", "id"]);
            if (!id) continue;
            joById.set(id, {
                no: str(jo.job_order_no) || `JO-${id}`,
                status: str(jo.status),
            });
        }

        const wcByJoRoute = new Map<number, number>();
        for (const r of joRouteRows) {
            const rid = nullableInt(r.jo_route_id, ["jo_route_id", "id"]);
            const wcId = nullableInt(r.work_center_id, ["work_center_id", "id"]);
            if (rid && wcId) wcByJoRoute.set(rid, wcId);
        }

        const evidenceByHistory = new Map<number, string[]>();
        for (const ev of evidenceRows) {
            const hid = nullableInt(ev.status_history_id, ["history_id", "id"]);
            const fid = str(ev.directus_file_id);
            if (!hid || !fid) continue;
            const list = evidenceByHistory.get(hid) ?? [];
            list.push(fid);
            evidenceByHistory.set(hid, list);
        }

        const episodeById = new Map<number, DirectusRecord>();
        const openEpisodeByAsset = new Map<number, DirectusRecord>();
        for (const ep of episodeRows) {
            const id = nullableInt(ep.id, ["id"]);
            const aId = nullableInt(ep.asset_id, ["id"]);
            if (id) episodeById.set(id, ep);
            if (aId && !str(ep.ended_at)) {
                openEpisodeByAsset.set(aId, ep);
            }
        }

        const importedHistoryIds = new Set<number>(
            tickets.map((t) => t.sfeSourceHistoryId).filter((x): x is number => x !== null)
        );
        for (const t of tickets) {
            for (const l of t.logs) {
                const m = /\[sfe:#(\d+)\]/i.exec(l.message);
                if (m) importedHistoryIds.add(Number(m[1]));
            }
        }
        const importedEpisodeIds = new Set<number>(
            tickets.map((t) => t.sfeSourceEpisodeId).filter((x): x is number => x !== null)
        );
        const openTicketByAsset = new Map<number, BreakdownTicket>();
        for (const t of tickets) {
            if (isTicketOpen(t) && !openTicketByAsset.has(t.assetId)) {
                openTicketByAsset.set(t.assetId, t);
            }
        }

        const createdTickets: SfeSyncResult["createdTickets"] = [];
        const attachedTickets: SfeSyncResult["attachedTickets"] = [];
        const closedTickets: SfeSyncResult["closedTickets"] = [];
        const nowSql = toMysqlDateTime();

        // 1. Import new SFE halts from place-on-hold status history rows
        for (const h of holdHistoryRows) {
            const historyId = nullableInt(h.history_id, ["history_id", "id"]);
            if (!historyId || importedHistoryIds.has(historyId)) continue;

            const joId = nullableInt(h.job_order_id, ["job_order_id", "id"]);
            const joRouteId = nullableInt(h.jo_route_id, ["jo_route_id", "id"]);
            const wcId =
                nullableInt(h.work_center_id, ["work_center_id", "id"]) ??
                (joRouteId ? wcByJoRoute.get(joRouteId) ?? null : null);
            const assetId = wcId ? assetIdByWc.get(wcId) ?? null : null;
            if (!assetId) continue;

            const matchingEp = episodeRows.find(
                (ep) =>
                    nullableInt(ep.source_history_id, ["history_id", "id"]) === historyId ||
                    (joId &&
                        joRouteId &&
                        nullableInt(ep.source_job_order_id, ["job_order_id", "id"]) === joId &&
                        nullableInt(ep.source_route_id, ["jo_route_id", "id"]) === joRouteId &&
                        nullableInt(ep.asset_id, ["id"]) === assetId)
            );
            const episodeId = matchingEp ? nullableInt(matchingEp.id, ["id"]) : null;
            if (episodeId && importedEpisodeIds.has(episodeId)) continue;

            // Only import halts that are still open (or whose episode is open)
            if (matchingEp && str(matchingEp.ended_at)) continue;

            const reason =
                str(matchingEp?.breakdown_category) ||
                str(matchingEp?.start_reason) ||
                str(h.remarks) ||
                "Shop Floor Execution halt";
            const description =
                str(h.remarks) || str(matchingEp?.root_cause) || str(matchingEp?.start_reason) || reason;
            const category = str(matchingEp?.breakdown_category) || "Mechanical";
            const joInfo = joId ? joById.get(joId) : undefined;
            const yieldRaw = h.reported_yield_quantity;
            const yieldQty =
                yieldRaw !== null && yieldRaw !== undefined && yieldRaw !== "" && Number.isFinite(Number(yieldRaw))
                    ? Math.round(Number(yieldRaw))
                    : null;

            const fileIds = [...(evidenceByHistory.get(historyId) ?? [])];
            const singleEv = str(h.evidence_image_id);
            if (singleEv && !fileIds.includes(singleEv)) fileIds.push(singleEv);

            const mediaPayload: MediaAttachmentInput[] = fileIds.map((fid, idx) => ({
                directusFileId: fid,
                mediaType: "image",
                fileName: `SFE evidence ${idx + 1}`,
            }));

            const existingOpen = openTicketByAsset.get(assetId);
            const assetName = assetNameById.get(assetId) || `Asset #${assetId}`;

            if (existingOpen) {
                const baseMsg = `SFE halt attached (${reason}${yieldQty !== null ? `, yield at halt ${yieldQty.toLocaleString()} pcs` : ""}${joInfo ? `, ${joInfo.no}` : ""})`;
                const alreadyAttached = existingOpen.logs.some(
                    (l) =>
                        l.message.includes(`[sfe:#${historyId}]`) ||
                        l.message.startsWith(baseMsg)
                );
                if (alreadyAttached) {
                    importedHistoryIds.add(historyId);
                    continue;
                }
                const existingFileIds = new Set(existingOpen.media.map((m) => m.directusFileId));
                const newMedia = mediaPayload.filter((m) => !existingFileIds.has(m.directusFileId));
                if (newMedia.length > 0) {
                    await insertMediaList(existingOpen.id, null, newMedia);
                }
                await insertLog(
                    existingOpen.id,
                    "Shop Floor Execution",
                    `${baseMsg} [sfe:#${historyId}]`
                );
                importedHistoryIds.add(historyId);
                attachedTickets.push({
                    id: existingOpen.id,
                    ticketNo: existingOpen.ticketNo,
                    assetName,
                });
                continue;
            }

            const ticketNo = await generateNextTicketNo();
            const reportedAtSql = normalizeIso(h.changed_at)
                ? toMysqlDateTime(new Date(normalizeIso(h.changed_at) as string))
                : nowSql;

            const created = await createItem(COLLECTIONS.TICKETS, {
                ticket_no: ticketNo,
                asset_id: assetId,
                work_center_id: wcId,
                source: "sfe",
                stage: "reported",
                category,
                severity: "Critical",
                description,
                production_stopped: 1,
                sfe_reason: reason,
                sfe_yield_at_halt: yieldQty,
                sfe_route_code: joInfo?.no ?? null,
                sfe_source_history_id: historyId,
                sfe_source_episode_id: episodeId,
                reported_by_id: null,
                reported_by_name: "Shop Floor Execution",
                rework_count: 0,
                reported_at: reportedAtSql,
                created_at: nowSql,
                updated_at: nowSql,
            });

            const newId = nullableInt(created.id, ["id"]);
            if (newId) {
                await insertMediaList(newId, null, mediaPayload);
                await insertLog(
                    newId,
                    "Shop Floor Execution",
                    `Pulled from Shop Floor Execution — ${reason}${
                        yieldQty !== null
                            ? `, yield at halt ${yieldQty.toLocaleString()} pcs`
                            : ", no production running"
                    }${mediaPayload.length ? `, ${mediaPayload.length} attachment(s)` : ""}`
                );
                importedHistoryIds.add(historyId);
                if (episodeId) importedEpisodeIds.add(episodeId);
                const hydratedNew = await fetchTicketById(newId);
                if (hydratedNew) openTicketByAsset.set(assetId, hydratedNew);
                createdTickets.push({ id: newId, ticketNo, assetName });
            }
        }

        // 2. Run signals: close SFE tickets in Awaiting verification when cleared/running
        const verifySfeTickets = tickets.filter(
            (t) => t.stage === "verify" && t.source === "sfe"
        );
        for (const t of verifySfeTickets) {
            const linkedEp = t.sfeSourceEpisodeId
                ? episodeById.get(t.sfeSourceEpisodeId) ?? null
                : null;
            const hasOpenAssetEp = openEpisodeByAsset.has(t.assetId);
            const isCleared = linkedEp ? Boolean(str(linkedEp.ended_at)) : !hasOpenAssetEp;

            if (isCleared) {
                await updateItem(COLLECTIONS.TICKETS, t.id, {
                    stage: "resolved",
                    resolved_at: nowSql,
                    verified_by_name: "SFE",
                    updated_at: nowSql,
                });
                await insertLog(
                    t.id,
                    "SFE",
                    `Verified — SFE reported machine running (synced by ${actor.name})`
                );
                closedTickets.push({
                    id: t.id,
                    ticketNo: t.ticketNo,
                    assetName: assetNameById.get(t.assetId) || `Asset #${t.assetId}`,
                });
            }
        }

        const parts: string[] = [];
        if (createdTickets.length > 0) {
            parts.push(
                `${createdTickets.length} new halt${createdTickets.length > 1 ? "s" : ""} imported (${createdTickets.map((c) => c.ticketNo).join(", ")})`
            );
        }
        if (attachedTickets.length > 0) {
            parts.push(
                `${attachedTickets.length} halt${attachedTickets.length > 1 ? "s" : ""} attached to open tickets`
            );
        }
        if (closedTickets.length > 0) {
            parts.push(
                `SFE reported ${closedTickets.map((c) => c.assetName).join(", ")} running; ${closedTickets.map((c) => c.ticketNo).join(", ")} closed`
            );
        }

        const message =
            parts.length > 0
                ? `Synced — ${parts.join("; ")}`
                : "Synced with Shop Floor Execution — no new updates";

        return {
            syncedAt: new Date().toISOString(),
            createdTickets,
            attachedTickets,
            closedTickets,
            message,
        };
    } catch (err) {
        wrapRepoError(err);
    }
}
