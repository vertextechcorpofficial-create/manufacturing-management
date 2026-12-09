"use client";

import React, { useMemo, useState } from "react";
import { toOrderForPart } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/spare-parts.helpers";
import type {
    AuthenticatedActor,
    BreakdownTicket,
    MachineItem,
    MediaAttachmentInput,
    TechnicianOption,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/breakdown.types";
import type {
    PurchaseRequest,
    SparePart,
    SparePartCustodyDoc,
    SparePartReceipt,
    SparePartsSnapshot,
    SparePartsSubTab,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/spare-parts.types";
import type {
    CreatePurchaseRequestInput,
    CustodyActionInput,
    PartPatchInput,
    PurchaseRequestPatchInput,
    ReceiveDeliveryInput,
    RegisterPartInput,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/spare-parts.schema";
import { PartsRegisterTab } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/PartsRegisterTab";
import { PartFormModal } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/PartFormModal";
import { PartDetailModal } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/PartDetailModal";
import { AdjustCountModal } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/AdjustCountModal";
import { PurchaseRequestsTab } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/PurchaseRequestsTab";
import { PurchaseRequestFormModal } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/PurchaseRequestFormModal";
import { PurchaseRequestDetailModal } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/PurchaseRequestDetailModal";
import { ReceivingTab } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/ReceivingTab";
import { ReceiveDeliveryModal } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/ReceiveDeliveryModal";
import { ReceiptDetailModal } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/ReceiptDetailModal";
import { WithTechniciansTab } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/WithTechniciansTab";
import { IssuePartsModal } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/IssuePartsModal";
import { TechnicianCustodyModal } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/TechnicianCustodyModal";
import { UsageByTechnicianTab } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/UsageByTechnicianTab";
import { TechnicianUsageModal } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/TechnicianUsageModal";

interface SparePartsViewProps {
    snapshot: SparePartsSnapshot;
    partsError: string | null;
    machines: MachineItem[];
    tickets: BreakdownTicket[];
    technicians: TechnicianOption[];
    currentUser: AuthenticatedActor;
    nowMs: number;
    onReload: () => Promise<void>;
    onRegisterPart: (input: RegisterPartInput) => Promise<SparePart>;
    onPatchPart: (partId: number, input: PartPatchInput) => Promise<SparePart>;
    onCreatePr: (input: CreatePurchaseRequestInput) => Promise<PurchaseRequest>;
    onPatchPr: (prId: number, input: PurchaseRequestPatchInput) => Promise<PurchaseRequest>;
    onReceiveDelivery: (input: ReceiveDeliveryInput) => Promise<SparePartReceipt>;
    onCustodyAction: (input: CustodyActionInput) => Promise<SparePartCustodyDoc>;
    onUploadMedia: (file: File) => Promise<MediaAttachmentInput>;
    onViewTicket: (ticketId: number) => void;
}

type ActiveModal =
    | { kind: "none" }
    | { kind: "part_form"; part: SparePart | null }
    | { kind: "part_detail"; partId: number }
    | { kind: "adjust"; partId: number }
    | { kind: "pr_form"; pr: PurchaseRequest | null; supplier?: string }
    | { kind: "pr_detail"; prId: number }
    | { kind: "receive"; partId?: number | null; prId?: number | null }
    | { kind: "receipt_detail"; receiptId: number }
    | { kind: "issue"; partId?: number | null; techName?: string }
    | { kind: "custody_detail"; techName: string }
    | { kind: "tech_usage"; techName: string; days: number };

export function SparePartsView({
    snapshot,
    partsError,
    machines,
    tickets,
    technicians,
    currentUser,
    nowMs,
    onReload,
    onRegisterPart,
    onPatchPart,
    onCreatePr,
    onPatchPr,
    onReceiveDelivery,
    onCustodyAction,
    onUploadMedia,
    onViewTicket,
}: SparePartsViewProps) {
    const [subTab, setSubTab] = useState<SparePartsSubTab>("list");
    const [modal, setModal] = useState<ActiveModal>({ kind: "none" });

    const toOrderCount = useMemo(
        () =>
            snapshot.parts.filter(
                (p) => toOrderForPart(p, snapshot.custody, snapshot.purchaseRequests) > 0
            ).length,
        [snapshot]
    );

    const activePart =
        modal.kind === "part_detail" || modal.kind === "adjust"
            ? snapshot.parts.find((p) => p.id === modal.partId) ?? null
            : null;
    const activePr =
        modal.kind === "pr_detail"
            ? snapshot.purchaseRequests.find((r) => r.id === modal.prId) ?? null
            : null;
    const activeReceipt =
        modal.kind === "receipt_detail"
            ? snapshot.receipts.find((r) => r.id === modal.receiptId) ?? null
            : null;

    if (partsError) {
        return (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                <div className="font-semibold">Unable to load Spare Parts</div>
                <p className="mt-1 text-xs">{partsError}</p>
                <button
                    type="button"
                    onClick={() => void onReload()}
                    className="mt-3 rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium"
                >
                    Retry
                </button>
            </div>
        );
    }

    const tabs: Array<{ id: SparePartsSubTab; label: string; badge?: number }> = [
        { id: "list", label: "Parts" },
        { id: "order", label: "Purchase requests", badge: toOrderCount || undefined },
        { id: "rcv", label: "Receiving" },
        { id: "custody", label: "With technicians" },
        { id: "tech", label: "Usage by technician" },
    ];

    return (
        <div className="space-y-5">
            {/* 5 Sub-tabs */}
            <div className="flex items-end gap-5 overflow-x-auto whitespace-nowrap border-b border-border">
                {tabs.map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        onClick={() => setSubTab(t.id)}
                        className={`-mb-px border-b-2 py-2 text-sm transition ${
                            subTab === t.id
                                ? "border-foreground font-semibold text-foreground"
                                : "border-transparent text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        {t.label}
                        {t.badge && (
                            <span className="ml-1.5 rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                {t.badge}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {subTab === "list" && (
                <PartsRegisterTab
                    snapshot={snapshot}
                    machines={machines}
                    nowMs={nowMs}
                    onOpenPart={(partId) => setModal({ kind: "part_detail", partId })}
                    onOpenPartForm={(part) => setModal({ kind: "part_form", part: part ?? null })}
                    onOpenReceive={(partId) => setModal({ kind: "receive", partId })}
                />
            )}

            {subTab === "order" && (
                <PurchaseRequestsTab
                    snapshot={snapshot}
                    onOpenPr={(prId) => setModal({ kind: "pr_detail", prId })}
                    onOpenCreatePr={(supplier) =>
                        setModal({ kind: "pr_form", pr: null, supplier })
                    }
                    onOpenPart={(partId) => setModal({ kind: "part_detail", partId })}
                />
            )}

            {subTab === "rcv" && (
                <ReceivingTab
                    snapshot={snapshot}
                    nowMs={nowMs}
                    onOpenReceive={() => setModal({ kind: "receive" })}
                    onOpenReceipt={(receiptId) => setModal({ kind: "receipt_detail", receiptId })}
                />
            )}

            {subTab === "custody" && (
                <WithTechniciansTab
                    snapshot={snapshot}
                    technicians={technicians}
                    nowMs={nowMs}
                    onOpenIssue={() => setModal({ kind: "issue" })}
                    onOpenCustody={(techName) => setModal({ kind: "custody_detail", techName })}
                />
            )}

            {subTab === "tech" && (
                <UsageByTechnicianTab
                    snapshot={snapshot}
                    technicians={technicians}
                    machines={machines}
                    tickets={tickets}
                    nowMs={nowMs}
                    onOpenTechUsage={(techName, days) =>
                        setModal({ kind: "tech_usage", techName, days })
                    }
                />
            )}

            {/* Modals */}
            {modal.kind === "part_form" && (
                <PartFormModal
                    editingPart={modal.part}
                    existingParts={snapshot.parts}
                    machines={machines}
                    suppliers={snapshot.suppliers}
                    onClose={() => setModal({ kind: "none" })}
                    onRegister={onRegisterPart}
                    onPatch={onPatchPart}
                    onSaved={(partId) => setModal({ kind: "part_detail", partId })}
                />
            )}

            {modal.kind === "part_detail" && activePart && (
                <PartDetailModal
                    part={activePart}
                    snapshot={snapshot}
                    machines={machines}
                    tickets={tickets}
                    nowMs={nowMs}
                    onClose={() => setModal({ kind: "none" })}
                    onOpenReceive={(partId) => setModal({ kind: "receive", partId })}
                    onOpenIssue={(partId) => setModal({ kind: "issue", partId })}
                    onOpenAdjust={(partId) => setModal({ kind: "adjust", partId })}
                    onOpenEdit={(part) => setModal({ kind: "part_form", part })}
                    onOpenCreatePr={(supplier) =>
                        setModal({ kind: "pr_form", pr: null, supplier })
                    }
                    onOpenPr={(prId) => setModal({ kind: "pr_detail", prId })}
                    onOpenReceipt={(receiptId) => setModal({ kind: "receipt_detail", receiptId })}
                    onOpenCustody={(techName) => setModal({ kind: "custody_detail", techName })}
                    onViewTicket={onViewTicket}
                />
            )}

            {modal.kind === "adjust" && activePart && (
                <AdjustCountModal
                    part={activePart}
                    custody={snapshot.custody}
                    onClose={() => setModal({ kind: "part_detail", partId: activePart.id })}
                    onPatch={onPatchPart}
                    onSaved={(partId) => setModal({ kind: "part_detail", partId })}
                />
            )}

            {modal.kind === "pr_form" && (
                <PurchaseRequestFormModal
                    editingPr={modal.pr}
                    presetSupplier={modal.supplier}
                    snapshot={snapshot}
                    currentUser={currentUser}
                    onClose={() =>
                        modal.pr
                            ? setModal({ kind: "pr_detail", prId: modal.pr.id })
                            : setModal({ kind: "none" })
                    }
                    onCreate={onCreatePr}
                    onPatch={onPatchPr}
                    onUploadMedia={onUploadMedia}
                    onSaved={(prId) => setModal({ kind: "pr_detail", prId })}
                />
            )}

            {modal.kind === "pr_detail" && activePr && (
                <PurchaseRequestDetailModal
                    pr={activePr}
                    receipts={snapshot.receipts}
                    nowMs={nowMs}
                    onClose={() => setModal({ kind: "none" })}
                    onEdit={(pr) => setModal({ kind: "pr_form", pr })}
                    onReceive={(prId) => setModal({ kind: "receive", prId })}
                    onOpenReceipt={(receiptId) => setModal({ kind: "receipt_detail", receiptId })}
                    onOpenPart={(partId) => setModal({ kind: "part_detail", partId })}
                    onPatch={onPatchPr}
                />
            )}

            {modal.kind === "receive" && (
                <ReceiveDeliveryModal
                    presetPartId={modal.partId}
                    presetPrId={modal.prId}
                    snapshot={snapshot}
                    currentUser={currentUser}
                    onClose={() => setModal({ kind: "none" })}
                    onReceive={onReceiveDelivery}
                    onSaved={(receiptId) => setModal({ kind: "receipt_detail", receiptId })}
                />
            )}

            {modal.kind === "receipt_detail" && activeReceipt && (
                <ReceiptDetailModal
                    receipt={activeReceipt}
                    purchaseRequests={snapshot.purchaseRequests}
                    onClose={() => setModal({ kind: "none" })}
                    onOpenPr={(prId) => setModal({ kind: "pr_detail", prId })}
                    onOpenPart={(partId) => setModal({ kind: "part_detail", partId })}
                />
            )}

            {modal.kind === "issue" && (
                <IssuePartsModal
                    presetPartId={modal.partId}
                    presetTechName={modal.techName}
                    snapshot={snapshot}
                    technicians={technicians}
                    tickets={tickets}
                    machines={machines}
                    currentUser={currentUser}
                    onClose={() => setModal({ kind: "none" })}
                    onCustodyAction={onCustodyAction}
                    onSaved={(techName) => setModal({ kind: "custody_detail", techName })}
                />
            )}

            {modal.kind === "custody_detail" && (
                <TechnicianCustodyModal
                    techName={modal.techName}
                    snapshot={snapshot}
                    tickets={tickets}
                    machines={machines}
                    nowMs={nowMs}
                    onClose={() => setModal({ kind: "none" })}
                    onOpenIssueMore={(techName) => setModal({ kind: "issue", techName })}
                    onCustodyAction={onCustodyAction}
                    onViewTicket={onViewTicket}
                />
            )}

            {modal.kind === "tech_usage" && (
                <TechnicianUsageModal
                    techName={modal.techName}
                    days={modal.days}
                    snapshot={snapshot}
                    machines={machines}
                    tickets={tickets}
                    nowMs={nowMs}
                    onClose={() => setModal({ kind: "none" })}
                    onViewTicket={onViewTicket}
                />
            )}
        </div>
    );
}
