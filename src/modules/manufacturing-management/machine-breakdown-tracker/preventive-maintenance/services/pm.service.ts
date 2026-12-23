import { ensureConfiguredTimeZone, normalizeDbTimestamp, toDbDateTime } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/timezone";
import { BUILTIN_PH_HOLIDAYS } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.constants";
import type {
    CreatePmHolidayPayload,
    CreatePmRegistrationPayload,
    PmOccurrencePatchPayload,
    PmRegistrationPatchPayload,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.schema";
import type {
    PmChecklistGroup,
    PmChecklistResult,
    PmFrequencyMode,
    PmHoliday,
    PmHolidayType,
    PmIntervalUnit,
    PmLateBasis,
    PmOccurrence,
    PmOccurrenceDbStatus,
    PmOccurrenceLog,
    PmPeriodUnit,
    PmPlannedPart,
    PmRegistration,
    PmRegistrationStatus,
    PmSnapshot,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";
import type {
    AuthenticatedActor,
    MediaAttachmentInput,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type { TicketPartUsage } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";
import {
    addDaysYmdLocal,
    generateScheduleDates,
    normalizeChecklists,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/pm.helpers";
import { todayYmd } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.helpers";
import {
    COLLECTIONS,
    createItem,
    deleteItem,
    type DirectusRecord,
    DirectusRepoError,
    fetchCollectionRows,
    fetchItemById,
    fetchOptionalRows,
    updateItem,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.repo";
import {
    BreakdownServiceError,
    createManualTicket,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.service";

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

function nullableNum(v: unknown): number | null {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

function toMysqlDateTime(date = new Date()): string { return toDbDateTime(date); }

function normalizeIso(v: unknown): string | null { return normalizeDbTimestamp(v); }

function normalizeYmd(v: unknown): string {
    const raw = str(v);
    if (!raw) return todayYmd();
    return raw.slice(0, 10);
}

function parseJsonField<T>(v: unknown, fallback: T): T {
    if (v === null || v === undefined) return fallback;
    if (typeof v === "string") {
        try {
            return JSON.parse(v) as T;
        } catch {
            return fallback;
        }
    }
    return v as T;
}

function wrapPmError(err: unknown): never {
    if (err instanceof BreakdownServiceError) throw err;
    if (err instanceof DirectusRepoError) {
        if (
            err.status === 403 ||
            err.status === 404 ||
            /doesn't exist|not found|forbidden/i.test(err.responseBody)
        ) {
            throw new BreakdownServiceError(
                `Collection "${err.collection}" is not accessible in Directus. Ensure the 3 Phase 3 PM tables are created and exposed with read/write permissions.`,
                503,
                "DIRECTUS_COLLECTION_UNAVAILABLE"
            );
        }
        throw new BreakdownServiceError(
            `Directus request failed on "${err.collection}" (${err.status}).`,
            err.status >= 400 && err.status < 600 ? err.status : 502,
            "DIRECTUS_ERROR"
        );
    }
    throw new BreakdownServiceError(
        err instanceof Error ? err.message : "Unexpected PM service error",
        500
    );
}

function padCode(prefix: string, seq: number, width: number): string {
    return `${prefix}-${String(seq).padStart(width, "0")}`;
}

function nextSequence(existingCodes: string[], prefix: string): number {
    const re = new RegExp(`^${prefix}-?(\\d+)$`);
    let max = 0;
    for (const c of existingCodes) {
        const m = re.exec(c);
        if (m) {
            const n = Number(m[1]);
            if (Number.isFinite(n) && n > max) max = n;
        }
    }
    return max + 1;
}

function mapRegistration(r: DirectusRecord): PmRegistration {
    const mode = str(r.mode) as PmFrequencyMode;
    const status = str(r.status) as PmRegistrationStatus;
    const rawChecklists = parseJsonField<PmChecklistGroup[]>(r.checklists_json, []);
    const rawParts = parseJsonField<PmPlannedPart[]>(r.planned_parts_json, []);
    const rawSpecificDays = parseJsonField<number[]>(r.specific_days_json, []);
    return {
        id: num(r.id),
        regCode: str(r.reg_code) || padCode("REG", num(r.id), 4),
        seriesCode: str(r.series_code) || `S${String(num(r.id)).padStart(3, "0")}`,
        revNo: Math.max(1, num(r.rev_no, 1)),
        assetId: nullableInt(r.asset_id) ?? 0,
        title: str(r.title),
        mode: ["count", "interval", "usage", "specific_days"].includes(mode) ? mode : "interval",
        timesPerPeriod: nullableNum(r.times_per_period),
        periodUnit: (str(r.period_unit) || null) as PmPeriodUnit | null,
        everyN: nullableNum(r.every_n),
        intervalUnit: (str(r.interval_unit) || null) as PmIntervalUnit | null,
        specificDays:
            mode === "specific_days" && Array.isArray(rawSpecificDays)
                ? rawSpecificDays.filter((d) => Number.isInteger(d) && d >= 1 && d <= 31)
                : null,
        maxDaysPerCycle: nullableNum(r.max_days_per_cycle),
        clampToMonthEnd: r.clamp_to_month_end !== 0 && r.clamp_to_month_end !== false,
        usageEvery: nullableNum(r.usage_every),
        meterUnit: str(r.meter_unit) || null,
        meterBaseline: nullableNum(r.meter_baseline),
        meterPerDay: nullableNum(r.meter_per_day),
        defaultTechId: nullableInt(r.default_tech_id),
        defaultTechName: str(r.default_tech_name) || null,
        estMinutes: Math.max(1, num(r.est_minutes, 60)),
        lateBasis: (str(r.late_basis) === "shift" ? "shift" : "fixed") as PmLateBasis,
        checklists: Array.isArray(rawChecklists) ? rawChecklists : [],
        plannedParts: Array.isArray(rawParts) ? rawParts : [],
        notes: str(r.notes),
        effFrom: normalizeYmd(r.eff_from),
        effTo: r.eff_to ? normalizeYmd(r.eff_to) : null,
        status: ["active", "superseded", "ended"].includes(status) ? status : "active",
        reason: str(r.reason),
        endReason: str(r.end_reason) || null,
        registeredById: nullableInt(r.registered_by_id),
        registeredByName: str(r.registered_by_name) || "System",
        registeredAt: normalizeIso(r.registered_at) ?? new Date().toISOString(),
        endedByName: str(r.ended_by_name) || null,
        endedAt: normalizeIso(r.ended_at),
    };
}

function mapOccurrence(r: DirectusRecord): PmOccurrence {
    const status = str(r.status) as PmOccurrenceDbStatus;
    const rawChecklist = parseJsonField<PmChecklistResult[]>(r.checklist_results_json, []);
    const rawParts = parseJsonField<TicketPartUsage[]>(r.parts_used_json, []);
    const rawMedia = parseJsonField<MediaAttachmentInput[]>(r.media_json, []);
    const rawLogs = parseJsonField<PmOccurrenceLog[]>(r.log_json, []);
    const dueDate = normalizeYmd(r.due_date);
    return {
        id: num(r.id),
        occCode: str(r.occ_code) || padCode("PMS", num(r.id), 5),
        regId: nullableInt(r.reg_id) ?? 0,
        seriesCode: str(r.series_code),
        assetId: nullableInt(r.asset_id) ?? 0,
        dueDate,
        origDueDate: r.orig_due_date ? normalizeYmd(r.orig_due_date) : dueDate,
        dueMeter: nullableNum(r.due_meter),
        assignedTechId: nullableInt(r.assigned_tech_id),
        assignedTechName: str(r.assigned_tech_name) || null,
        status: ["planned", "inprogress", "done", "skipped"].includes(status) ? status : "planned",
        startedAt: normalizeIso(r.started_at),
        startedByName: str(r.started_by_name) || null,
        completedAt: normalizeIso(r.completed_at),
        completedById: nullableInt(r.completed_by_id),
        completedByName: str(r.completed_by_name) || null,
        actualMinutes: nullableNum(r.actual_minutes),
        completionMeter: nullableNum(r.completion_meter),
        checklistResults: Array.isArray(rawChecklist) ? rawChecklist : [],
        partsUsed: Array.isArray(rawParts) ? rawParts : [],
        remark: str(r.remark),
        media: Array.isArray(rawMedia) ? rawMedia : [],
        followUpTicketId: nullableInt(r.follow_up_ticket_id),
        skipReason: str(r.skip_reason) || null,
        logs: Array.isArray(rawLogs) ? rawLogs : [],
        createdAt: normalizeIso(r.created_at) ?? new Date().toISOString(),
        updatedAt: normalizeIso(r.updated_at) ?? new Date().toISOString(),
    };
}

function mapHoliday(r: DirectusRecord): PmHoliday {
    const type = str(r.holiday_type) as PmHolidayType;
    return {
        id: num(r.id),
        date: normalizeYmd(r.holiday_date),
        name: str(r.name),
        type: ["regular", "special", "company"].includes(type) ? type : "company",
        isBuiltIn: false,
        createdByName: str(r.created_by_name) || null,
    };
}

export async function fetchPmSnapshot(): Promise<PmSnapshot> {
    try {
        await ensureConfiguredTimeZone();
        const [regRows, occRows, holRows] = await Promise.all([
            fetchCollectionRows(COLLECTIONS.PM_REGISTRATIONS, { sort: "-registered_at" }),
            fetchCollectionRows(COLLECTIONS.PM_OCCURRENCES, { sort: "due_date" }),
            fetchOptionalRows(COLLECTIONS.PM_HOLIDAYS, { sort: "holiday_date" }),
        ]);

        const registrations = regRows.map(mapRegistration);
        const occurrences = occRows.map(mapOccurrence);
        const customHolidays = holRows.map(mapHoliday);

        // Merge built-in PH 2026-2027 holidays with custom DB holidays (DB overrides same date)
        const byDate = new Map<string, PmHoliday>();
        for (const h of BUILTIN_PH_HOLIDAYS) {
            byDate.set(h.date, h);
        }
        for (const h of customHolidays) {
            byDate.set(h.date, h);
        }
        const holidays = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));

        return { registrations, occurrences, holidays };
    } catch (err) {
        wrapPmError(err);
    }
}

async function generateAndInsertOccurrences(
    reg: PmRegistration,
    fromYmd: string,
    actorName: string,
    options: { skipFirst?: boolean; startMeter?: number | null } = {}
): Promise<PmOccurrence[]> {
    const horizonYmd = addDaysYmdLocal(todayYmd(), 366);
    const untilYmd = reg.effTo && reg.effTo < horizonYmd ? reg.effTo : horizonYmd;
    const dates = generateScheduleDates(reg, fromYmd, untilYmd, Boolean(options.skipFirst));
    if (dates.length === 0) return [];

    const existingOccRows = await fetchOptionalRows(COLLECTIONS.PM_OCCURRENCES, {
        fields: "occ_code",
    });
    let seq = nextSequence(
        existingOccRows.map((r) => str(r.occ_code)),
        "PMS"
    );

    const nowIso = new Date().toISOString();
    const nowSql = toMysqlDateTime();
    const created: PmOccurrence[] = [];

    for (const dueDate of dates) {
        const occCode = padCode("PMS", seq++, 5);
        const dueMeter =
            reg.mode === "usage"
                ? (options.startMeter ?? reg.meterBaseline ?? 0) + (reg.usageEvery ?? 0)
                : null;
        const row = await createItem(COLLECTIONS.PM_OCCURRENCES, {
            occ_code: occCode,
            reg_id: reg.id,
            series_code: reg.seriesCode,
            asset_id: reg.assetId,
            due_date: dueDate,
            orig_due_date: dueDate,
            due_meter: dueMeter,
            assigned_tech_id: reg.defaultTechId,
            assigned_tech_name: reg.defaultTechName,
            status: "planned",
            log_json: [
                {
                    at: nowIso,
                    by: actorName,
                    message: `Scheduled from ${reg.regCode} (rev ${reg.revNo})`,
                },
            ],
            created_at: nowSql,
            updated_at: nowSql,
        });
        created.push(mapOccurrence(row));
    }
    return created;
}

export async function createPmRegistration(
    input: CreatePmRegistrationPayload,
    actor: AuthenticatedActor
): Promise<PmRegistration> {
    try {
        await ensureConfiguredTimeZone();
        const existingRows = await fetchOptionalRows(COLLECTIONS.PM_REGISTRATIONS, {
            fields: "reg_code,series_code",
        });
        const regSeq = nextSequence(
            existingRows.map((r) => str(r.reg_code)),
            "REG"
        );
        const seriesSeq = nextSequence(
            existingRows.map((r) => str(r.series_code)),
            "S"
        );

        const regCode = padCode("REG", regSeq, 4);
        const seriesCode = `S${String(seriesSeq).padStart(3, "0")}`;
        const checklists = normalizeChecklists(input.checklists);
        const nowSql = toMysqlDateTime();

        const createdRow = await createItem(COLLECTIONS.PM_REGISTRATIONS, {
            reg_code: regCode,
            series_code: seriesCode,
            rev_no: 1,
            asset_id: input.assetId,
            title: input.title,
            mode: input.mode,
            times_per_period: input.mode === "count" ? input.timesPerPeriod ?? 1 : null,
            period_unit: input.mode === "count" ? input.periodUnit ?? "year" : null,
            every_n:
                input.mode === "interval" || input.mode === "specific_days"
                    ? input.everyN ?? 1
                    : null,
            interval_unit:
                input.mode === "interval"
                    ? input.intervalUnit ?? "months"
                    : input.mode === "specific_days"
                      ? "months"
                      : null,
            specific_days_json:
                input.mode === "specific_days" ? input.specificDays ?? [] : null,
            max_days_per_cycle:
                input.mode === "specific_days" ? input.maxDaysPerCycle ?? 2 : null,
            clamp_to_month_end:
                input.mode === "specific_days"
                    ? input.clampToMonthEnd !== false
                        ? 1
                        : 0
                    : 1,
            usage_every: input.mode === "usage" ? input.usageEvery ?? 1000 : null,
            meter_unit: input.mode === "usage" ? input.meterUnit ?? "run hours" : null,
            meter_baseline: input.mode === "usage" ? input.meterBaseline ?? 0 : null,
            meter_per_day: input.mode === "usage" ? input.meterPerDay ?? null : null,
            default_tech_id: input.defaultTechId ?? null,
            default_tech_name: input.defaultTechName || null,
            est_minutes: input.estMinutes,
            late_basis: input.mode === "usage" ? "shift" : input.lateBasis,
            checklists_json: checklists,
            planned_parts_json: input.plannedParts,
            notes: input.notes || null,
            eff_from: input.effFrom,
            eff_to: null,
            status: "active",
            reason: input.reason || "Initial registration",
            registered_by_id: actor.id,
            registered_by_name: actor.name,
            registered_at: nowSql,
        });

        const reg = mapRegistration(createdRow);
        await generateAndInsertOccurrences(reg, reg.effFrom, actor.name, {
            startMeter: reg.meterBaseline,
        });
        return reg;
    } catch (err) {
        wrapPmError(err);
    }
}

export async function patchPmRegistration(
    regId: number,
    input: PmRegistrationPatchPayload,
    actor: AuthenticatedActor
): Promise<PmRegistration> {
    try {
        await ensureConfiguredTimeZone();
        const existingRow = await fetchItemById(COLLECTIONS.PM_REGISTRATIONS, regId);
        if (!existingRow) {
            throw new BreakdownServiceError("PM registration not found.", 404);
        }
        const current = mapRegistration(existingRow);
        if (current.status !== "active") {
            throw new BreakdownServiceError(
                "Only active PM registrations can be changed or ended.",
                409
            );
        }

        const nowSql = toMysqlDateTime();

        if (input.action === "end") {
            if (input.endDate < current.effFrom) {
                throw new BreakdownServiceError(
                    "End date cannot be earlier than the registration start date.",
                    400
                );
            }
            const updatedRow = await updateItem(COLLECTIONS.PM_REGISTRATIONS, regId, {
                status: "ended",
                eff_to: input.endDate,
                end_reason: input.endReason,
                ended_by_name: actor.name,
                ended_at: nowSql,
            });

            // Remove planned occurrences strictly after endDate
            const occRows = await fetchOptionalRows(COLLECTIONS.PM_OCCURRENCES, {
                "filter[reg_id][_eq]": String(regId),
                "filter[status][_eq]": "planned",
            });
            for (const o of occRows) {
                const due = normalizeYmd(o.due_date);
                if (due > input.endDate) {
                    await deleteItem(COLLECTIONS.PM_OCCURRENCES, num(o.id));
                }
            }
            return mapRegistration(updatedRow);
        }

        // action === "revise"
        if (input.effFrom <= current.effFrom) {
            throw new BreakdownServiceError(
                `Effective date must be after the current revision start date (${current.effFrom}).`,
                400
            );
        }

        // Mark current revision superseded
        await updateItem(COLLECTIONS.PM_REGISTRATIONS, regId, {
            status: "superseded",
            eff_to: addDaysYmdLocal(input.effFrom, -1),
        });

        // Remove planned occurrences on/after new effFrom for this series
        const plannedRows = await fetchOptionalRows(COLLECTIONS.PM_OCCURRENCES, {
            "filter[series_code][_eq]": current.seriesCode,
            "filter[status][_eq]": "planned",
        });
        for (const o of plannedRows) {
            const due = normalizeYmd(o.due_date);
            if (due >= input.effFrom) {
                await deleteItem(COLLECTIONS.PM_OCCURRENCES, num(o.id));
            }
        }

        const existingRows = await fetchOptionalRows(COLLECTIONS.PM_REGISTRATIONS, {
            fields: "reg_code",
        });
        const regSeq = nextSequence(
            existingRows.map((r) => str(r.reg_code)),
            "REG"
        );
        const regCode = padCode("REG", regSeq, 4);
        const checklists = normalizeChecklists(input.checklists);

        const newRow = await createItem(COLLECTIONS.PM_REGISTRATIONS, {
            reg_code: regCode,
            series_code: current.seriesCode,
            rev_no: current.revNo + 1,
            asset_id: current.assetId,
            title: input.title,
            mode: input.mode,
            times_per_period: input.mode === "count" ? input.timesPerPeriod ?? 1 : null,
            period_unit: input.mode === "count" ? input.periodUnit ?? "year" : null,
            every_n:
                input.mode === "interval" || input.mode === "specific_days"
                    ? input.everyN ?? 1
                    : null,
            interval_unit:
                input.mode === "interval"
                    ? input.intervalUnit ?? "months"
                    : input.mode === "specific_days"
                      ? "months"
                      : null,
            specific_days_json:
                input.mode === "specific_days" ? input.specificDays ?? [] : null,
            max_days_per_cycle:
                input.mode === "specific_days" ? input.maxDaysPerCycle ?? 2 : null,
            clamp_to_month_end:
                input.mode === "specific_days"
                    ? input.clampToMonthEnd !== false
                        ? 1
                        : 0
                    : 1,
            usage_every: input.mode === "usage" ? input.usageEvery ?? 1000 : null,
            meter_unit: input.mode === "usage" ? input.meterUnit ?? "run hours" : null,
            meter_baseline: input.mode === "usage" ? input.meterBaseline ?? current.meterBaseline ?? 0 : null,
            meter_per_day: input.mode === "usage" ? input.meterPerDay ?? current.meterPerDay : null,
            default_tech_id: input.defaultTechId ?? null,
            default_tech_name: input.defaultTechName || null,
            est_minutes: input.estMinutes,
            late_basis: input.mode === "usage" ? "shift" : input.lateBasis,
            checklists_json: checklists,
            planned_parts_json: input.plannedParts,
            notes: input.notes || null,
            eff_from: input.effFrom,
            eff_to: null,
            status: "active",
            reason: input.reason,
            registered_by_id: actor.id,
            registered_by_name: actor.name,
            registered_at: nowSql,
        });

        const nextReg = mapRegistration(newRow);
        await generateAndInsertOccurrences(nextReg, nextReg.effFrom, actor.name, {
            startMeter: nextReg.meterBaseline,
        });
        return nextReg;
    } catch (err) {
        wrapPmError(err);
    }
}

async function deductPartsForPmCompletion(
    occ: PmOccurrence,
    partsUsedInput: PmPlannedPart[],
    technicianName: string,
    actorName: string
): Promise<TicketPartUsage[]> {
    if (partsUsedInput.length === 0) return [];

    const nowSql = toMysqlDateTime();
    const resolved: TicketPartUsage[] = [];

    // Fetch parts and technician custody rows
    const [partRows, custodyRows] = await Promise.all([
        fetchCollectionRows(COLLECTIONS.SPARE_PARTS),
        fetchOptionalRows(COLLECTIONS.SPARE_PART_CUSTODY),
    ]);

    const partById = new Map<number, DirectusRecord>();
    for (const p of partRows) partById.set(num(p.id), p);

    for (const line of partsUsedInput) {
        const partRow = partById.get(line.partId);
        if (!partRow) {
            throw new BreakdownServiceError(`Spare part #${line.partId} was not found.`, 400);
        }
        const storeroomQty = num(partRow.storeroom_qty);
        const custRow = custodyRows.find(
            (c) => num(c.part_id) === line.partId && str(c.technician_name) === technicianName
        );
        const custQty = custRow ? Math.max(0, num(custRow.qty)) : 0;

        if (custQty + storeroomQty < line.qty) {
            throw new BreakdownServiceError(
                `Insufficient stock for ${str(partRow.item_code)} (${str(partRow.name)}): need ${line.qty}, available ${custQty + storeroomQty}.`,
                409
            );
        }

        const fromCustody = Math.min(custQty, line.qty);
        const fromStoreroom = line.qty - fromCustody;

        if (fromCustody > 0 && custRow) {
            await updateItem(COLLECTIONS.SPARE_PART_CUSTODY, num(custRow.id), {
                qty: custQty - fromCustody,
                updated_at: nowSql,
            });
            custRow.qty = custQty - fromCustody;
            await createItem(COLLECTIONS.SPARE_PART_MOVEMENTS, {
                part_id: line.partId,
                movement_type: "memo",
                movement_kind: "used",
                qty: fromCustody,
                unit_cost: num(partRow.unit_cost),
                ref_code: occ.occCode,
                ticket_id: null,
                asset_id: occ.assetId,
                from_custody: 1,
                actor_name: technicianName || actorName,
                issued_by_name: null,
                note: `Used on PM ${occ.occCode} (from custody)`,
                moved_at: nowSql,
            });
        }

        if (fromStoreroom > 0) {
            const newStoreroom = storeroomQty - fromStoreroom;
            await updateItem(COLLECTIONS.SPARE_PARTS, line.partId, {
                storeroom_qty: newStoreroom,
                updated_at: nowSql,
            });
            partRow.storeroom_qty = newStoreroom;
            await createItem(COLLECTIONS.SPARE_PART_MOVEMENTS, {
                part_id: line.partId,
                movement_type: "out",
                movement_kind: "used",
                qty: fromStoreroom,
                unit_cost: num(partRow.unit_cost),
                ref_code: occ.occCode,
                ticket_id: null,
                asset_id: occ.assetId,
                from_custody: 0,
                actor_name: technicianName || actorName,
                issued_by_name: null,
                note: `Used on PM ${occ.occCode} (from storeroom)`,
                moved_at: nowSql,
            });
        }

        resolved.push({
            partId: line.partId,
            itemCode: str(partRow.item_code),
            partName: str(partRow.name),
            unit: str(partRow.unit) || "pcs",
            qty: line.qty,
            unitCost: num(partRow.unit_cost),
        });
    }

    return resolved;
}

export async function patchPmOccurrence(
    occId: number,
    input: PmOccurrencePatchPayload,
    actor: AuthenticatedActor
): Promise<{ occurrence: PmOccurrence; followUpTicketNo: string | null }> {
    try {
        const existingRow = await fetchItemById(COLLECTIONS.PM_OCCURRENCES, occId);
        if (!existingRow) {
            throw new BreakdownServiceError("Scheduled PM occurrence not found.", 404);
        }
        const occ = mapOccurrence(existingRow);
        const nowIso = new Date().toISOString();
        const nowSql = toMysqlDateTime();
        const logs: PmOccurrenceLog[] = [...occ.logs];

        if (input.action === "start") {
            if (occ.status !== "planned") {
                throw new BreakdownServiceError("Only planned PMs can be started.", 409);
            }
            logs.push({
                at: nowIso,
                by: actor.name,
                message: `PM started by ${actor.name}`,
            });
            const updated = await updateItem(COLLECTIONS.PM_OCCURRENCES, occId, {
                status: "inprogress",
                started_at: nowSql,
                started_by_name: actor.name,
                log_json: logs,
                updated_at: nowSql,
            });
            return { occurrence: mapOccurrence(updated), followUpTicketNo: null };
        }

        if (input.action === "move") {
            if (occ.status !== "planned") {
                throw new BreakdownServiceError("Only planned PMs can be moved.", 409);
            }
            logs.push({
                at: nowIso,
                by: actor.name,
                message: `Moved from ${occ.dueDate} to ${input.newDueDate} — ${input.reason}`,
            });
            const updated = await updateItem(COLLECTIONS.PM_OCCURRENCES, occId, {
                due_date: input.newDueDate,
                log_json: logs,
                updated_at: nowSql,
            });
            return { occurrence: mapOccurrence(updated), followUpTicketNo: null };
        }

        if (input.action === "reassign") {
            if (occ.status === "done" || occ.status === "skipped") {
                throw new BreakdownServiceError("Completed or skipped PMs cannot be reassigned.", 409);
            }
            logs.push({
                at: nowIso,
                by: actor.name,
                message: input.techName
                    ? `Reassigned to ${input.techName} by ${actor.name}`
                    : `Unassigned by ${actor.name}`,
            });
            const updated = await updateItem(COLLECTIONS.PM_OCCURRENCES, occId, {
                assigned_tech_id: input.techId ?? null,
                assigned_tech_name: input.techName || null,
                log_json: logs,
                updated_at: nowSql,
            });
            return { occurrence: mapOccurrence(updated), followUpTicketNo: null };
        }

        if (input.action === "skip") {
            if (occ.status !== "planned") {
                throw new BreakdownServiceError("Only planned PMs can be skipped.", 409);
            }
            logs.push({
                at: nowIso,
                by: actor.name,
                message: `Skipped by ${actor.name} — ${input.reason}`,
            });
            const updated = await updateItem(COLLECTIONS.PM_OCCURRENCES, occId, {
                status: "skipped",
                skip_reason: input.reason,
                log_json: logs,
                updated_at: nowSql,
            });
            return { occurrence: mapOccurrence(updated), followUpTicketNo: null };
        }

        // action === "complete"
        if (occ.status === "done" || occ.status === "skipped") {
            throw new BreakdownServiceError("This PM occurrence is already closed.", 409);
        }

        const issues = input.checklistResults.filter((c) => !c.ok);
        for (const issue of issues) {
            if (!issue.note.trim()) {
                throw new BreakdownServiceError(
                    `Add a note for checklist issue: "${issue.item}".`,
                    400
                );
            }
        }

        const techName = occ.assignedTechName || actor.name;
        const resolvedParts = await deductPartsForPmCompletion(
            occ,
            input.partsUsed,
            techName,
            actor.name
        );

        let followUpTicketId: number | null = null;
        let followUpTicketNo: string | null = null;
        if (input.createFollowUpTicket && issues.length > 0) {
            const issueLines = issues
                .map((i) => `- [${i.checklist}] ${i.item}: ${i.note}`)
                .join("\n");
            const createdTicket = await createManualTicket(
                {
                    assetId: occ.assetId,
                    category: "Preventive Maintenance Finding",
                    severity: "Minor",
                    productionStopped: false,
                    description: `Issues found during PM ${occ.occCode}:\n${issueLines}`,
                    media: input.media,
                },
                actor
            );
            followUpTicketId = createdTicket.id;
            followUpTicketNo = createdTicket.ticketNo;
            logs.push({
                at: nowIso,
                by: actor.name,
                message: `Created follow-up Minor ticket ${createdTicket.ticketNo} for ${issues.length} checklist issue(s)`,
            });
        }

        logs.push({
            at: nowIso,
            by: actor.name,
            message: `Completed by ${actor.name} (${input.actualMinutes} min${
                issues.length ? `, ${issues.length} issue(s)` : ", all checks OK"
            })`,
        });

        const updated = await updateItem(COLLECTIONS.PM_OCCURRENCES, occId, {
            status: "done",
            started_at: occ.startedAt ? toMysqlDateTime(new Date(occ.startedAt)) : nowSql,
            started_by_name: occ.startedByName || actor.name,
            completed_at: nowSql,
            completed_by_id: actor.id,
            completed_by_name: actor.name,
            actual_minutes: input.actualMinutes,
            completion_meter: input.completionMeter ?? null,
            checklist_results_json: input.checklistResults,
            parts_used_json: resolvedParts,
            remark: input.remark || null,
            media_json: input.media,
            follow_up_ticket_id: followUpTicketId,
            log_json: logs,
            updated_at: nowSql,
        });

        // Handle post-completion scheduling (usage-based next occurrence OR late shift)
        const regRow = await fetchItemById(COLLECTIONS.PM_REGISTRATIONS, occ.regId);
        if (regRow) {
            const reg = mapRegistration(regRow);
            if (reg.status === "active") {
                const completedYmd = todayYmd();
                if (reg.mode === "usage") {
                    const baseMeter = input.completionMeter ?? occ.dueMeter ?? reg.meterBaseline ?? 0;
                    await generateAndInsertOccurrences(reg, completedYmd, actor.name, {
                        skipFirst: true,
                        startMeter: baseMeter,
                    });
                } else if (reg.lateBasis === "shift" && completedYmd > occ.dueDate) {
                    const futureRows = await fetchOptionalRows(COLLECTIONS.PM_OCCURRENCES, {
                        "filter[reg_id][_eq]": String(reg.id),
                        "filter[status][_eq]": "planned",
                    });
                    for (const f of futureRows) {
                        if (normalizeYmd(f.due_date) > occ.dueDate) {
                            await deleteItem(COLLECTIONS.PM_OCCURRENCES, num(f.id));
                        }
                    }
                    await generateAndInsertOccurrences(reg, completedYmd, actor.name, {
                        skipFirst: true,
                    });
                }
            }
        }

        return { occurrence: mapOccurrence(updated), followUpTicketNo };
    } catch (err) {
        wrapPmError(err);
    }
}

export async function createPmHoliday(
    input: CreatePmHolidayPayload,
    actor: AuthenticatedActor
): Promise<PmHoliday> {
    try {
        await ensureConfiguredTimeZone();
        const existing = await fetchOptionalRows(COLLECTIONS.PM_HOLIDAYS, {
            "filter[holiday_date][_eq]": input.date,
        });
        if (existing.length > 0) {
            const updated = await updateItem(COLLECTIONS.PM_HOLIDAYS, num(existing[0].id), {
                name: input.name,
                holiday_type: input.type,
            });
            return mapHoliday(updated);
        }
        const created = await createItem(COLLECTIONS.PM_HOLIDAYS, {
            holiday_date: input.date,
            name: input.name,
            holiday_type: input.type,
            created_by_name: actor.name,
            created_at: toMysqlDateTime(),
        });
        return mapHoliday(created);
    } catch (err) {
        wrapPmError(err);
    }
}

export async function deletePmHoliday(holidayId: number): Promise<void> {
    try {
        await ensureConfiguredTimeZone();
        await deleteItem(COLLECTIONS.PM_HOLIDAYS, holidayId);
    } catch (err) {
        wrapPmError(err);
    }
}
