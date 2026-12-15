"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { generateIdempotencyKey } from "../../job-costing/job-cost-and-close/utils/formatting";
import {
    executeJobOrderCloseOut,
    fetchJobCloseOutDetail,
    fetchJobCloseOutRegister,
    returnRemainingWipMaterials,
    reverseJobOrderCloseOut,
} from "../shared/services/production-costing-api";
import type {
    JobCloseOutDetailResponse,
    JobCloseOutRegisterResponse,
    OutputAllocationDraft,
} from "../shared/types";
import { ScrollControls } from "../shared/ui/scroll-controls";
import { JobCloseOutDetailView } from "./components/JobCloseOutDetailView";
import { JobCloseOutRegisterView } from "./components/JobCloseOutRegisterView";

interface JobCloseOutModuleProps {
    initialData: JobCloseOutRegisterResponse | null;
    initialError: string | null;
    initialJobOrderId: number | null;
}

export default function ProductionFinalizationModule({
    initialData,
    initialError,
    initialJobOrderId,
}: JobCloseOutModuleProps) {
    const topRef = useRef<HTMLDivElement | null>(null);
    const [registerData, setRegisterData] = useState<JobCloseOutRegisterResponse | null>(initialData);
    const [registerError, setRegisterError] = useState<string | null>(initialError);
    const [registerRefreshing, setRegisterRefreshing] = useState(false);

    const [view, setView] = useState<"register" | "detail">("register");
    const [detailData, setDetailData] = useState<JobCloseOutDetailResponse | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailRefreshing, setDetailRefreshing] = useState(false);

    const [closing, setClosing] = useState(false);
    const [returningWip, setReturningWip] = useState(false);
    const [reversing, setReversing] = useState(false);

    const loadRegister = useCallback(async (silent = false) => {
        setRegisterRefreshing(true);
        try {
            const data = await fetchJobCloseOutRegister();
            setRegisterData(data);
            setRegisterError(null);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to refresh Production Finalization register.";
            setRegisterError(msg);
            if (!silent) toast.error(msg);
        } finally {
            setRegisterRefreshing(false);
        }
    }, []);

    const openDetail = useCallback(async (jobOrderId: number, isRefresh = false) => {
        if (isRefresh) setDetailRefreshing(true);
        else setDetailLoading(true);
        try {
            const data = await fetchJobCloseOutDetail(jobOrderId);
            setDetailData(data);
            if (!isRefresh) setView("detail");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to load Production Finalization details.");
        } finally {
            setDetailLoading(false);
            setDetailRefreshing(false);
        }
    }, []);

    const deepLinkHandled = useRef(false);
    useEffect(() => {
        if (initialJobOrderId && !deepLinkHandled.current) {
            deepLinkHandled.current = true;
            void openDetail(initialJobOrderId);
        }
    }, [initialJobOrderId, openDetail]);

    const handleReturnWip = async () => {
        if (!detailData) return;
        setReturningWip(true);
        try {
            const res = await returnRemainingWipMaterials(detailData.job.jobOrderId);
            toast.success(
                `Returned ${res.totalReturnedQty} remaining WIP units across ${res.updatedCount} reservation(s).`
            );
            await Promise.all([
                openDetail(detailData.job.jobOrderId, true),
                loadRegister(true),
            ]);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to return remaining WIP.");
        } finally {
            setReturningWip(false);
        }
    };

    const handleExecuteClose = async (input: {
        shortCloseReason: string;
        remarks: string;
        allocations: OutputAllocationDraft[];
    }) => {
        if (!detailData) return;
        setClosing(true);
        try {
            const idempotencyKey = generateIdempotencyKey(detailData.job.jobOrderId);
            const res = await executeJobOrderCloseOut(detailData.job.jobOrderId, {
                idempotencyKey,
                shortCloseReason: input.shortCloseReason || null,
                remarks: input.remarks || null,
                allocations: input.allocations.map((a) => ({
                    mmLotId: a.mmLotId!,
                    batchNo: a.batchNo.trim(),
                    manufacturingDate: a.manufacturingDate,
                    expiryDate: a.expiryDate.trim() || null,
                    quantity: Number(a.quantityInput),
                    remarks: a.remarks.trim() || null,
                })),
            });
            toast.success(
                `Closed ${detailData.job.jobOrderNo} (${res.closeNo}${res.entryNo ? ` · Journal ${res.entryNo}` : ""}).`
            );
            await Promise.all([
                openDetail(detailData.job.jobOrderId, true),
                loadRegister(true),
            ]);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to close Job Order.");
        } finally {
            setClosing(false);
        }
    };

    const handleExecuteReverse = async (confirmJobOrderNo: string, reason: string) => {
        if (!detailData || !detailData.activeCloseRun) return;
        setReversing(true);
        try {
            const res = await reverseJobOrderCloseOut(detailData.job.jobOrderId, {
                closeRunId: detailData.activeCloseRun.closeRunId,
                confirmJobOrderNo,
                reason,
            });
            toast.success(
                `Reversed ${res.closeNo}${res.reversalEntryNo ? ` (${res.reversalEntryNo})` : ""}. Job Order reopened to ${res.jobOrderStatus}.`
            );
            await Promise.all([
                openDetail(detailData.job.jobOrderId, true),
                loadRegister(true),
            ]);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to reverse Production Finalization.");
        } finally {
            setReversing(false);
        }
    };

    return (
        <div ref={topRef} className="mx-auto w-full max-w-[1440px] pb-12">
            <AnimatePresence>
                {detailLoading && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-40 flex items-center justify-center bg-background/60 backdrop-blur-[1px]"
                    >
                        <div className="flex items-center gap-2.5 rounded-xl border bg-card px-4 py-3 text-xs font-semibold shadow-lg">
                            <Loader2 className="h-4 w-4 animate-spin text-primary" />
                            Loading PAS 2 / IAS 2 Job Cost Card...
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            <AnimatePresence mode="wait">
                {view === "register" && (
                    <JobCloseOutRegisterView
                        key="jco-view-register"
                        jobOrders={registerData?.jobOrders ?? []}
                        branches={registerData?.branches ?? []}
                        refreshing={registerRefreshing}
                        loadError={registerError}
                        onRefresh={() => void loadRegister(false)}
                        onOpenJobOrder={(id) => void openDetail(id)}
                    />
                )}
                {view === "detail" && detailData && (
                    <JobCloseOutDetailView
                        key={`jco-view-detail-${detailData.job.jobOrderId}`}
                        detail={detailData}
                        refreshing={detailRefreshing}
                        closing={closing}
                        returningWip={returningWip}
                        reversing={reversing}
                        onBack={() => {
                            setView("register");
                            setDetailData(null);
                            void loadRegister(true);
                        }}
                        onRefresh={() => void openDetail(detailData.job.jobOrderId, true)}
                        onReturnWip={handleReturnWip}
                        onExecuteClose={handleExecuteClose}
                        onExecuteReverse={handleExecuteReverse}
                    />
                )}
            </AnimatePresence>

            <ScrollControls anchorRef={topRef} />
        </div>
    );
}
