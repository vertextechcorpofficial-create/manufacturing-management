import { DIRECTUS_URL, headers as directusHeaders } from "@/app/api/manufacturing/directus-api";
import type {
  QuarantineApprovalRow,
  QuarantineAttachmentRow,
  QuarantineCaseRow,
  QuarantineDispositionRow,
  QuarantineInspectionRow,
  QuarantineLookupData,
  QuarantineStockItemRow,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

const BASE = DIRECTUS_URL.replace(/\/+$/, "");

async function directusFetch<T>(
  path: string,
  options?: { method?: string; body?: unknown }
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: options?.method ?? "GET",
    headers: directusHeaders,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Directus ${options?.method ?? "GET"} ${path} failed (${res.status}): ${errText}`);
  }

  if (res.status === 204) {
    return undefined as unknown as T;
  }

  const json = (await res.json()) as { data?: T };
  return (json.data ?? (json as unknown as T)) as T;
}

export const quarantineRepo = {
  async listCases(limit = 500): Promise<QuarantineCaseRow[]> {
    return directusFetch<QuarantineCaseRow[]>(
      `/items/mm_quarantine_cases?limit=${limit}&sort=-created_at`
    );
  },

  async getCaseById(id: number): Promise<QuarantineCaseRow | null> {
    try {
      return await directusFetch<QuarantineCaseRow>(`/items/mm_quarantine_cases/${id}`);
    } catch {
      return null;
    }
  },

  async createCase(payload: Partial<QuarantineCaseRow>): Promise<QuarantineCaseRow> {
    return directusFetch<QuarantineCaseRow>("/items/mm_quarantine_cases", {
      method: "POST",
      body: payload,
    });
  },

  async updateCase(id: number, payload: Partial<QuarantineCaseRow>): Promise<QuarantineCaseRow> {
    return directusFetch<QuarantineCaseRow>(`/items/mm_quarantine_cases/${id}`, {
      method: "PATCH",
      body: payload,
    });
  },

  async listStockItemsByCaseIds(caseIds: number[]): Promise<QuarantineStockItemRow[]> {
    if (caseIds.length === 0) return [];
    const filter = encodeURIComponent(JSON.stringify({ case_id: { _in: caseIds } }));
    return directusFetch<QuarantineStockItemRow[]>(
      `/items/mm_quarantine_stock_items?limit=-1&filter=${filter}`
    );
  },

  async listAllStockItems(): Promise<QuarantineStockItemRow[]> {
    return directusFetch<QuarantineStockItemRow[]>(`/items/mm_quarantine_stock_items?limit=-1`);
  },

  async findActiveHoldBySerial(serialNo: string): Promise<QuarantineStockItemRow[]> {
    const filter = encodeURIComponent(
      JSON.stringify({
        _and: [{ serial_no: { _eq: serialNo } }, { is_active_hold: { _eq: 1 } }],
      })
    );
    return directusFetch<QuarantineStockItemRow[]>(
      `/items/mm_quarantine_stock_items?limit=5&filter=${filter}`
    );
  },

  async createStockItem(
    payload: Partial<QuarantineStockItemRow>
  ): Promise<QuarantineStockItemRow> {
    return directusFetch<QuarantineStockItemRow>("/items/mm_quarantine_stock_items", {
      method: "POST",
      body: payload,
    });
  },

  async updateStockItem(
    id: number,
    payload: Partial<QuarantineStockItemRow>
  ): Promise<QuarantineStockItemRow> {
    return directusFetch<QuarantineStockItemRow>(`/items/mm_quarantine_stock_items/${id}`, {
      method: "PATCH",
      body: payload,
    });
  },

  async listInspectionsByCaseId(caseId: number): Promise<QuarantineInspectionRow[]> {
    const filter = encodeURIComponent(JSON.stringify({ case_id: { _eq: caseId } }));
    return directusFetch<QuarantineInspectionRow[]>(
      `/items/mm_quarantine_inspections?limit=-1&sort=-test_date&filter=${filter}`
    );
  },

  async listAllInspections(): Promise<QuarantineInspectionRow[]> {
    return directusFetch<QuarantineInspectionRow[]>(`/items/mm_quarantine_inspections?limit=-1`);
  },

  async createInspection(
    payload: Partial<QuarantineInspectionRow>
  ): Promise<QuarantineInspectionRow> {
    return directusFetch<QuarantineInspectionRow>("/items/mm_quarantine_inspections", {
      method: "POST",
      body: payload,
    });
  },

  async listDispositionsByCaseId(caseId: number): Promise<QuarantineDispositionRow[]> {
    const filter = encodeURIComponent(JSON.stringify({ case_id: { _eq: caseId } }));
    return directusFetch<QuarantineDispositionRow[]>(
      `/items/mm_quarantine_dispositions?limit=-1&sort=id&filter=${filter}`
    );
  },

  async listAllDispositions(): Promise<QuarantineDispositionRow[]> {
    return directusFetch<QuarantineDispositionRow[]>(`/items/mm_quarantine_dispositions?limit=-1`);
  },

  async findDispositionByIdempotencyKey(key: string): Promise<QuarantineDispositionRow | null> {
    const filter = encodeURIComponent(JSON.stringify({ idempotency_key: { _eq: key } }));
    const rows = await directusFetch<QuarantineDispositionRow[]>(
      `/items/mm_quarantine_dispositions?limit=1&filter=${filter}`
    );
    return rows[0] ?? null;
  },

  async createDisposition(
    payload: Partial<QuarantineDispositionRow>
  ): Promise<QuarantineDispositionRow> {
    return directusFetch<QuarantineDispositionRow>("/items/mm_quarantine_dispositions", {
      method: "POST",
      body: payload,
    });
  },

  async updateDisposition(
    id: number,
    payload: Partial<QuarantineDispositionRow>
  ): Promise<QuarantineDispositionRow> {
    return directusFetch<QuarantineDispositionRow>(`/items/mm_quarantine_dispositions/${id}`, {
      method: "PATCH",
      body: payload,
    });
  },

  async deleteDisposition(id: number): Promise<void> {
    await directusFetch<void>(`/items/mm_quarantine_dispositions/${id}`, {
      method: "DELETE",
    });
  },

  async listApprovalsByCaseId(caseId: number): Promise<QuarantineApprovalRow[]> {
    const filter = encodeURIComponent(JSON.stringify({ case_id: { _eq: caseId } }));
    return directusFetch<QuarantineApprovalRow[]>(
      `/items/mm_quarantine_approvals?limit=-1&sort=-created_at&filter=${filter}`
    );
  },

  async createApproval(
    payload: Partial<QuarantineApprovalRow>
  ): Promise<QuarantineApprovalRow> {
    return directusFetch<QuarantineApprovalRow>("/items/mm_quarantine_approvals", {
      method: "POST",
      body: payload,
    });
  },

  async listAttachmentsByCaseId(caseId: number): Promise<QuarantineAttachmentRow[]> {
    const filter = encodeURIComponent(JSON.stringify({ case_id: { _eq: caseId } }));
    return directusFetch<QuarantineAttachmentRow[]>(
      `/items/mm_quarantine_attachments?limit=-1&sort=-uploaded_at&filter=${filter}`
    );
  },

  async createAttachment(
    payload: Partial<QuarantineAttachmentRow>
  ): Promise<QuarantineAttachmentRow> {
    return directusFetch<QuarantineAttachmentRow>("/items/mm_quarantine_attachments", {
      method: "POST",
      body: payload,
    });
  },

  async getConfiguredTimeZone(): Promise<string> {
    try {
      const filter = encodeURIComponent(JSON.stringify({ setting_key: { _eq: "time_zone" } }));
      const rows = await directusFetch<Array<{ setting_value?: string }>>(
        `/items/general_setting?limit=1&filter=${filter}&fields=setting_value`
      );
      const val = rows?.[0]?.setting_value?.trim();
      return val || "Asia/Manila";
    } catch {
      return "Asia/Manila";
    }
  },

  async fetchLookups(): Promise<QuarantineLookupData> {
    const safeFetch = async <T,>(path: string): Promise<T[]> => {
      try {
        const res = await directusFetch<T[]>(path);
        return Array.isArray(res) ? res : [];
      } catch {
        return [];
      }
    };

    const [timeZone, branchesRaw, usersRaw, departmentsRaw, suppliersRaw, reasonsRaw, productsRaw, onhandRaw] =
      await Promise.all([
        this.getConfiguredTimeZone(),
        safeFetch<Record<string, unknown>>("/items/branches?limit=200&fields=id,branch_name"),
        safeFetch<Record<string, unknown>>(
          "/items/user?limit=300&fields=user_id,user_fname,user_lname,user_email"
        ),
        safeFetch<Record<string, unknown>>(
          "/items/department?limit=200&fields=department_id,department_name"
        ),
        safeFetch<Record<string, unknown>>(
          "/items/suppliers?limit=300&fields=id,supplier_name"
        ),
        safeFetch<Record<string, unknown>>(
          "/items/qa_rejection_reasons?limit=200"
        ),
        safeFetch<Record<string, unknown>>(
          "/items/products?limit=500&filter[isActive][_eq]=1&fields=product_id,product_code,product_name,barcode,unit_of_measurement,cost_per_unit,is_serialized"
        ),
        safeFetch<Record<string, unknown>>("/items/v_mm_batch_onhand?limit=500"),
      ]);

    return {
      time_zone: timeZone,
      branches: branchesRaw
        .map((b) => ({
          id: Number(b.id ?? 0),
          name: String(b.branch_name ?? `Branch #${b.id}`),
        }))
        .filter((b) => b.id > 0),
      users: usersRaw
        .map((u) => {
          const id = Number(u.user_id ?? u.id ?? 0);
          const name = [u.user_fname, u.user_lname].filter(Boolean).join(" ").trim();
          return {
            id,
            name: name || String(u.user_email ?? `User #${id}`),
            email: String(u.user_email ?? ""),
          };
        })
        .filter((u) => u.id > 0),
      departments: departmentsRaw
        .map((d) => ({
          id: Number(d.department_id ?? d.id ?? 0),
          name: String(d.department_name ?? `Dept #${d.department_id ?? d.id}`),
        }))
        .filter((d) => d.id > 0),
      suppliers: suppliersRaw
        .map((s) => ({
          id: Number(s.id ?? 0),
          name: String(s.supplier_name ?? `Supplier #${s.id}`),
        }))
        .filter((s) => s.id > 0),
      defect_reasons: reasonsRaw
        .map((r) => ({
          id: Number(r.id ?? 0),
          code: String(r.code ?? r.reason_code ?? r.reason_name ?? `DEF-${r.id}`),
          name: String(r.reason_name ?? r.description ?? r.name ?? `Reason #${r.id}`),
          severity: r.severity ? String(r.severity) : null,
        }))
        .filter((r) => r.id > 0),
      products: productsRaw
        .map((p) => ({
          product_id: Number(p.product_id ?? 0),
          product_code: p.product_code ? String(p.product_code) : null,
          product_name: String(p.product_name ?? `Product #${p.product_id}`),
          barcode: p.barcode ? String(p.barcode) : null,
          unit_of_measurement: p.unit_of_measurement ? Number(p.unit_of_measurement) : null,
          cost_per_unit: Number(p.cost_per_unit ?? 0),
          is_serialized: Boolean(p.is_serialized),
        }))
        .filter((p) => p.product_id > 0),
      onhand_lots: onhandRaw
        .map((row) => ({
          branch_id: Number(row.branch_id ?? 0),
          product_id: Number(row.product_id ?? 0),
          inventory_lot_id: row.inventory_lot_id
            ? Number(row.inventory_lot_id)
            : row.lot_id
              ? Number(row.lot_id)
              : null,
          lot_no: row.lot_no ? String(row.lot_no) : row.batch_no ? String(row.batch_no) : null,
          batch_no: row.batch_no ? String(row.batch_no) : null,
          onhand_qty: Number(row.onhand_qty ?? row.available_qty ?? row.qty ?? 0),
          manufacture_date: row.manufacture_date ? String(row.manufacture_date) : null,
          expiry_date: row.expiry_date ? String(row.expiry_date) : null,
        }))
        .filter((row) => row.product_id > 0 && row.onhand_qty > 0),
    };
  },
};
