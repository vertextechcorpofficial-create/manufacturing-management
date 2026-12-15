"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    Camera,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Clock,
    History,
    Loader2,
    MessageSquare,
    Play,
    Plus,
    Trash2,
    UserCheck,
    Wrench,
    X,
    Zap,
} from "lucide-react";
import { toast } from "sonner";
import {
    BOARD_COLUMNS,
    ROOT_CAUSES,
    SEVERITY_CONFIG,
    SLA_TARGETS,
    STAGE_INDEX,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.constants";
import {
    computeEstimatedLoss,
    computeOverdueInfo,
    computeRepeatInfo,
    computeRouteImpact,
    formatClock,
    formatDayGroupLabel,
    formatDuration,
    formatDurationShort,
    formatPeso,
    formatStamp,
    getDowntimeMs,
    mediaFileUrl,
    ordinal,
    parseActivityLog,
    parseSfeMessage,
    parseTs,
    stationLabel,
    summarizeImpactedRoutes,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.helpers";
import type {
    BreakdownTicket,
    MachineItem,
    MediaAttachmentInput,
    RoutingInfo,
    TechnicianOption,
    TicketMedia,
    TicketStage,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type { TicketPatchInput } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.schema";
import type { TicketOpenMode } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/ticket-open-mode";
import type { SparePartsSnapshot } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";
import {
    availableForTechnician,
    custodyForTechnician,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.helpers";
import {
    SearchableCombobox,
    type ComboboxOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/components/shared/SearchableCombobox";

interface DraftPart {
    partId: number;
    itemCode: string;
    partName: string;
    unit: string;
    qty: number;
    unitCost: number;
}

interface TicketModalProps {
    ticket: BreakdownTicket | null;
    machine: MachineItem | undefined;
    allTickets: BreakdownTicket[];
    routes: RoutingInfo[];
    technicians: TechnicianOption[];
    spareParts: SparePartsSnapshot;
    nowMs: number;
    initialMode?: TicketOpenMode;
    viewOnly?: boolean;
    onClose: () => void;
    onPatchTicket: (ticketId: number, input: TicketPatchInput) => Promise<BreakdownTicket>;
    onUploadMedia: (file: File) => Promise<MediaAttachmentInput>;
    onRefreshSfe: () => Promise<void>;
    onOpenTicket: (ticketId: number) => void;
    onOpenMachine: (machineId: number) => void;
    onOpenMedia: (media: TicketMedia) => void;
}

type ModalTab = "details" | "repair" | "activity";

const PRIMARY_LABEL: Record<TicketStage, string> = {
    reported: "Acknowledge",
    acknowledged: "Start repair",
    inrepair: "Repair done",
    verify: "Confirm running",
    resolved: "Reopen ticket",
};

const NEXT_STAGE: Record<Exclude<TicketStage, "resolved">, TicketStage> = {
    reported: "acknowledged",
    acknowledged: "inrepair",
    inrepair: "verify",
    verify: "resolved",
};

export function TicketModal({
    ticket,
    machine,
    allTickets,
    routes,
    technicians,
    spareParts,
    nowMs,
    initialMode = "",
    viewOnly = false,
    onClose,
    onPatchTicket,
    onUploadMedia,
    onRefreshSfe,
    onOpenTicket,
    onOpenMachine,
    onOpenMedia,
}: TicketModalProps) {
    const [tab, setTab] = useState<ModalTab>(
        initialMode === "assign" || initialMode === "repair" || initialMode === "verify"
            ? "repair"
            : "details"
    );
    const [hint, setHint] = useState<TicketOpenMode>(initialMode);

    // Draft fields (initialized from ticket; modal is keyed by ticket.id + updatedAt + initialMode)
    const [techName, setTechName] = useState(ticket?.technicianName ?? "");
    const [rootCause, setRootCause] = useState(ticket?.rootCause ?? "");
    const [rootCauseDetails, setRootCauseDetails] = useState(ticket?.rootCauseDetails ?? "");
    const [actionTaken, setActionTaken] = useState(ticket?.actionTaken ?? "");
    const [remarkText, setRemarkText] = useState("");
    const [remarkMedia, setRemarkMedia] = useState<MediaAttachmentInput[]>([]);
    const [notFixedReason, setNotFixedReason] = useState("");
    const [draftParts, setDraftParts] = useState<DraftPart[]>(() =>
        (ticket?.parts ?? []).map((p) => ({
            partId: p.partId,
            itemCode: p.itemCode,
            partName: p.partName,
            unit: p.unit,
            qty: p.qty,
            unitCost: p.unitCost,
        }))
    );
    const [pickPartId, setPickPartId] = useState("");
    const [pickQty, setPickQty] = useState("1");
    const [partAddError, setPartAddError] = useState<string | null>(null);

    const [uploading, setUploading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [showUnsavedPrompt, setShowUnsavedPrompt] = useState(false);
    const [showAllRoutes, setShowAllRoutes] = useState(false);

    const notFixedInputRef = useRef<HTMLInputElement>(null);

    const technicianOptions = useMemo<ComboboxOption[]>(() => {
        const seen = new Set<string>();
        const opts: ComboboxOption[] = [];
        for (const t of technicians) {
            const key = t.name.trim().toLowerCase();
            if (!t.name.trim() || seen.has(key)) continue;
            seen.add(key);
            opts.push({
                value: t.name,
                label: t.name,
                sub: t.position || undefined,
                searchText: `${t.name} ${t.position}`,
            });
        }
        if (techName && !seen.has(techName.trim().toLowerCase())) {
            opts.unshift({ value: techName, label: techName });
        }
        return opts;
    }, [technicians, techName]);

    const rootCauseOptions = useMemo<ComboboxOption[]>(
        () =>
            ROOT_CAUSES.map((c) => ({
                value: c,
                label: c,
            })),
        []
    );

    const partsChanged = useMemo(() => {
        const orig = ticket?.parts ?? [];
        if (draftParts.length !== orig.length) return true;
        const origMap = new Map(orig.map((p) => [p.partId, p.qty]));
        return draftParts.some((d) => origMap.get(d.partId) !== d.qty);
    }, [ticket, draftParts]);

    const partOptions = useMemo<ComboboxOption[]>(() => {
        if (!ticket) return [];
        const origMap = new Map((ticket.parts ?? []).map((p) => [p.partId, p.qty]));
        const sorted = [...spareParts.parts].sort((a, b) => {
            const aMatch = a.machineIds.includes(ticket.assetId) ? 0 : a.isGeneralUse ? 1 : 2;
            const bMatch = b.machineIds.includes(ticket.assetId) ? 0 : b.isGeneralUse ? 1 : 2;
            if (aMatch !== bMatch) return aMatch - bMatch;
            return a.name.localeCompare(b.name);
        });
        return sorted.map((p) => {
            const custQty = custodyForTechnician(p.id, techName, spareParts.custody);
            const origQty = origMap.get(p.id) ?? 0;
            const avail = availableForTechnician(p, techName, spareParts.custody) + origQty;
            const badge = p.machineIds.includes(ticket.assetId)
                ? "This machine"
                : p.isGeneralUse
                  ? "General"
                  : undefined;
            const subParts: string[] = [];
            if (techName) subParts.push(`With ${techName}: ${custQty}`);
            subParts.push(`Storeroom: ${p.storeroomQty}`);
            subParts.push(`Avail: ${avail} ${p.unit}`);
            return {
                value: String(p.id),
                label: `${p.itemCode} · ${p.name}`,
                sub: subParts.join(" · "),
                searchText: `${p.itemCode} ${p.name} ${p.category} ${p.mfrPartNo ?? ""}`,
                badge,
            };
        });
    }, [ticket, spareParts.parts, spareParts.custody, techName]);

    const isDirty = useMemo(() => {
        if (!ticket || viewOnly) return false;
        return (
            techName !== (ticket.technicianName ?? "") ||
            rootCause !== (ticket.rootCause ?? "") ||
            rootCauseDetails !== (ticket.rootCauseDetails ?? "") ||
            actionTaken !== (ticket.actionTaken ?? "") ||
            remarkText.trim().length > 0 ||
            remarkMedia.length > 0 ||
            partsChanged
        );
    }, [
        ticket,
        viewOnly,
        techName,
        rootCause,
        rootCauseDetails,
        actionTaken,
        remarkText,
        remarkMedia,
        partsChanged,
    ]);

    const attemptClose = () => {
        if (isDirty) {
            setShowUnsavedPrompt(true);
            return;
        }
        onClose();
    };

    useEffect(() => {
        if (!ticket) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                if (isDirty) setShowUnsavedPrompt(true);
                else onClose();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [ticket, isDirty, onClose]);

    if (!ticket) return null;

    const locked = ticket.stage === "resolved" || viewOnly;
    const showFindings = STAGE_INDEX[ticket.stage] >= STAGE_INDEX.inrepair;
    const canEditFindings = ticket.stage === "inrepair" && !viewOnly;
    const sla = SLA_TARGETS[ticket.severity];
    const downtimeMs = getDowntimeMs(ticket, nowMs);
    const fixOnTarget = downtimeMs <= sla.fixMinutes * 60_000;
    const impact = computeRouteImpact(ticket, machine, routes);
    const overdue = computeOverdueInfo(ticket, nowMs);
    const repeat = computeRepeatInfo(ticket, allTickets);
    const loss = computeEstimatedLoss(ticket, machine, nowMs);

    const resolveTechId = (name: string): number | null => {
        if (!name) return null;
        return technicians.find((t) => t.name === name)?.userId ?? ticket.technicianId ?? null;
    };

    const handleUploadRemarkFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        if (files.length === 0) return;
        setUploading(true);
        setErrorMsg(null);
        try {
            const uploaded: MediaAttachmentInput[] = [];
            for (const f of files) {
                uploaded.push(await onUploadMedia(f));
            }
            setRemarkMedia((prev) => [...prev, ...uploaded]);
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : "Failed to upload file.");
        } finally {
            setUploading(false);
        }
    };

    const handleAddDraftPart = () => {
        setPartAddError(null);
        const partId = Number(pickPartId);
        const qty = Math.floor(Number(pickQty));
        if (!partId) {
            setPartAddError("Select a spare part first.");
            return;
        }
        if (!Number.isFinite(qty) || qty <= 0) {
            setPartAddError("Quantity must be at least 1.");
            return;
        }
        const part = spareParts.parts.find((p) => p.id === partId);
        if (!part) {
            setPartAddError("Selected part was not found.");
            return;
        }
        const origQty = ticket.parts.find((p) => p.partId === partId)?.qty ?? 0;
        const currentDraftQty = draftParts.find((p) => p.partId === partId)?.qty ?? 0;
        const maxAllowed =
            availableForTechnician(part, techName, spareParts.custody) + origQty;
        if (currentDraftQty + qty > maxAllowed) {
            setPartAddError(
                `Only ${Math.max(0, maxAllowed - currentDraftQty)} ${part.unit} available (custody + storeroom).`
            );
            return;
        }
        setDraftParts((prev) => {
            const exists = prev.find((p) => p.partId === partId);
            if (exists) {
                return prev.map((p) =>
                    p.partId === partId ? { ...p, qty: p.qty + qty } : p
                );
            }
            return [
                ...prev,
                {
                    partId: part.id,
                    itemCode: part.itemCode,
                    partName: part.name,
                    unit: part.unit,
                    qty,
                    unitCost: part.unitCost,
                },
            ];
        });
        setPickPartId("");
        setPickQty("1");
    };

    const handleSaveDraft = async (): Promise<boolean> => {
        setSaving(true);
        setErrorMsg(null);
        try {
            await onPatchTicket(ticket.id, {
                action: "save_draft",
                technicianId: resolveTechId(techName),
                technicianName: techName || null,
                rootCause: rootCause || null,
                rootCauseDetails: rootCauseDetails || null,
                actionTaken: actionTaken || null,
                remarkText: remarkText.trim(),
                remarkMedia,
                ...(partsChanged
                    ? { parts: draftParts.map((p) => ({ partId: p.partId, qty: p.qty })) }
                    : {}),
            });
            setRemarkText("");
            setRemarkMedia([]);
            setShowUnsavedPrompt(false);
            toast.success(`${ticket.ticketNo} saved`);
            return true;
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : "Failed to save changes.");
            return false;
        } finally {
            setSaving(false);
        }
    };

    const handlePrimaryAction = async () => {
        setErrorMsg(null);

        if (ticket.stage === "resolved") {
            setSaving(true);
            try {
                await onPatchTicket(ticket.id, {
                    action: "reopen",
                    reason: "Reopened after closing",
                });
                toast.success(`${ticket.ticketNo} reopened`);
                onClose();
            } catch (err) {
                setErrorMsg(err instanceof Error ? err.message : "Failed to reopen ticket.");
            } finally {
                setSaving(false);
            }
            return;
        }

        if ((ticket.stage === "reported" || ticket.stage === "acknowledged") && !techName) {
            setTab("repair");
            setHint("assign");
            setErrorMsg("Assign a technician first.");
            return;
        }

        if (ticket.stage === "inrepair" && (!rootCause || !actionTaken.trim())) {
            setTab("repair");
            setHint("repair");
            setErrorMsg("Fill in root cause and action taken first.");
            return;
        }

        const nextStage = NEXT_STAGE[ticket.stage];
        setSaving(true);
        try {
            await onPatchTicket(ticket.id, {
                action: "transition",
                targetStage: nextStage,
                technicianId: resolveTechId(techName),
                technicianName: techName || null,
                rootCause: rootCause || null,
                rootCauseDetails: rootCauseDetails || null,
                actionTaken: actionTaken || null,
                remarkText: remarkText.trim(),
                remarkMedia,
                ...(partsChanged
                    ? { parts: draftParts.map((p) => ({ partId: p.partId, qty: p.qty })) }
                    : {}),
            });
            const toastText: Record<TicketStage, string> = {
                reported: `${ticket.ticketNo} moved to Reported`,
                acknowledged: `${ticket.ticketNo} acknowledged`,
                inrepair: `${ticket.ticketNo} — repair started`,
                verify: `${ticket.ticketNo} → awaiting verification`,
                resolved: `${ticket.ticketNo} verified running — closed`,
            };
            toast.success(toastText[nextStage]);
            onClose();
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : "Could not advance ticket stage.");
        } finally {
            setSaving(false);
        }
    };

    const handleNotFixed = async () => {
        const reason = notFixedReason.trim() || "Machine still not running correctly";
        setSaving(true);
        setErrorMsg(null);
        try {
            await onPatchTicket(ticket.id, {
                action: "not_fixed",
                reason,
                technicianId: resolveTechId(techName),
                technicianName: techName || null,
                remarkText: remarkText.trim(),
                remarkMedia,
            });
            toast.info(`${ticket.ticketNo} sent back to repair`);
            onClose();
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : "Failed to send ticket back.");
        } finally {
            setSaving(false);
        }
    };

    const renderMediaGrid = (list: TicketMedia[], heading?: string) => {
        if (!list.length) return null;
        const imgCount = list.filter((m) => m.mediaType === "image").length;
        const vidCount = list.length - imgCount;
        return (
            <div className="mt-2">
                {heading && (
                    <div className="mb-1 text-[11px] text-muted-foreground">
                        {heading}: {imgCount} photo{imgCount === 1 ? "" : "s"}, {vidCount} video
                        {vidCount === 1 ? "" : "s"}
                    </div>
                )}
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                    {list.map((m) => (
                        <button
                            key={m.id}
                            type="button"
                            onClick={() => onOpenMedia(m)}
                            className="group relative aspect-[4/3] overflow-hidden rounded-md bg-muted"
                        >
                            {m.mediaType === "video" ? (
                                <>
                                    <video
                                        src={mediaFileUrl(m.directusFileId)}
                                        className="h-full w-full object-cover"
                                        muted
                                        preload="metadata"
                                    />
                                    <span className="absolute inset-0 grid place-items-center">
                                        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white">
                                            <Play className="h-3.5 w-3.5 fill-current" />
                                        </span>
                                    </span>
                                </>
                            ) : (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={mediaFileUrl(m.directusFileId)}
                                    alt={m.fileName}
                                    className="h-full w-full object-cover"
                                />
                            )}
                            <span className="absolute inset-0 transition group-hover:bg-black/10" />
                        </button>
                    ))}
                </div>
            </div>
        );
    };

    const stageIdx = STAGE_INDEX[ticket.stage];
    const progressSteps: Array<[string, string | null]> = [
        ["Reported", ticket.reportedAt],
        ["Acknowledged", ticket.acknowledgedAt],
        ["Repair started", ticket.repairStartedAt],
        ["Repair done", ticket.repairedAt],
        ["Verified", ticket.resolvedAt],
    ];

    const responseMs = ticket.acknowledgedAt
        ? Math.max(0, parseTs(ticket.acknowledgedAt) - parseTs(ticket.reportedAt))
        : null;
    const repairMs = ticket.repairStartedAt
        ? Math.max(
              0,
              (ticket.repairedAt ? parseTs(ticket.repairedAt) : nowMs) -
                  parseTs(ticket.repairStartedAt)
          )
        : null;

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 sm:items-center sm:p-6"
            onClick={(e) => {
                if (e.target === e.currentTarget) attemptClose();
            }}
        >
            <div
                role="dialog"
                aria-modal="true"
                className="relative flex h-full w-full flex-col overflow-hidden bg-background shadow-2xl sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:rounded-2xl"
            >
                {/* Sticky Header */}
                <div className="sticky top-0 z-20 border-b bg-background">
                    <div className="flex items-start gap-4 px-5 pb-2 pt-4">
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-xs text-muted-foreground">
                                    {ticket.ticketNo}
                                </span>
                                <span
                                    className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${SEVERITY_CONFIG[ticket.severity].badgeClass}`}
                                >
                                    {ticket.severity}
                                </span>
                                <span
                                    className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                        ticket.source === "sfe"
                                            ? "bg-indigo-100 text-indigo-700"
                                            : "bg-slate-100 text-slate-600"
                                    }`}
                                >
                                    {ticket.source === "sfe" ? "⚡ SFE" : "✍ Manual"}
                                </span>
                                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground">
                                    {BOARD_COLUMNS[stageIdx].label}
                                </span>
                                {repeat && (
                                    <span className="rounded bg-fuchsia-100 px-1.5 py-0.5 text-[11px] font-semibold text-fuchsia-700">
                                        🔁 {ordinal(repeat.count)} in 7d
                                    </span>
                                )}
                            </div>
                            <div className="mt-1 truncate text-lg font-semibold">
                                {machine?.name ?? `Asset #${ticket.assetId}`}{" "}
                                {machine && (
                                    <span className="text-sm font-normal text-muted-foreground">
                                        {machine.classification}
                                    </span>
                                )}
                            </div>
                            <div className="text-xs text-muted-foreground">
                                {machine ? `${stationLabel(machine)} · ` : ""}
                                {ticket.category} ·{" "}
                                {ticket.productionStopped ? "Machine stopped" : "Running slow"}
                            </div>
                        </div>

                        <div className="shrink-0 text-right">
                            <div className="text-[11px] text-muted-foreground">Downtime</div>
                            <div
                                className={`font-mono text-lg font-semibold ${
                                    ticket.resolvedAt ? "text-emerald-700" : "text-red-600"
                                }`}
                            >
                                {formatDuration(downtimeMs)}
                            </div>
                            <div
                                className={`text-[10px] ${
                                    fixOnTarget ? "text-muted-foreground" : "text-red-600"
                                }`}
                            >
                                target {formatDurationShort(sla.fixMinutes * 60_000)}
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={attemptClose}
                            aria-label="Close ticket"
                            className="-mt-1 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </div>

                    <nav className="flex gap-5 px-5 text-sm" role="tablist">
                        {(
                            [
                                ["details", "Details"],
                                [
                                    "repair",
                                    `Repair${ticket.updates.length ? ` · ${ticket.updates.length}` : ""}`,
                                ],
                                ["activity", "Activity"],
                            ] as Array<[ModalTab, string]>
                        ).map(([key, label]) => (
                            <button
                                key={key}
                                type="button"
                                role="tab"
                                aria-selected={tab === key}
                                onClick={() => {
                                    setTab(key);
                                    setHint("");
                                }}
                                className={`-mb-px border-b-2 py-2 transition ${
                                    tab === key
                                        ? "border-foreground font-semibold text-foreground"
                                        : "border-transparent text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {label}
                            </button>
                        ))}
                    </nav>
                </div>

                {/* Scrollable Body */}
                <div className="min-h-[300px] flex-1 space-y-5 overflow-y-auto p-5">
                    {tab === "details" && (
                        <>
                            {/* 5-step progress bar (clean z-layered connectors, zero overlap) */}
                            <ol className="relative grid grid-cols-5 text-[11px]">
                                {progressSteps.map(([label, at], idx) => {
                                    const isCompleted = idx < stageIdx;
                                    const isCurrent = idx === stageIdx;
                                    return (
                                        <li
                                            key={label}
                                            className="relative flex flex-col items-center text-center"
                                        >
                                            {idx > 0 && (
                                                <span
                                                    aria-hidden="true"
                                                    className={`pointer-events-none absolute -left-1/2 top-[11px] z-0 h-0.5 w-full ${
                                                        idx <= stageIdx
                                                            ? "bg-emerald-500"
                                                            : "bg-border"
                                                    }`}
                                                />
                                            )}
                                            <span
                                                className={`relative z-10 grid h-6 w-6 place-items-center rounded-full text-[11px] font-semibold ring-4 ring-background ${
                                                    isCompleted
                                                        ? "bg-emerald-500 text-white"
                                                        : isCurrent
                                                          ? "bg-emerald-600 text-white shadow-xs"
                                                          : "border border-border bg-background text-muted-foreground"
                                                }`}
                                            >
                                                {idx <= stageIdx ? "✓" : idx + 1}
                                            </span>
                                            <span
                                                className={`mt-1.5 leading-tight ${
                                                    isCurrent
                                                        ? "font-semibold text-foreground"
                                                        : isCompleted
                                                          ? "text-foreground"
                                                          : "text-muted-foreground"
                                                }`}
                                            >
                                                {label}
                                            </span>
                                            <span className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                                                {at ? formatClock(at) : ""}
                                            </span>
                                        </li>
                                    );
                                })}
                            </ol>

                            {/* Consolidated, scannable alerts */}
                            {(overdue || impact.level > 0 || repeat) && (() => {
                                const uniqueRoutes = summarizeImpactedRoutes(impact.routes);
                                const visibleRoutes = showAllRoutes
                                    ? uniqueRoutes
                                    : uniqueRoutes.slice(0, 3);
                                return (
                                    <div className="space-y-1.5">
                                        {overdue && (
                                            <div className="flex items-center gap-2 rounded-lg border border-rose-200/80 bg-rose-50/70 px-3 py-2 text-xs text-rose-800">
                                                <Clock className="h-3.5 w-3.5 shrink-0" />
                                                <span>
                                                    <b>Overdue:</b> {overdue.text}
                                                </span>
                                            </div>
                                        )}
                                        {impact.level > 0 && machine && (
                                            <div
                                                className={`rounded-lg border px-3 py-2 text-xs ${
                                                    impact.level === 2
                                                        ? "border-red-200/80 bg-red-50/70 text-red-900"
                                                        : "border-amber-200/80 bg-amber-50/70 text-amber-900"
                                                }`}
                                            >
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <span>
                                                        <b>{stationLabel(machine)}</b>{" "}
                                                        {impact.level === 2
                                                            ? `halts ${impact.routes.length} active routing${impact.routes.length === 1 ? "" : "s"} (${uniqueRoutes.length} product${uniqueRoutes.length === 1 ? "" : "s"})`
                                                            : `slows ${impact.routes.length} active routing${impact.routes.length === 1 ? "" : "s"}`}
                                                    </span>
                                                    {uniqueRoutes.length > 3 && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setShowAllRoutes((v) => !v)
                                                            }
                                                            className="inline-flex items-center gap-0.5 text-[11px] font-semibold underline"
                                                        >
                                                            {showAllRoutes
                                                                ? "Hide"
                                                                : `Show all ${uniqueRoutes.length}`}
                                                            {showAllRoutes ? (
                                                                <ChevronUp className="h-3 w-3" />
                                                            ) : (
                                                                <ChevronDown className="h-3 w-3" />
                                                            )}
                                                        </button>
                                                    )}
                                                </div>
                                                <div className="mt-1.5 flex flex-wrap gap-1">
                                                    {visibleRoutes.map((r) => (
                                                        <span
                                                            key={`${r.code}-${r.productName}`}
                                                            className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-foreground shadow-2xs"
                                                        >
                                                            {r.code}
                                                            {r.count > 1 ? ` ×${r.count}` : ""}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                        {repeat && (
                                            <div className="rounded-lg border border-fuchsia-200/80 bg-fuchsia-50/70 px-3 py-2 text-xs text-fuchsia-900">
                                                🔁 <b>{ordinal(repeat.count)} time in 7 days.</b>{" "}
                                                Last:{" "}
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        onOpenTicket(repeat.previousTicketId)
                                                    }
                                                    className="font-mono font-semibold underline"
                                                >
                                                    {repeat.previousTicketNo}
                                                </button>
                                                {repeat.previousRootCause
                                                    ? ` — ${repeat.previousRootCause}`
                                                    : ""}
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}

                            {/* 3 Metric boxes */}
                            <div className="grid grid-cols-3 gap-2 text-center">
                                <div className="rounded-md bg-muted/50 py-2">
                                    <div className="text-[11px] text-muted-foreground">
                                        Response
                                    </div>
                                    <div className="font-mono font-semibold">
                                        {responseMs !== null ? formatDurationShort(responseMs) : "—"}
                                    </div>
                                    <div
                                        className={`text-[10px] ${
                                            responseMs !== null &&
                                            responseMs > sla.ackMinutes * 60_000
                                                ? "text-red-600"
                                                : "text-muted-foreground"
                                        }`}
                                    >
                                        target {sla.ackMinutes} min
                                    </div>
                                </div>
                                <div className="rounded-md bg-muted/50 py-2">
                                    <div className="text-[11px] text-muted-foreground">
                                        Repair time
                                    </div>
                                    <div className="font-mono font-semibold">
                                        {repairMs !== null ? formatDurationShort(repairMs) : "—"}
                                    </div>
                                    <div className="text-[10px] text-muted-foreground">
                                        {ticket.reworkCount > 0
                                            ? `${ticket.reworkCount} rework${ticket.reworkCount > 1 ? "s" : ""}`
                                            : "\u00A0"}
                                    </div>
                                </div>
                                <div className="rounded-md bg-muted/50 py-2">
                                    <div className="text-[11px] text-muted-foreground">
                                        Technician
                                    </div>
                                    <div className="truncate px-1 text-sm font-semibold">
                                        {ticket.technicianName || (
                                            <span className="font-normal text-red-600">
                                                Unassigned
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-[10px] text-muted-foreground">&nbsp;</div>
                                </div>
                            </div>

                            {loss && (
                                <div className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/30 p-3 text-xs">
                                    <div>
                                        <div className="text-[11px] text-muted-foreground">
                                            Est. unproduced output
                                        </div>
                                        <div className="mt-0.5 font-mono text-sm font-semibold">
                                            ≈ {loss.units.toLocaleString()} units
                                        </div>
                                        <div className="text-[10px] text-muted-foreground">
                                            {Math.round(loss.capacityPerHour).toLocaleString()}{" "}
                                            units/h
                                            {ticket.productionStopped ? "" : " (50% slow)"}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-[11px] text-muted-foreground">
                                            Est. overhead loss
                                        </div>
                                        <div className="mt-0.5 font-mono text-sm font-semibold">
                                            {formatPeso(loss.overheadCost)}
                                        </div>
                                        <div className="text-[10px] text-muted-foreground">
                                            {formatPeso(loss.overheadCostPerHour)}/h ·{" "}
                                            {loss.workCenterName}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Problem details (deduplicated & structured) */}
                            {(() => {
                                const parsedSfe =
                                    ticket.source === "sfe"
                                        ? parseSfeMessage(ticket.sfeReason || ticket.description)
                                        : null;
                                const showSeparateDesc =
                                    ticket.source !== "sfe" ||
                                    (ticket.description.trim() !==
                                        (ticket.sfeReason ?? "").trim() &&
                                        Boolean(ticket.description.trim()));
                                return (
                                    <section className="space-y-2">
                                        <div className="flex items-center justify-between">
                                            <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                                                Problem
                                            </h3>
                                            <span className="text-[11px] text-muted-foreground">
                                                {ticket.source === "sfe"
                                                    ? "Shop Floor Execution"
                                                    : ticket.reportedByName}{" "}
                                                · {formatStamp(ticket.reportedAt, nowMs)}
                                            </span>
                                        </div>
                                        {ticket.source === "sfe" && parsedSfe && (
                                            <div className="grid gap-2 rounded-lg border border-indigo-200/70 bg-indigo-50/50 p-3 text-xs sm:grid-cols-3">
                                                <div className="sm:col-span-2">
                                                    <div className="text-[11px] text-indigo-600">
                                                        Reason
                                                    </div>
                                                    <div className="mt-0.5 font-medium text-indigo-950">
                                                        {parsedSfe.cleanText || "SFE Halt"}
                                                    </div>
                                                </div>
                                                <div className="flex flex-col gap-1">
                                                    {parsedSfe.step && (
                                                        <div>
                                                            <span className="text-[11px] text-indigo-600">
                                                                Step:{" "}
                                                            </span>
                                                            <span className="font-medium text-indigo-950">
                                                                {parsedSfe.step}
                                                            </span>
                                                        </div>
                                                    )}
                                                    <div>
                                                        <span className="text-[11px] text-indigo-600">
                                                            Yield at halt:{" "}
                                                        </span>
                                                        <span className="font-mono font-semibold text-indigo-950">
                                                            {ticket.sfeYieldAtHalt !== null
                                                                ? `${ticket.sfeYieldAtHalt.toLocaleString()} pcs`
                                                                : "None"}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                        {showSeparateDesc && (
                                            <p className="whitespace-pre-line text-sm">
                                                {ticket.description}
                                            </p>
                                        )}
                                        {ticket.operatorDetailsBy && (
                                            <p className="text-[11px] text-muted-foreground">
                                                Additional details by {ticket.operatorDetailsBy}
                                            </p>
                                        )}
                                        {renderMediaGrid(
                                            ticket.media,
                                            "Photos & videos from the report"
                                        )}
                                    </section>
                                );
                            })()}

                            {ticket.rootCause && (
                                <section className="space-y-1 rounded-md border bg-muted/40 p-3 text-sm">
                                    <div>
                                        <span className="font-semibold">Root cause:</span>{" "}
                                        {ticket.rootCause}
                                        {ticket.rootCauseDetails && (
                                            <span className="text-muted-foreground">
                                                {" "}
                                                — {ticket.rootCauseDetails}
                                            </span>
                                        )}
                                    </div>
                                    {ticket.actionTaken && (
                                        <div>
                                            <span className="font-semibold">Action taken:</span>{" "}
                                            {ticket.actionTaken}
                                        </div>
                                    )}
                                    {ticket.resolvedAt && (
                                        <div className="text-xs text-emerald-700">
                                            ✅ Verified by{" "}
                                            {ticket.verifiedByName === "SFE"
                                                ? "Shop Floor Execution"
                                                : ticket.verifiedByName || "Operator"}{" "}
                                            · {formatStamp(ticket.resolvedAt, nowMs)}
                                        </div>
                                    )}
                                </section>
                            )}

                            {ticket.parts.length > 0 && (
                                <section className="rounded-md border bg-muted/30 p-3 text-xs">
                                    <div className="mb-1.5 flex items-center justify-between font-semibold uppercase text-muted-foreground">
                                        <span>Spare parts used ({ticket.parts.length})</span>
                                        <span className="font-mono text-foreground">
                                            {formatPeso(
                                                ticket.parts.reduce(
                                                    (s, p) => s + p.qty * p.unitCost,
                                                    0
                                                )
                                            )}
                                        </span>
                                    </div>
                                    <ul className="space-y-1">
                                        {ticket.parts.map((p) => (
                                            <li
                                                key={p.partId}
                                                className="flex items-center justify-between gap-2"
                                            >
                                                <span className="truncate">
                                                    <span className="font-mono text-muted-foreground">
                                                        {p.itemCode}
                                                    </span>{" "}
                                                    {p.partName}
                                                </span>
                                                <span className="shrink-0 font-mono">
                                                    {p.qty} {p.unit} ·{" "}
                                                    {formatPeso(p.qty * p.unitCost)}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            )}

                            {!viewOnly && machine && (
                                <div className="pt-1">
                                    <button
                                        type="button"
                                        onClick={() => onOpenMachine(machine.id)}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium text-foreground shadow-2xs transition hover:bg-muted"
                                    >
                                        <History className="h-3.5 w-3.5 text-muted-foreground" />
                                        Breakdown history
                                    </button>
                                </div>
                            )}
                        </>
                    )}

                    {tab === "repair" && (
                        <>
                            {ticket.stage === "verify" && !viewOnly && (
                                <section className="space-y-2 rounded-md border border-violet-200 bg-violet-50 p-3">
                                    <div className="text-sm font-semibold text-violet-950">
                                        Test run — is the machine really running?
                                    </div>
                                    <div className="text-xs text-violet-900">
                                        {ticket.source === "sfe" ? (
                                            <>
                                                Waiting for Shop Floor Execution to report a
                                                completed cycle —{" "}
                                                <button
                                                    type="button"
                                                    onClick={() => void onRefreshSfe()}
                                                    className="font-medium underline"
                                                >
                                                    Refresh
                                                </button>{" "}
                                                to check. Or confirm it yourself with{" "}
                                                <b>Confirm running</b>.
                                            </>
                                        ) : (
                                            <>
                                                Check that the machine produces good parts, then
                                                press <b>Confirm running</b>.
                                            </>
                                        )}
                                    </div>
                                    <div className="flex gap-2 pt-1">
                                        <input
                                            ref={notFixedInputRef}
                                            value={notFixedReason}
                                            onChange={(e) => setNotFixedReason(e.target.value)}
                                            placeholder="If not fixed: what's still wrong?"
                                            className="flex-1 rounded-md border border-input bg-background px-3 py-1.5 text-sm"
                                        />
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={() => void handleNotFixed()}
                                            className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                                        >
                                            Send back to repair
                                        </button>
                                    </div>
                                </section>
                            )}

                            <section className="grid gap-4 sm:grid-cols-2">
                                <div>
                                    <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">
                                        Technician{" "}
                                        {ticket.stage === "reported" && (
                                            <span className="text-red-500">*</span>
                                        )}
                                    </label>
                                    <div
                                        className={
                                            hint === "assign"
                                                ? "rounded-md ring-2 ring-amber-300"
                                                : ""
                                        }
                                    >
                                        <SearchableCombobox
                                            options={technicianOptions}
                                            value={techName}
                                            onChange={(val) => {
                                                setTechName(val);
                                                setHint("");
                                                setErrorMsg(null);
                                            }}
                                            placeholder="Unassigned"
                                            searchPlaceholder="Search technician..."
                                            emptyText="No matching technician."
                                            clearable
                                            disabled={locked}
                                        />
                                    </div>
                                    {hint === "assign" && (
                                        <p className="mt-1 text-xs text-amber-700">
                                            Assign a technician to continue.
                                        </p>
                                    )}
                                </div>
                                <div className="text-xs text-muted-foreground sm:pt-6">
                                    {ticket.repairStartedAt
                                        ? `Repair started ${formatStamp(ticket.repairStartedAt, nowMs)}`
                                        : "Repair not started yet"}
                                    {ticket.repairedAt
                                        ? ` · done ${formatStamp(ticket.repairedAt, nowMs)}`
                                        : ""}
                                </div>
                            </section>

                            {/* Findings: only visible from In repair onward */}
                            {showFindings && (
                                <section
                                    className={`space-y-3 ${
                                        hint === "repair"
                                            ? "-m-3 rounded-md p-3 ring-2 ring-amber-200"
                                            : ""
                                    }`}
                                >
                                    <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                                        Findings{" "}
                                        {canEditFindings ? (
                                            <span className="font-normal normal-case">
                                                — needed before &ldquo;Repair done&rdquo;
                                            </span>
                                        ) : ticket.stage === "verify" ? (
                                            <span className="font-normal normal-case">
                                                — carried over read-only for verification
                                            </span>
                                        ) : null}
                                    </h3>

                                    <div className="grid gap-3 sm:grid-cols-2">
                                        <div>
                                            <label className="mb-1 block text-xs font-semibold">
                                                Root cause
                                            </label>
                                            <SearchableCombobox
                                                options={rootCauseOptions}
                                                value={rootCause}
                                                onChange={(val) => {
                                                    setRootCause(val);
                                                    setErrorMsg(null);
                                                }}
                                                placeholder="Select root cause..."
                                                searchPlaceholder="Search root cause..."
                                                clearable
                                                disabled={!canEditFindings}
                                            />
                                        </div>
                                        <div>
                                            <label className="mb-1 block text-xs font-semibold">
                                                Root cause details
                                            </label>
                                            <input
                                                disabled={!canEditFindings}
                                                value={rootCauseDetails}
                                                onChange={(e) =>
                                                    setRootCauseDetails(e.target.value)
                                                }
                                                placeholder="e.g. Seal on clamp cylinder worn through"
                                                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm disabled:bg-muted"
                                            />
                                        </div>
                                    </div>

                                    <div>
                                        <label className="mb-1 block text-xs font-semibold">
                                            Action taken
                                        </label>
                                        <textarea
                                            rows={2}
                                            disabled={!canEditFindings}
                                            value={actionTaken}
                                            onChange={(e) => {
                                                setActionTaken(e.target.value);
                                                setErrorMsg(null);
                                            }}
                                            placeholder="e.g. Replaced seal kit, topped up oil, test-ran 20 cycles"
                                            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm disabled:bg-muted"
                                        />
                                    </div>
                                </section>
                            )}

                            {/* Spare parts used: visible from Acknowledged onward (or if parts exist) */}
                            {(stageIdx >= STAGE_INDEX.acknowledged || draftParts.length > 0) && (
                                <section className="space-y-2.5 rounded-lg border bg-muted/20 p-3">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                                            Spare parts used
                                            {draftParts.length > 0 ? ` (${draftParts.length})` : ""}
                                        </h3>
                                        {draftParts.length > 0 && (
                                            <span className="font-mono text-xs font-semibold">
                                                Total:{" "}
                                                {formatPeso(
                                                    draftParts.reduce(
                                                        (sum, p) => sum + p.qty * p.unitCost,
                                                        0
                                                    )
                                                )}
                                            </span>
                                        )}
                                    </div>

                                    {draftParts.length === 0 ? (
                                        <p className="text-xs text-muted-foreground">
                                            No spare parts logged on this ticket yet.
                                        </p>
                                    ) : (
                                        <div className="divide-y rounded-md border bg-background">
                                            {draftParts.map((dp) => {
                                                const origQty =
                                                    ticket.parts.find(
                                                        (p) => p.partId === dp.partId
                                                    )?.qty ?? 0;
                                                const isUnsaved = origQty !== dp.qty;
                                                return (
                                                    <div
                                                        key={dp.partId}
                                                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                                                    >
                                                        <div className="min-w-0 flex-1">
                                                            <span className="font-mono text-muted-foreground">
                                                                {dp.itemCode}
                                                            </span>{" "}
                                                            <span className="font-medium">
                                                                {dp.partName}
                                                            </span>
                                                            {isUnsaved && (
                                                                <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                                                                    unsaved
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="flex shrink-0 items-center gap-3">
                                                            <span className="font-mono">
                                                                {dp.qty} {dp.unit}
                                                            </span>
                                                            <span className="w-20 text-right font-mono text-muted-foreground">
                                                                {formatPeso(dp.qty * dp.unitCost)}
                                                            </span>
                                                            {!locked && (
                                                                <button
                                                                    type="button"
                                                                    aria-label={`Remove ${dp.partName}`}
                                                                    onClick={() =>
                                                                        setDraftParts((prev) =>
                                                                            prev.filter(
                                                                                (p) =>
                                                                                    p.partId !==
                                                                                    dp.partId
                                                                            )
                                                                        )
                                                                    }
                                                                    className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-600"
                                                                >
                                                                    <Trash2 className="h-3.5 w-3.5" />
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {!locked && (
                                        <div className="space-y-1.5 pt-1">
                                            <div className="flex flex-col gap-2 sm:flex-row">
                                                <div className="min-w-0 flex-1">
                                                    <SearchableCombobox
                                                        options={partOptions}
                                                        value={pickPartId}
                                                        onChange={(v) => {
                                                            setPickPartId(v);
                                                            setPartAddError(null);
                                                        }}
                                                        placeholder="Add a spare part..."
                                                        searchPlaceholder="Search by code, name, or spec..."
                                                        emptyText="No spare parts registered."
                                                        clearable
                                                    />
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        step={1}
                                                        value={pickQty}
                                                        onChange={(e) => {
                                                            setPickQty(e.target.value);
                                                            setPartAddError(null);
                                                        }}
                                                        aria-label="Part quantity"
                                                        className="w-20 rounded-md border border-input bg-background px-2.5 py-2 text-sm font-mono"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={handleAddDraftPart}
                                                        className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-3 py-2 text-xs font-medium hover:bg-muted"
                                                    >
                                                        <Plus className="h-3.5 w-3.5" />
                                                        Add
                                                    </button>
                                                </div>
                                            </div>
                                            {partAddError && (
                                                <p className="text-xs text-red-600">
                                                    {partAddError}
                                                </p>
                                            )}
                                            <p className="text-[11px] text-muted-foreground">
                                                Stock is deducted (technician custody first, then
                                                storeroom) when you press <b>Save</b>.
                                            </p>
                                        </div>
                                    )}
                                </section>
                            )}

                            {/* Add remarks */}
                            {!locked && (
                                <section>
                                    <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                                        Add remarks
                                    </h3>
                                    <textarea
                                        rows={3}
                                        value={remarkText}
                                        onChange={(e) => setRemarkText(e.target.value)}
                                        placeholder="Findings, progress, parts needed..."
                                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                    />
                                    <label className="mt-2 flex cursor-pointer items-center gap-3 rounded-md border-2 border-dashed border-input px-3 py-2 text-sm text-muted-foreground transition hover:bg-muted/40">
                                        {uploading ? (
                                            <Loader2 className="h-4 w-4 animate-spin" />
                                        ) : (
                                            <Camera className="h-4 w-4" />
                                        )}
                                        {uploading ? "Uploading..." : "Attach photos or videos (max 20 MB)"}
                                        <input
                                            type="file"
                                            accept="image/*,video/*"
                                            multiple
                                            disabled={uploading}
                                            onChange={handleUploadRemarkFiles}
                                            className="hidden"
                                        />
                                    </label>
                                    {remarkMedia.length > 0 && (
                                        <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
                                            {remarkMedia.map((m, idx) => (
                                                <div
                                                    key={`${m.directusFileId}-${idx}`}
                                                    className="relative aspect-square overflow-hidden rounded-md bg-muted"
                                                >
                                                    {m.mediaType === "video" ? (
                                                        <video
                                                            src={mediaFileUrl(m.directusFileId)}
                                                            className="h-full w-full object-cover"
                                                            muted
                                                            preload="metadata"
                                                        />
                                                    ) : (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img
                                                            src={mediaFileUrl(m.directusFileId)}
                                                            alt={m.fileName || "Attachment"}
                                                            className="h-full w-full object-cover"
                                                        />
                                                    )}
                                                    <button
                                                        type="button"
                                                        aria-label="Remove attachment"
                                                        onClick={() =>
                                                            setRemarkMedia((prev) =>
                                                                prev.filter((_, i) => i !== idx)
                                                            )
                                                        }
                                                        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white"
                                                    >
                                                        <X className="h-3 w-3" />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    <p className="mt-1 text-[11px] text-muted-foreground">
                                        Remarks and files are added when you press <b>Save</b>.
                                    </p>
                                </section>
                            )}

                            {/* Remarks history */}
                            <section>
                                <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                                    Remarks{ticket.updates.length ? ` (${ticket.updates.length})` : ""}
                                </h3>
                                {ticket.updates.length === 0 ? (
                                    <p className="text-sm text-muted-foreground">No remarks yet.</p>
                                ) : (
                                    <ul className="space-y-3">
                                        {[...ticket.updates].reverse().map((u) => (
                                            <li key={u.id} className="rounded-md border p-3">
                                                <div className="flex justify-between text-xs text-muted-foreground">
                                                    <span className="font-medium text-foreground">
                                                        {u.authorName}
                                                    </span>
                                                    <span>{formatStamp(u.createdAt, nowMs)}</span>
                                                </div>
                                                {u.remarkText && (
                                                    <p className="mt-1 whitespace-pre-line text-sm">
                                                        {u.remarkText}
                                                    </p>
                                                )}
                                                {renderMediaGrid(u.media)}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </section>
                        </>
                    )}

                    {tab === "activity" && (() => {
                        const reversed = [...ticket.logs].reverse();
                        const groups: Array<{ day: string; items: typeof reversed }> = [];
                        for (const item of reversed) {
                            const day = formatDayGroupLabel(item.createdAt, nowMs);
                            const last = groups[groups.length - 1];
                            if (last && last.day === day) last.items.push(item);
                            else groups.push({ day, items: [item] });
                        }
                        if (groups.length === 0) {
                            return (
                                <p className="py-6 text-center text-sm text-muted-foreground">
                                    No activity recorded yet.
                                </p>
                            );
                        }
                        return (
                            <div className="space-y-5">
                                {groups.map((grp) => (
                                    <div key={grp.day} className="space-y-2.5">
                                        <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                            {grp.day}
                                        </div>
                                        <ol className="relative space-y-2.5 border-l border-border pl-5">
                                            {grp.items.map((l) => {
                                                const parsed = parseActivityLog(l.message);
                                                const iconBg =
                                                    parsed.kind === "sfe"
                                                        ? "bg-indigo-100 text-indigo-700"
                                                        : parsed.kind === "stage"
                                                          ? "bg-emerald-100 text-emerald-700"
                                                          : parsed.kind === "assign"
                                                            ? "bg-sky-100 text-sky-700"
                                                            : parsed.kind === "parts"
                                                              ? "bg-amber-100 text-amber-800"
                                                              : "bg-muted text-muted-foreground";
                                                return (
                                                    <li
                                                        key={l.id}
                                                        className="relative rounded-lg border bg-card/60 px-3 py-2.5 text-xs"
                                                    >
                                                        <span
                                                            className={`absolute -left-[30px] top-2.5 grid h-5 w-5 place-items-center rounded-full ring-4 ring-background ${iconBg}`}
                                                        >
                                                            {parsed.kind === "sfe" ? (
                                                                <Zap className="h-3 w-3" />
                                                            ) : parsed.kind === "stage" ? (
                                                                <CheckCircle2 className="h-3 w-3" />
                                                            ) : parsed.kind === "assign" ? (
                                                                <UserCheck className="h-3 w-3" />
                                                            ) : parsed.kind === "parts" ? (
                                                                <Wrench className="h-3 w-3" />
                                                            ) : (
                                                                <MessageSquare className="h-3 w-3" />
                                                            )}
                                                        </span>
                                                        <div className="flex items-start justify-between gap-3">
                                                            <span className="font-medium text-foreground">
                                                                {parsed.headline}
                                                            </span>
                                                            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                                                                {formatClock(l.createdAt)}
                                                            </span>
                                                        </div>
                                                        {parsed.chips.length > 0 && (
                                                            <div className="mt-1.5 flex flex-wrap gap-1">
                                                                {parsed.chips.map((ch, idx) => (
                                                                    <span
                                                                        key={idx}
                                                                        className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                                                                    >
                                                                        {ch}
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        )}
                                                        {parsed.detail && (
                                                            <p className="mt-1.5 text-muted-foreground">
                                                                {parsed.detail}
                                                            </p>
                                                        )}
                                                    </li>
                                                );
                                            })}
                                        </ol>
                                    </div>
                                ))}
                            </div>
                        );
                    })()}
                </div>

                {/* Sticky Footer */}
                {viewOnly ? (
                    <div className="sticky bottom-0 z-20 flex items-center gap-2 border-t bg-background px-5 py-3">
                        <span className="text-xs text-muted-foreground">
                            👁 View only — opened from a report.
                        </span>
                        <button
                            type="button"
                            onClick={onClose}
                            className="ml-auto rounded-md bg-foreground px-4 py-2 text-sm font-semibold text-background"
                        >
                            Close
                        </button>
                    </div>
                ) : (
                    <div className="sticky bottom-0 z-20 border-t bg-background">
                        {showUnsavedPrompt && (
                            <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2 text-sm text-amber-900">
                                <span className="flex-1">You have unsaved changes.</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowUnsavedPrompt(false);
                                        onClose();
                                    }}
                                    className="rounded-md border border-amber-300 bg-white px-3 py-1 text-xs font-medium"
                                >
                                    Discard
                                </button>
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={async () => {
                                        const ok = await handleSaveDraft();
                                        if (ok) onClose();
                                    }}
                                    className="rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white"
                                >
                                    Save
                                </button>
                            </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 px-5 py-3">
                            {isDirty && !errorMsg && (
                                <span className="text-xs text-amber-700">● Unsaved changes</span>
                            )}
                            {errorMsg && <span className="text-xs text-red-600">{errorMsg}</span>}

                            <div className="ml-auto flex items-center gap-2">
                                {ticket.stage === "verify" && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setTab("repair");
                                            setTimeout(() => notFixedInputRef.current?.focus(), 0);
                                        }}
                                        className="rounded-md border border-red-300 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
                                    >
                                        Not fixed
                                    </button>
                                )}

                                {!locked && (
                                    <button
                                        type="button"
                                        disabled={!isDirty || saving || uploading}
                                        onClick={() => void handleSaveDraft()}
                                        className="rounded-md border border-input px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-40"
                                    >
                                        Save
                                    </button>
                                )}

                                <button
                                    type="button"
                                    disabled={saving || uploading}
                                    onClick={() => void handlePrimaryAction()}
                                    className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-semibold disabled:opacity-50 ${
                                        ticket.stage === "verify"
                                            ? "bg-emerald-600 text-white hover:bg-emerald-700"
                                            : locked
                                              ? "border border-input bg-background text-foreground hover:bg-muted"
                                              : "bg-foreground text-background hover:opacity-90"
                                    }`}
                                >
                                    {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                                    {PRIMARY_LABEL[ticket.stage]}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
