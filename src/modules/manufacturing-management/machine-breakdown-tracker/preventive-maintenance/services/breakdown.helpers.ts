import {
    API_BASE,
    SEVERITY_CONFIG,
    SLA_TARGETS,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.constants";
import type {
    BreakdownTicket,
    EstimatedLoss,
    MachineItem,
    MachineLiveStatus,
    OverdueInfo,
    RepeatInfo,
    RouteImpact,
    RoutingInfo,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";

const MIN_MS = 60_000;
const HR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HR_MS;

export function parseTs(iso: string | null | undefined): number {
    if (!iso) return 0;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : 0;
}

export function isTicketOpen(ticket: Pick<BreakdownTicket, "stage">): boolean {
    return ticket.stage !== "resolved";
}

export function getDowntimeMs(
    ticket: Pick<BreakdownTicket, "reportedAt" | "resolvedAt">,
    nowMs = Date.now()
): number {
    const start = parseTs(ticket.reportedAt);
    if (!start) return 0;
    const end = ticket.resolvedAt ? parseTs(ticket.resolvedAt) : nowMs;
    return Math.max(0, end - start);
}

export function findOpenTicketForMachine(
    assetId: number,
    tickets: BreakdownTicket[]
): BreakdownTicket | null {
    return tickets.find((t) => t.assetId === assetId && isTicketOpen(t)) ?? null;
}

export function deriveMachineStatus(
    openTicket: BreakdownTicket | null
): MachineLiveStatus {
    if (!openTicket) return "running";
    if (openTicket.stage === "inrepair") return "repair";
    if (openTicket.stage === "verify") return "verify";
    return openTicket.productionStopped ? "down" : "degraded";
}

export function getRoutesForMachine(
    machine: Pick<MachineItem, "workCenterId" | "workCenterActive">,
    routes: RoutingInfo[]
): RoutingInfo[] {
    if (!machine.workCenterId || !machine.workCenterActive) return [];
    return routes.filter((r) => r.steps.includes(machine.workCenterId as number));
}

export function getStationCapacityFactor(machine: MachineItem | undefined): number {
    if (!machine || !machine.workCenterActive) return 1;
    if (machine.status === "maintenance") return 1; // Planned PM is not a halt
    if (machine.status === "running") return 1;
    if (machine.status === "degraded") return 0.5;
    return 0; // down, repair, verify
}

export function computeHaltedRouteCount(
    machines: MachineItem[],
    routes: RoutingInfo[]
): number {
    const byWorkCenter = new Map<number, MachineItem>();
    for (const m of machines) {
        if (m.workCenterId) byWorkCenter.set(m.workCenterId, m);
    }
    let halted = 0;
    for (const route of routes) {
        const isHalted = route.steps.some((wcId) => {
            const machine = byWorkCenter.get(wcId);
            return machine ? getStationCapacityFactor(machine) === 0 : false;
        });
        if (isHalted) halted++;
    }
    return halted;
}

export interface SummarizedRoute {
    code: string;
    productName: string;
    count: number;
}

export function summarizeImpactedRoutes(routes: RoutingInfo[]): SummarizedRoute[] {
    const map = new Map<string, SummarizedRoute>();
    for (const r of routes) {
        const key = `${r.code}::${r.productName}`;
        const cur = map.get(key);
        if (cur) cur.count += 1;
        else map.set(key, { code: r.code, productName: r.productName, count: 1 });
    }
    return Array.from(map.values());
}

export function computeRouteImpact(
    ticket: BreakdownTicket,
    machine: MachineItem | undefined,
    routes: RoutingInfo[]
): RouteImpact {
    if (!machine || !isTicketOpen(ticket)) {
        return { level: 0, routes: [], text: "" };
    }
    const impactedRoutes = getRoutesForMachine(machine, routes);
    if (impactedRoutes.length === 0) {
        return { level: 0, routes: [], text: "" };
    }
    const factor = getStationCapacityFactor(machine);
    const summarized = summarizeImpactedRoutes(impactedRoutes);
    const shortCodes = summarized
        .slice(0, 3)
        .map((s) => (s.count > 1 ? `${s.code} (×${s.count})` : s.code))
        .join(", ");
    const suffix =
        summarized.length > 3 ? ` +${summarized.length - 3} more` : "";
    if (factor === 0) {
        return { level: 2, routes: impactedRoutes, text: `Halts ${shortCodes}${suffix}` };
    }
    if (factor < 1) {
        return { level: 1, routes: impactedRoutes, text: `Slows ${shortCodes}${suffix}` };
    }
    return { level: 0, routes: impactedRoutes, text: "" };
}

export function computeEstimatedLoss(
    ticket: BreakdownTicket,
    machine: MachineItem | undefined,
    nowMs = Date.now()
): EstimatedLoss | null {
    if (!machine || !machine.workCenterId || !machine.workCenterActive) return null;
    if (machine.capacityPerHour <= 0 && machine.overheadCostPerHour <= 0) return null;
    const hours = getDowntimeMs(ticket, nowMs) / HR_MS;
    const factor = ticket.productionStopped ? 1 : 0.5;
    return {
        units: Math.round(machine.capacityPerHour * hours * factor),
        overheadCost: machine.overheadCostPerHour * hours,
        workCenterName: machine.workCenterName || `WS-${machine.workCenterId}`,
        capacityPerHour: machine.capacityPerHour,
        overheadCostPerHour: machine.overheadCostPerHour,
    };
}

export function computeOverdueInfo(
    ticket: BreakdownTicket,
    nowMs = Date.now()
): OverdueInfo | null {
    if (!isTicketOpen(ticket)) return null;
    const reportedMs = parseTs(ticket.reportedAt);
    if (!reportedMs) return null;
    const sla = SLA_TARGETS[ticket.severity];
    const ageMinutes = (nowMs - reportedMs) / MIN_MS;
    if (!ticket.acknowledgedAt && ageMinutes > sla.ackMinutes) {
        return {
            kind: "ack",
            short: "Not acknowledged",
            text: `Not acknowledged within ${sla.ackMinutes} min target`,
        };
    }
    if (ticket.stage !== "verify" && ageMinutes > sla.fixMinutes) {
        const targetLabel = formatDurationShort(sla.fixMinutes * MIN_MS);
        return {
            kind: "fix",
            short: `Over ${targetLabel}`,
            text: `Not back running within ${targetLabel} target`,
        };
    }
    return null;
}

export function computeRepeatInfo(
    ticket: BreakdownTicket,
    allTickets: BreakdownTicket[]
): RepeatInfo | null {
    const keyOf = (t: BreakdownTicket) =>
        (t.sfeReason || t.category || "").trim().toLowerCase();
    const myKey = keyOf(ticket);
    const myReported = parseTs(ticket.reportedAt);
    if (!myKey || !myReported) return null;

    const previous = allTickets
        .filter((other) => {
            if (other.id === ticket.id || other.assetId !== ticket.assetId) return false;
            if (!other.resolvedAt || keyOf(other) !== myKey) return false;
            const resolvedMs = parseTs(other.resolvedAt);
            return resolvedMs > 0 && resolvedMs < myReported && myReported - resolvedMs <= 7 * DAY_MS;
        })
        .sort((a, b) => parseTs(b.resolvedAt) - parseTs(a.resolvedAt));

    if (previous.length === 0) return null;
    const latest = previous[0];
    return {
        previousTicketId: latest.id,
        previousTicketNo: latest.ticketNo,
        previousRootCause: latest.rootCause,
        previousActionTaken: latest.actionTaken,
        count: previous.length + 1,
    };
}

export function computeConditionReviewReasons(
    assetId: number,
    allTickets: BreakdownTicket[],
    nowMs = Date.now()
): string[] | null {
    const cutoff = nowMs - 30 * DAY_MS;
    const recent = allTickets.filter(
        (t) => t.assetId === assetId && parseTs(t.reportedAt) >= cutoff
    );
    const repeats = recent.filter((t) => computeRepeatInfo(t, allTickets) !== null).length;
    const reasons: string[] = [];
    if (repeats >= 2) reasons.push(`${repeats} repeat breakdowns in 30 days`);
    if (recent.length >= 8) reasons.push(`${recent.length} breakdowns in 30 days`);
    return reasons.length > 0 ? reasons : null;
}

export function machineSearchKey(m: MachineItem): string {
    return [
        m.name,
        m.itemType,
        m.classification,
        m.serial,
        m.barcode,
        m.departmentName,
        m.workCenterName || "",
    ]
        .join(" ")
        .toLowerCase();
}

export function stationLabel(machine: Pick<MachineItem, "workCenterName" | "workCenterActive">): string {
    if (!machine.workCenterName) return "No work station";
    return machine.workCenterActive
        ? machine.workCenterName
        : `${machine.workCenterName} (inactive)`;
}

export function ordinal(n: number): string {
    const mod100 = n % 100;
    const suffixes = ["th", "st", "nd", "rd"];
    const suffix = suffixes[(mod100 - 20) % 10] || suffixes[mod100] || "th";
    return `${n}${suffix}`;
}

export interface ParsedSfeMessage {
    step: string | null;
    reason: string | null;
    yieldPcs: string | null;
    jobOrderNo: string | null;
    attachments: string | null;
    cleanText: string;
}

export function parseSfeMessage(raw: string | null | undefined): ParsedSfeMessage {
    const text = (raw ?? "").trim();
    if (!text) {
        return {
            step: null,
            reason: null,
            yieldPcs: null,
            jobOrderNo: null,
            attachments: null,
            cleanText: "",
        };
    }

    const stepMatch = /Halted at step\s+([^.|,]+)/i.exec(text);
    const yieldMatch = /(?:Reported yield:\s*|yield at halt\s+)(\d+(?:,\d+)*(?:\.\d+)?)\s*(?:pcs)?/i.exec(text);
    const joMatch = /\b(JO-[A-Z0-9-]+)\b/i.exec(text);
    const attachMatch = /(\d+\s+attachment\(s\))/i.exec(text);

    let reason: string | null = null;
    const reasonMatch = /Reason:\s*(.+)$/i.exec(text);
    if (reasonMatch) {
        reason = reasonMatch[1]
            .replace(/,?\s*yield at halt\s+\d+[^,)]*/gi, "")
            .replace(/,?\s*\bJO-[A-Z0-9-]+\b/gi, "")
            .replace(/,?\s*\d+\s+attachment\(s\)/gi, "")
            .replace(/\)\s*$/, "")
            .trim();
    }

    const cleanText =
        reason ||
        text
            .replace(/^Workflow action:\s*[^|]+\|\s*/i, "")
            .replace(/^\(|\)$/g, "")
            .trim();

    return {
        step: stepMatch ? stepMatch[1].trim() : null,
        reason: reason || null,
        yieldPcs: yieldMatch ? `${Number(yieldMatch[1].replace(/,/g, "")).toLocaleString()} pcs` : null,
        jobOrderNo: joMatch ? joMatch[1].toUpperCase() : null,
        attachments: attachMatch ? attachMatch[1] : null,
        cleanText,
    };
}

export type ActivityKind = "sfe" | "stage" | "assign" | "parts" | "remark" | "other";

export interface ParsedActivityLog {
    kind: ActivityKind;
    headline: string;
    detail: string | null;
    chips: string[];
}

export function parseActivityLog(message: string): ParsedActivityLog {
    const msg = (message ?? "").replace(/\s*\[sfe:#\d+\]\s*/gi, "").trim();

    if (/^SFE halt attached/i.test(msg) || /^Pulled from Shop Floor Execution/i.test(msg)) {
        const headline = /^SFE halt attached/i.test(msg)
            ? "SFE halt attached"
            : "Pulled from Shop Floor Execution";
        const parsed = parseSfeMessage(msg);
        const chips: string[] = [];
        if (parsed.jobOrderNo) chips.push(parsed.jobOrderNo);
        if (parsed.step) chips.push(`Step: ${parsed.step}`);
        if (parsed.yieldPcs) chips.push(`Yield: ${parsed.yieldPcs}`);
        if (parsed.attachments) chips.push(parsed.attachments);
        return {
            kind: "sfe",
            headline,
            detail: parsed.reason || null,
            chips,
        };
    }

    if (/^(Verified|Acknowledged|Repair started|Repair done|Reopened|Not fixed|Moved back)/i.test(msg)) {
        return { kind: "stage", headline: msg, detail: null, chips: [] };
    }
    if (/^(Assigned to|Unassigned)/i.test(msg)) {
        return { kind: "assign", headline: msg, detail: null, chips: [] };
    }
    if (/part|returned to storeroom/i.test(msg)) {
        return { kind: "parts", headline: msg, detail: null, chips: [] };
    }
    if (/^Remark by/i.test(msg)) {
        const [head, ...rest] = msg.split(": ");
        return {
            kind: "remark",
            headline: head,
            detail: rest.length > 0 ? rest.join(": ") : null,
            chips: [],
        };
    }
    return { kind: "other", headline: msg, detail: null, chips: [] };
}

export function formatDayGroupLabel(iso: string, nowMs = Date.now()): string {
    const ts = parseTs(iso);
    if (!ts) return "Earlier";
    const d = new Date(ts);
    const now = new Date(nowMs);
    const sameDay = (a: Date, b: Date) =>
        a.getFullYear() === b.getFullYear() &&
        a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate();
    if (sameDay(d, now)) return "Today";
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (sameDay(d, yesterday)) return "Yesterday";
    return d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

export function formatDuration(ms: number): string {
    const safe = Math.max(0, ms);
    const totalSeconds = Math.floor(safe / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours >= 48) {
        return `${Math.floor(hours / 24)}d ${hours % 24}h`;
    }
    if (hours > 0) {
        return `${hours}h ${String(minutes).padStart(2, "0")}m`;
    }
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

export function formatDurationShort(ms: number): string {
    const minutes = Math.round(Math.max(0, ms) / MIN_MS);
    if (minutes >= 60) {
        return `${(minutes / 60).toFixed(1)} h`;
    }
    return `${minutes} min`;
}

export function formatHours(ms: number): string {
    return (Math.max(0, ms) / HR_MS).toFixed(1);
}

export function formatPeso(amount: number): string {
    return `₱${Math.round(amount).toLocaleString("en-PH")}`;
}

export function formatClock(iso: string | null | undefined): string {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function formatStamp(iso: string | null | undefined, nowMs = Date.now()): string {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const nowDate = new Date(nowMs);
    if (nowMs - d.getTime() < DAY_MS && d.getDate() === nowDate.getDate()) {
        return formatClock(iso);
    }
    const datePart = d.toLocaleDateString([], { month: "short", day: "numeric" });
    return `${datePart} ${formatClock(iso)}`;
}

export function mediaFileUrl(directusFileId: string): string {
    return `${API_BASE}/media?id=${encodeURIComponent(directusFileId)}`;
}

export function severityRank(severity: BreakdownTicket["severity"]): number {
    return SEVERITY_CONFIG[severity].rank;
}
