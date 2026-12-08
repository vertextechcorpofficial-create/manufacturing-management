"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { quarantineApi } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine-api";
import { useQuarantineContext } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/providers/QuarantineProvider";
import type {
  AddAttachmentInput,
  ApprovalDecisionInput,
  ExecutePostingInput,
  PostHoldInput,
  RecordInspectionInput,
  ReopenCaseInput,
  SubmitDispositionInput,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.schema";
import type { QuarantineCaseDetail } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

export function useQuarantineCase(caseId: number | null) {
  const { triggerRefresh } = useQuarantineContext();
  const [detail, setDetail] = useState<QuarantineCaseDetail | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!caseId) {
      setDetail(null);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const data = await quarantineApi.getCaseDetail(caseId);
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load case details.");
    } finally {
      setIsLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    void load();
  }, [load]);

  const runMutation = useCallback(
    async (fn: () => Promise<QuarantineCaseDetail>): Promise<QuarantineCaseDetail | null> => {
      setIsSubmitting(true);
      setError(null);
      try {
        const updated = await fn();
        setDetail(updated);
        triggerRefresh();
        return updated;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Operation failed.";
        setError(msg);
        toast.error(msg);
        return null;
      } finally {
        setIsSubmitting(false);
      }
    },
    [triggerRefresh]
  );

  return {
    detail,
    isLoading,
    isSubmitting,
    error,
    refresh: load,
    postHold: (payload: PostHoldInput) =>
      runMutation(() => quarantineApi.postHold(caseId!, payload)),
    recordInspection: (payload: RecordInspectionInput) =>
      runMutation(() => quarantineApi.recordInspection(caseId!, payload)),
    submitDisposition: (payload: SubmitDispositionInput) =>
      runMutation(() => quarantineApi.submitDisposition(caseId!, payload)),
    decideApproval: (payload: ApprovalDecisionInput) =>
      runMutation(() => quarantineApi.decideApproval(caseId!, payload)),
    executePosting: (payload: ExecutePostingInput) =>
      runMutation(() => quarantineApi.executePosting(caseId!, payload)),
    reopenCase: (payload: ReopenCaseInput) =>
      runMutation(() => quarantineApi.reopenCase(caseId!, payload)),
    addAttachment: (payload: AddAttachmentInput) =>
      runMutation(() => quarantineApi.addAttachment(caseId!, payload)),
    cancelDraft: () => runMutation(() => quarantineApi.cancelDraft(caseId!)),
  };
}
