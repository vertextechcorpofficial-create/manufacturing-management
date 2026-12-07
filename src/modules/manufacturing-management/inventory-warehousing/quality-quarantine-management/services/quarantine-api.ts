import type {
  AddAttachmentInput,
  ApprovalDecisionInput,
  CreateQuarantineCaseInput,
  ExecutePostingInput,
  ExpandRelatedLotsInput,
  PostHoldInput,
  RecordInspectionInput,
  ReopenCaseInput,
  SubmitDispositionInput,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.schema";
import type {
  QuarantineCaseDetail,
  QuarantineKpis,
  QuarantineLookupData,
  QuarantineRegisterFilters,
  QuarantineRegisterItem,
  QuarantineReportSummary,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

const API_BASE = "/api/manufacturing/inventory-warehousing/quality-quarantine-management";

async function parseJson<T>(res: Response): Promise<T> {
  const json = (await res.json().catch(() => ({}))) as { data?: T; error?: string };
  if (!res.ok) {
    throw new Error(json.error || `Request failed with status ${res.status}`);
  }
  return json.data as T;
}

export const quarantineApi = {
  async listRegister(filters: QuarantineRegisterFilters): Promise<{
    items: QuarantineRegisterItem[];
    total: number;
    kpis: QuarantineKpis;
  }> {
    const params = new URLSearchParams();
    if (filters.search) params.set("search", filters.search);
    if (filters.source_type && filters.source_type !== "ALL") params.set("source_type", filters.source_type);
    if (filters.item_type && filters.item_type !== "ALL") params.set("item_type", filters.item_type);
    if (filters.severity && filters.severity !== "ALL") params.set("severity", filters.severity);
    if (filters.status && filters.status !== "ALL") params.set("status", filters.status);
    if (filters.branch_id && filters.branch_id !== "ALL") params.set("branch_id", filters.branch_id);
    if (filters.aging_bucket && filters.aging_bucket !== "ALL") {
      params.set("aging_bucket", filters.aging_bucket);
    }
    params.set("page", String(filters.page ?? 1));
    params.set("limit", String(filters.limit ?? 20));

    const res = await fetch(`${API_BASE}?${params.toString()}`, { cache: "no-store" });
    return parseJson(res);
  },

  async getCaseDetail(id: number): Promise<QuarantineCaseDetail> {
    const res = await fetch(`${API_BASE}/${id}`, { cache: "no-store" });
    return parseJson(res);
  },

  async createCase(payload: CreateQuarantineCaseInput): Promise<QuarantineCaseDetail> {
    const res = await fetch(API_BASE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async postHold(id: number, payload: PostHoldInput): Promise<QuarantineCaseDetail> {
    const res = await fetch(`${API_BASE}/${id}?action=post_hold`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async recordInspection(
    id: number,
    payload: RecordInspectionInput
  ): Promise<QuarantineCaseDetail> {
    const res = await fetch(`${API_BASE}/${id}?action=record_inspection`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async submitDisposition(
    id: number,
    payload: SubmitDispositionInput
  ): Promise<QuarantineCaseDetail> {
    const res = await fetch(`${API_BASE}/${id}?action=submit_disposition`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async decideApproval(
    id: number,
    payload: ApprovalDecisionInput
  ): Promise<QuarantineCaseDetail> {
    const res = await fetch(`${API_BASE}/${id}?action=decide_approval`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async executePosting(
    id: number,
    payload: ExecutePostingInput
  ): Promise<QuarantineCaseDetail> {
    const res = await fetch(`${API_BASE}/${id}?action=execute_posting`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async reopenCase(id: number, payload: ReopenCaseInput): Promise<QuarantineCaseDetail> {
    const res = await fetch(`${API_BASE}/${id}?action=reopen_case`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async expandRelatedLots(
    id: number,
    payload: ExpandRelatedLotsInput
  ): Promise<QuarantineCaseDetail> {
    const res = await fetch(`${API_BASE}/${id}?action=expand_related_lots`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async addAttachment(id: number, payload: AddAttachmentInput): Promise<QuarantineCaseDetail> {
    const res = await fetch(`${API_BASE}/${id}?action=add_attachment`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async cancelDraft(id: number): Promise<QuarantineCaseDetail> {
    const res = await fetch(`${API_BASE}/${id}`, { method: "DELETE" });
    return parseJson(res);
  },

  async getLookups(): Promise<QuarantineLookupData> {
    const res = await fetch(`${API_BASE}/lookup`, { cache: "no-store" });
    return parseJson(res);
  },

  async getReports(): Promise<QuarantineReportSummary> {
    const res = await fetch(`${API_BASE}/reports`, { cache: "no-store" });
    return parseJson(res);
  },
};
