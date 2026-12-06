import { cookies } from "next/headers";
import {
  DIRECTUS_URL,
  headers as directusHeaders,
  getTodayDateString,
} from "@/app/api/manufacturing/directus-api";
import { nowUtcSql, parseUtc } from "@/lib/datetime";
import type {
  DispatchPlanDetail,
  DispatchPlanListItem,
  DispatchPlanSalesOrderRef,
  DispatchPlanStatus,
  DispatchPlanBudgetRow,
  EligibleInvoice,
  UnifiedRouteStop,
} from "@/modules/manufacturing-management/sales-and-fulfillment/dispatch-plan/shared.types";

export const LOCKED_VEHICLE_LABEL = "3rd Party Logistics";

export interface RawPostDispatchPlanRow {
  id: number;
  doc_no: string | null;
  driver_id?: number | null;
  vehicle_id?: number | null;
  encoder_id?: number | null;
  cleared_by?: number | null;
  starting_point?: number | null;
  total_distance?: number | null;
  status: DispatchPlanStatus | string;
  amount?: number | null;
  estimated_time_of_dispatch?: string | null;
  estimated_time_of_arrival?: string | null;
  time_of_dispatch?: string | null;
  time_of_arrival?: string | null;
  date_encoded?: string | null;
  remarks?: string | null;
  is_not_payroll?: number | boolean | null;
  is_liquidated?: number | null;
  rejection_reason?: string | null;
  approved_by?: number | null;
  approved_at?: string | null;
  rejected_by?: number | null;
  rejected_at?: string | null;
}

export interface RawPostDispatchStaffRow {
  id: number;
  post_dispatch_plan_id: number;
  user_id: number | null;
  role: "Driver" | "Helper" | string | null;
  is_present?: number | boolean | null;
}

export interface RawPostDispatchInvoiceRow {
  id: number;
  post_dispatch_plan_id: number | null;
  invoice_id: number | null;
  distance?: number | null;
  status?: string | null;
  sequence?: number | null;
  invoiceAt?: number | null;
  isCleared?: number | null;
  remarks?: string | null;
}

export interface RawPostDispatchBudgetRow {
  id: number;
  post_dispatch_plan_id: number | null;
  coa_id: number | null;
  remarks: string | null;
  amount: number | null;
}

export interface RawPostDispatchPurchaseRow {
  id: number;
  post_dispatch_plan_id: number | null;
  po_id: number | null;
  distance?: number | null;
  sequence?: number | null;
  status?: string | null;
}

export interface RawPostDispatchOtherRow {
  id: number;
  post_dispatch_plan_id: number | null;
  remarks?: string | null;
  distance?: number | null;
  sequence?: number | null;
  status?: string | null;
}

export interface RawSalesOrderRow {
  order_id: number;
  order_no: string;
  customer_code: string;
  branch_id: number | null;
  order_status: string;
  total_amount?: number | null;
  net_amount?: number | null;
  created_date?: string | null;
  order_date?: string | null;
}

export interface RawSalesInvoiceRow {
  invoice_id: number;
  order_id: string | number | Record<string, unknown> | null;
  invoice_no: string | null;
  total_amount?: number | null;
  net_amount?: number | null;
  transaction_status?: string | null;
  invoice_date?: string | null;
  isDispatched?: number | boolean | { type?: string; data?: number[] } | null;
  isReplaced?: number | boolean | { type?: string; data?: number[] } | null;
}

export interface RawUserRow {
  user_id: number;
  user_fname?: string | null;
  user_lname?: string | null;
  user_department?: number | null;
  user_position?: string | null;
}

export interface RawBranchRow {
  id: number;
  branch_name: string;
  branch_code?: string | null;
}

export interface RawCustomerRow {
  customer_code: string;
  customer_name?: string | null;
  store_name?: string | null;
  city?: string | null;
}

export function parseBitFlag(val: unknown): boolean {
  if (val === true || val === 1 || val === "1") return true;
  if (val && typeof val === "object" && "data" in val) {
    const data = (val as { data?: number[] }).data;
    if (Array.isArray(data) && data.length > 0) return data[0] === 1;
  }
  return false;
}

export function toId(val: unknown): number {
  if (typeof val === "number") return Number.isNaN(val) ? 0 : val;
  if (typeof val === "string") {
    const n = parseInt(val, 10);
    return Number.isNaN(n) ? 0 : n;
  }
  if (typeof val === "object" && val !== null) {
    const o = val as Record<string, unknown>;
    return (
      toId(o.order_id) ||
      toId(o.invoice_id) ||
      toId(o.sales_order_id) ||
      toId(o.product_id) ||
      toId(o.post_dispatch_plan_id) ||
      toId(o.user_id) ||
      toId(o.po_id) ||
      toId(o.coa_id) ||
      toId(o.id) ||
      0
    );
  }
  return 0;
}

export function isValidInvoice(raw: RawSalesInvoiceRow): boolean {
  if (parseBitFlag(raw.isReplaced)) return false;
  const st = String(raw.transaction_status || "").trim().toLowerCase();
  if (st === "cancelled" || st === "void" || st === "voided") return false;
  return Number(raw.invoice_id) > 0;
}

export function formatUserName(u?: RawUserRow | null): string {
  if (!u) return "-";
  const name = [u.user_fname, u.user_lname].filter(Boolean).join(" ").trim();
  return name || "-";
}

export async function getUserIdFromToken(): Promise<number | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("vos_mm_access_token")?.value;
    if (!token) return null;
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const p = parts[1];
    const b64 = p.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const json = Buffer.from(padded, "base64").toString("utf8");
    const payload = JSON.parse(json);
    return Number(payload.user_id || payload.userId || payload.sub) || null;
  } catch {
    return null;
  }
}

export function sanitizeDirectusError(errTxt: string, status?: number): string {
  const lower = (errTxt || "").toLowerCase();
  if (
    status === 503 ||
    lower.includes("under pressure") ||
    lower.includes("service_unavailable") ||
    lower.includes("unavailable")
  ) {
    return "System / API Under Pressure. Please retry in a few moments.";
  }
  if (status === 401 || status === 403 || lower.includes("unauthorized") || lower.includes("forbidden")) {
    return "Session expired or unauthorized. Please re-authenticate.";
  }
  if (status === 404) {
    return "Requested record or resource not found.";
  }
  if (status && status >= 500) {
    return "Service temporarily unavailable. Please retry shortly.";
  }
  try {
    const parsed = JSON.parse(errTxt);
    if (parsed.errors && Array.isArray(parsed.errors) && parsed.errors.length > 0) {
      const msg = parsed.errors[0]?.message;
      if (typeof msg === "string" && msg.trim()) {
        if (msg.toLowerCase().includes("under pressure")) {
          return "System / API Under Pressure. Please retry in a few moments.";
        }
        return msg;
      }
    }
  } catch {
    // not JSON
  }
  return "An unexpected error occurred while communicating with the data service.";
}

export async function directusGet<T>(path: string): Promise<T[]> {
  const res = await fetch(`${DIRECTUS_URL}${path}`, {
    headers: directusHeaders,
    cache: "no-store",
  });
  if (!res.ok) {
    const errTxt = await res.text().catch(() => "");
    console.error(`[Directus GET Error] ${path} (HTTP ${res.status}):`, errTxt);
    throw new Error(sanitizeDirectusError(errTxt, res.status));
  }
  const json = await res.json();
  return Array.isArray(json.data) ? json.data : [];
}

export async function directusGetOne<T>(path: string): Promise<T | null> {
  const res = await fetch(`${DIRECTUS_URL}${path}`, {
    headers: directusHeaders,
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errTxt = await res.text().catch(() => "");
    console.error(`[Directus GET Error] ${path} (HTTP ${res.status}):`, errTxt);
    throw new Error(sanitizeDirectusError(errTxt, res.status));
  }
  const json = await res.json();
  return json.data ?? null;
}

export async function generateDispatchNo(): Promise<string> {
  const todayStr = await getTodayDateString();
  const todayCompact = todayStr.replace(/-/g, "");
  const prefix = `DP-${todayCompact}-`;
  try {
    const rows = await directusGet<{ doc_no: string }>(
      `/items/post_dispatch_plan?filter[doc_no][_starts_with]=${encodeURIComponent(
        prefix
      )}&sort=-doc_no&limit=1&fields=doc_no`
    );
    if (rows.length > 0 && rows[0].doc_no) {
      const tail = rows[0].doc_no.slice(prefix.length);
      const parsed = parseInt(tail, 10);
      if (!Number.isNaN(parsed)) {
        return `${prefix}${String(parsed + 1).padStart(4, "0")}`;
      }
    }
  } catch (err) {
    console.warn("[Dispatch Plan] Failed to sequence doc_no:", err);
  }
  return `${prefix}0001`;
}

export function extractOrderRefFromInvoice(raw: RawSalesInvoiceRow): {
  orderIdNum: number | null;
  orderNoStr: string | null;
} {
  let orderIdNum: number | null = null;
  let orderNoStr: string | null = null;

  if (typeof raw.order_id === "object" && raw.order_id !== null) {
    const rel = raw.order_id as Record<string, unknown>;
    const num = Number(rel.order_id || rel.id || 0);
    if (num > 0) orderIdNum = num;
    if (rel.order_no) orderNoStr = String(rel.order_no).trim();
  } else if (raw.order_id !== undefined && raw.order_id !== null) {
    const rawStr = String(raw.order_id).trim();
    if (rawStr) {
      const num = Number(rawStr);
      if (!Number.isNaN(num) && num > 0 && /^\d+$/.test(rawStr)) {
        orderIdNum = num;
      } else {
        orderNoStr = rawStr;
      }
    }
  }
  return { orderIdNum, orderNoStr };
}

/**
 * Resolves `sales_order` rows referenced by `sales_invoice.order_id`
 * (handles both numeric `order_id` and string `order_no`).
 */
export async function resolveOrdersForInvoices(
  invoices: RawSalesInvoiceRow[]
): Promise<{
  orders: RawSalesOrderRow[];
  orderByInvoiceId: Map<number, RawSalesOrderRow>;
}> {
  if (invoices.length === 0) {
    return { orders: [], orderByInvoiceId: new Map() };
  }

  const numericIds = new Set<number>();
  const orderNos = new Set<string>();
  const refsByInvoice = new Map<number, { orderIdNum: number | null; orderNoStr: string | null }>();

  for (const inv of invoices) {
    const invId = Number(inv.invoice_id);
    if (!invId) continue;
    const refs = extractOrderRefFromInvoice(inv);
    refsByInvoice.set(invId, refs);
    if (refs.orderIdNum) numericIds.add(refs.orderIdNum);
    if (refs.orderNoStr) orderNos.add(refs.orderNoStr);
  }

  const fields =
    "order_id,order_no,customer_code,branch_id,order_status,total_amount,net_amount,created_date,order_date";
  const allOrders: RawSalesOrderRow[] = [];
  const chunkSize = 60;

  const numArr = Array.from(numericIds);
  for (let i = 0; i < numArr.length; i += chunkSize) {
    const chunk = numArr.slice(i, i + chunkSize);
    const rows = await directusGet<RawSalesOrderRow>(
      `/items/sales_order?filter[order_id][_in]=${chunk.join(",")}&limit=-1&fields=${fields}`
    );
    allOrders.push(...rows);
  }

  const strArr = Array.from(orderNos);
  for (let i = 0; i < strArr.length; i += chunkSize) {
    const chunk = strArr.slice(i, i + chunkSize);
    const rows = await directusGet<RawSalesOrderRow>(
      `/items/sales_order?filter[order_no][_in]=${chunk
        .map((s) => encodeURIComponent(s))
        .join(",")}&limit=-1&fields=${fields}`
    );
    allOrders.push(...rows);
  }

  const uniqueOrdersMap = new Map<number, RawSalesOrderRow>();
  const orderByNoMap = new Map<string, RawSalesOrderRow>();
  for (const so of allOrders) {
    const oId = Number(so.order_id);
    uniqueOrdersMap.set(oId, so);
    if (so.order_no) {
      orderByNoMap.set(so.order_no.trim().toLowerCase(), so);
    }
  }

  const orderByInvoiceId = new Map<number, RawSalesOrderRow>();
  for (const [invId, refs] of refsByInvoice.entries()) {
    const byId = refs.orderIdNum ? uniqueOrdersMap.get(refs.orderIdNum) : undefined;
    const byNo = refs.orderNoStr ? orderByNoMap.get(refs.orderNoStr.toLowerCase()) : undefined;
    const matched = byId || byNo;
    if (matched) {
      orderByInvoiceId.set(invId, matched);
    }
  }

  return {
    orders: Array.from(uniqueOrdersMap.values()),
    orderByInvoiceId,
  };
}

/**
 * Indexes valid `sales_invoice` rows by both numeric `order_id` and lowercase string `order_no`
 * because `sales_invoice.order_id` is varchar(255) and may store either identifier.
 */
export function indexInvoicesByOrder(
  invoices: RawSalesInvoiceRow[]
): Map<string, EligibleInvoice[]> {
  const map = new Map<string, EligibleInvoice[]>();

  const add = (key: string, inv: EligibleInvoice) => {
    const norm = key.trim().toLowerCase();
    if (!norm) return;
    const list = map.get(norm) || [];
    if (!list.some((x) => x.invoice_id === inv.invoice_id)) {
      list.push(inv);
      map.set(norm, list);
    }
  };

  for (const raw of invoices) {
    if (!isValidInvoice(raw)) continue;
    const inv: EligibleInvoice = {
      invoice_id: Number(raw.invoice_id),
      invoice_no: raw.invoice_no ? String(raw.invoice_no).trim() : `INV-${raw.invoice_id}`,
      total_amount: Number(raw.total_amount ?? raw.net_amount ?? 0),
      transaction_status: raw.transaction_status ?? null,
      invoice_date: raw.invoice_date ?? null,
    };

    if (typeof raw.order_id === "object" && raw.order_id !== null) {
      const rel = raw.order_id as Record<string, unknown>;
      if (rel.order_id) add(String(rel.order_id), inv);
      if (rel.id) add(String(rel.id), inv);
      if (rel.order_no) add(String(rel.order_no), inv);
    } else if (raw.order_id !== undefined && raw.order_id !== null) {
      add(String(raw.order_id), inv);
    }
  }

  return map;
}

export function getInvoicesForOrder(
  invoiceMap: Map<string, EligibleInvoice[]>,
  orderId: number,
  orderNo: string
): EligibleInvoice[] {
  const seen = new Set<number>();
  const combined: EligibleInvoice[] = [];
  const candidates = [
    ...(invoiceMap.get(String(orderId).toLowerCase()) || []),
    ...(orderNo ? invoiceMap.get(orderNo.trim().toLowerCase()) || [] : []),
  ];
  for (const inv of candidates) {
    if (!seen.has(inv.invoice_id)) {
      seen.add(inv.invoice_id);
      combined.push(inv);
    }
  }
  return combined;
}

export async function fetchInvoicesForOrders(
  orders: Pick<RawSalesOrderRow, "order_id" | "order_no">[]
): Promise<{
  invoiceMap: Map<string, EligibleInvoice[]>;
  rawInvoices: RawSalesInvoiceRow[];
}> {
  if (orders.length === 0) return { invoiceMap: new Map(), rawInvoices: [] };

  const keys = Array.from(
    new Set(
      orders
        .flatMap((o) => [String(o.order_id), o.order_no ? o.order_no.trim() : ""])
        .filter(Boolean)
    )
  );

  const allInvoices: RawSalesInvoiceRow[] = [];
  const chunkSize = 80;
  for (let i = 0; i < keys.length; i += chunkSize) {
    const chunk = keys.slice(i, i + chunkSize);
    const encoded = chunk.map((k) => encodeURIComponent(k)).join(",");
    const rows = await directusGet<RawSalesInvoiceRow>(
      `/items/sales_invoice?filter[order_id][_in]=${encoded}&limit=-1&fields=invoice_id,order_id,invoice_no,total_amount,net_amount,transaction_status,invoice_date,isDispatched,isReplaced`
    );
    allInvoices.push(...rows);
  }

  const validRaw = allInvoices.filter(isValidInvoice);
  return {
    invoiceMap: indexInvoicesByOrder(validRaw),
    rawInvoices: validRaw,
  };
}

export async function resolveSupplierNameMap(
  rawValues: Array<string | number | Record<string, unknown> | null | undefined>
): Promise<Map<number, string>> {
  const supplierIds = Array.from(
    new Set(
      rawValues
        .map((val) => {
          if (typeof val === "number") return val > 0 ? val : 0;
          if (typeof val === "string") {
            const trimmed = val.trim();
            return /^\d+$/.test(trimmed) ? Number(trimmed) : 0;
          }
          if (typeof val === "object" && val !== null) {
            return Number((val as Record<string, unknown>).id || 0);
          }
          return 0;
        })
        .filter((id) => id > 0)
    )
  );

  if (supplierIds.length === 0) return new Map();

  const rows = await directusGet<{ id: number; supplier_name?: string | null }>(
    `/items/suppliers?filter[id][_in]=${supplierIds.join(",")}&limit=-1&fields=id,supplier_name`
  ).catch(() => [] as { id: number; supplier_name?: string | null }[]);

  return new Map(
    rows
      .filter((r) => r.id && r.supplier_name)
      .map((r) => [Number(r.id), String(r.supplier_name).trim()])
  );
}

export function formatSupplierName(
  val: string | number | Record<string, unknown> | null | undefined,
  supplierMap: Map<number, string>
): string | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if (typeof obj.supplier_name === "string" && obj.supplier_name.trim()) {
      return obj.supplier_name.trim();
    }
    const id = Number(obj.id || 0);
    return id && supplierMap.has(id) ? supplierMap.get(id)! : null;
  }
  if (typeof val === "number") {
    return supplierMap.get(val) || String(val);
  }
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    return supplierMap.get(Number(trimmed)) || trimmed;
  }
  return trimmed;
}

export async function isVehicle3PL(vehicleId: number | null): Promise<boolean> {
  if (vehicleId === 0 || vehicleId === null) return true;
  const [vRow] = await directusGet<{
    vehicle_id: number;
    name?: string;
    vehicle_plate?: string;
    vehicle_type?: number;
  }>(
    `/items/vehicles?filter[vehicle_id][_eq]=${vehicleId}&limit=1&fields=vehicle_id,name,vehicle_plate,vehicle_type`
  ).catch(() => []);
  if (!vRow) return false;
  const n = String(vRow.name || "").toLowerCase();
  const p = String(vRow.vehicle_plate || "").toLowerCase();
  return (
    n.includes("third party") ||
    n.includes("3rd party") ||
    p.includes("3pl") ||
    Number(vRow.vehicle_type) === 8 ||
    Number(vRow.vehicle_id) === 245
  );
}

/**
 * Enriches a paginated list of `post_dispatch_plan` rows with branch, driver, helper,
 * creator, approver/rejector names, stop counts, and linked sales order statuses.
 */
export async function enrichDispatchPlanList(
  rows: RawPostDispatchPlanRow[]
): Promise<DispatchPlanListItem[]> {
  if (rows.length === 0) return [];

  const planIds = rows.map((r) => Number(r.id)).filter(Boolean);
  const branchIds = Array.from(
    new Set(rows.map((r) => Number(r.starting_point)).filter((n) => !Number.isNaN(n) && n > 0))
  );
  const vehicleIds = Array.from(
    new Set(rows.map((r) => Number(r.vehicle_id)).filter((n) => !Number.isNaN(n) && n > 0))
  );

  const [branches, staffRows, pdiRows, purchaseRows, otherRows, vehiclesRaw] = await Promise.all([
    branchIds.length > 0
      ? directusGet<RawBranchRow>(
          `/items/branches?filter[id][_in]=${branchIds.join(",")}&limit=-1&fields=id,branch_name,branch_code`
        )
      : Promise.resolve([]),
    planIds.length > 0
      ? directusGet<RawPostDispatchStaffRow>(
          `/items/post_dispatch_plan_staff?filter[post_dispatch_plan_id][_in]=${planIds.join(
            ","
          )}&limit=-1&fields=id,post_dispatch_plan_id,user_id,role,is_present`
        ).catch(() => [] as RawPostDispatchStaffRow[])
      : Promise.resolve([]),
    planIds.length > 0
      ? directusGet<RawPostDispatchInvoiceRow>(
          `/items/post_dispatch_invoices?filter[post_dispatch_plan_id][_in]=${planIds.join(
            ","
          )}&limit=-1&fields=id,post_dispatch_plan_id,invoice_id,sequence,status`
        )
      : Promise.resolve([]),
    planIds.length > 0
      ? directusGet<RawPostDispatchPurchaseRow>(
          `/items/post_dispatch_purchases?filter[post_dispatch_plan_id][_in]=${planIds.join(
            ","
          )}&limit=-1&fields=id,post_dispatch_plan_id,po_id,sequence`
        ).catch(() => [] as RawPostDispatchPurchaseRow[])
      : Promise.resolve([]),
    planIds.length > 0
      ? directusGet<RawPostDispatchOtherRow>(
          `/items/post_dispatch_plan_others?filter[post_dispatch_plan_id][_in]=${planIds.join(
            ","
          )}&limit=-1&fields=id,post_dispatch_plan_id,sequence`
        ).catch(() => [] as RawPostDispatchOtherRow[])
      : Promise.resolve([]),
    vehicleIds.length > 0
      ? directusGet<{ vehicle_id: number; vehicle_plate: string; name?: string | null }>(
          `/items/vehicles?filter[vehicle_id][_in]=${vehicleIds.join(",")}&limit=-1&fields=vehicle_id,vehicle_plate,name`
        ).catch(() => [] as { vehicle_id: number; vehicle_plate: string; name?: string | null }[])
      : Promise.resolve([]),
  ]);

  // Resolve driver / helper IDs from post_dispatch_plan_staff + header driver_id
  const driverIdByPlan = new Map<number, number | null>();
  const helperIdByPlan = new Map<number, number | null>();
  for (const r of rows) {
    driverIdByPlan.set(Number(r.id), r.driver_id ? Number(r.driver_id) : null);
    helperIdByPlan.set(Number(r.id), null);
  }
  for (const st of staffRows) {
    const pId = toId(st.post_dispatch_plan_id);
    const uId = toId(st.user_id);
    if (!pId || !uId) continue;
    if (st.role === "Driver" && !driverIdByPlan.get(pId)) {
      driverIdByPlan.set(pId, uId);
    }
    if (st.role === "Helper" && !helperIdByPlan.get(pId)) {
      helperIdByPlan.set(pId, uId);
    }
  }

  const userIds = Array.from(
    new Set(
      [
        ...rows.flatMap((r) => [r.driver_id, r.encoder_id, r.approved_by, r.rejected_by]),
        ...Array.from(driverIdByPlan.values()),
        ...Array.from(helperIdByPlan.values()),
      ]
        .map((id) => Number(id))
        .filter((n) => !Number.isNaN(n) && n > 0)
    )
  );

  const invoiceIds = Array.from(
    new Set(pdiRows.map((p) => toId(p.invoice_id)).filter((n) => n > 0))
  );

  const [users, invoiceRows] = await Promise.all([
    userIds.length > 0
      ? directusGet<RawUserRow>(
          `/items/user?filter[user_id][_in]=${userIds.join(",")}&limit=-1&fields=user_id,user_fname,user_lname`
        )
      : Promise.resolve([]),
    invoiceIds.length > 0
      ? directusGet<RawSalesInvoiceRow>(
          `/items/sales_invoice?filter[invoice_id][_in]=${invoiceIds.join(
            ","
          )}&limit=-1&fields=invoice_id,order_id,invoice_no,transaction_status,isReplaced`
        )
      : Promise.resolve([]),
  ]);

  const { orderByInvoiceId } = await resolveOrdersForInvoices(invoiceRows);

  const branchMap = new Map(branches.map((b) => [Number(b.id), b.branch_name]));
  const userMap = new Map(users.map((u) => [Number(u.user_id), formatUserName(u)]));
  const vehicleMap = new Map(
    vehiclesRaw.map((v) => {
      const vId = Number(v.vehicle_id);
      const is3PL =
        v.name?.toLowerCase().includes("third party") ||
        v.name?.toLowerCase().includes("3rd party") ||
        v.vehicle_plate?.toLowerCase().includes("3pl") ||
        vId === 245;
      const plate = v.vehicle_plate?.trim();
      const name = v.name?.trim();
      const label = plate
        ? name
          ? `${plate} — ${name}`
          : plate
        : name || (is3PL ? "3PL — Third Party Logistics" : `Vehicle #${vId}`);
      return [vId, label];
    })
  );

  const orderStatusMapByPlan = new Map<number, Set<string>>();
  const uniqueDeliveryOrderIdsByPlan = new Map<number, Set<number>>();
  const unlinkedInvoiceCountByPlan = new Map<number, number>();

  for (const pdi of pdiRows) {
    const pId = toId(pdi.post_dispatch_plan_id);
    const invId = toId(pdi.invoice_id);
    if (!pId || !invId) continue;

    const so = orderByInvoiceId.get(invId);
    if (so) {
      if (!uniqueDeliveryOrderIdsByPlan.has(pId)) {
        uniqueDeliveryOrderIdsByPlan.set(pId, new Set());
      }
      uniqueDeliveryOrderIdsByPlan.get(pId)!.add(Number(so.order_id));

      if (so.order_status) {
        if (!orderStatusMapByPlan.has(pId)) {
          orderStatusMapByPlan.set(pId, new Set());
        }
        orderStatusMapByPlan.get(pId)!.add(so.order_status);
      }
    } else {
      unlinkedInvoiceCountByPlan.set(pId, (unlinkedInvoiceCountByPlan.get(pId) || 0) + 1);
    }
  }

  const extraStopCountByPlan = new Map<number, number>();
  for (const po of purchaseRows) {
    const pId = toId(po.post_dispatch_plan_id);
    if (pId) extraStopCountByPlan.set(pId, (extraStopCountByPlan.get(pId) || 0) + 1);
  }
  for (const oth of otherRows) {
    const pId = toId(oth.post_dispatch_plan_id);
    if (pId) extraStopCountByPlan.set(pId, (extraStopCountByPlan.get(pId) || 0) + 1);
  }

  return rows.map((r) => {
    const pId = Number(r.id);
    const branchId = r.starting_point ? Number(r.starting_point) : null;
    const driverId = driverIdByPlan.get(pId) ?? null;
    const helperId = helperIdByPlan.get(pId) ?? null;
    const createdBy = r.encoder_id ? Number(r.encoder_id) : null;
    const approvedBy = r.approved_by ? Number(r.approved_by) : null;
    const rejectedBy = r.rejected_by ? Number(r.rejected_by) : null;

    const deliveryStopsCount =
      (uniqueDeliveryOrderIdsByPlan.get(pId)?.size || 0) +
      (unlinkedInvoiceCountByPlan.get(pId) || 0);
    const totalStops = deliveryStopsCount + (extraStopCountByPlan.get(pId) || 0);

    return {
      dispatch_id: pId,
      dispatch_no: r.doc_no || `DP-${pId}`,
      branch_id: branchId,
      branch_name: branchId ? branchMap.get(branchId) || "-" : "-",
      driver_id: driverId,
      driver_name: driverId ? userMap.get(driverId) || "-" : "-",
      helper_id: helperId,
      helper_name: helperId ? userMap.get(helperId) || "-" : "-",
      vehicle_id: r.vehicle_id ? Number(r.vehicle_id) : null,
      vehicle_name:
        r.vehicle_id && vehicleMap.has(Number(r.vehicle_id))
          ? vehicleMap.get(Number(r.vehicle_id))!
          : LOCKED_VEHICLE_LABEL,
      departure_date: r.estimated_time_of_dispatch ?? r.time_of_dispatch ?? null,
      arrival_date: r.estimated_time_of_arrival ?? r.time_of_arrival ?? null,
      total_amount: r.amount !== null && r.amount !== undefined ? Number(r.amount) : null,
      total_weight: null,
      status: r.status as DispatchPlanStatus,
      order_statuses: Array.from(orderStatusMapByPlan.get(pId) || []),
      created_at: r.date_encoded ?? null,
      created_by: createdBy,
      created_by_name: createdBy ? userMap.get(createdBy) || "-" : "-",
      approved_by: approvedBy,
      approved_by_name: approvedBy ? userMap.get(approvedBy) || null : null,
      approved_at: r.approved_at ?? null,
      rejected_by: rejectedBy,
      rejected_by_name: rejectedBy ? userMap.get(rejectedBy) || null : null,
      rejected_at: r.rejected_at ?? null,
      rejection_reason: r.rejection_reason ?? null,
      remarks: r.remarks ?? null,
      stop_count: totalStops,
    };
  });
}

/**
 * Fetches full detail of a single `post_dispatch_plan` including linked sales orders,
 * linked invoices, customer info, COA budget rows, crew, and sequenced route stops.
 */
export async function fetchFullDispatchPlanDetail(
  planId: number
): Promise<DispatchPlanDetail | null> {
  const row = await directusGetOne<RawPostDispatchPlanRow>(
    `/items/post_dispatch_plan/${planId}?fields=*`
  );
  if (!row) return null;

  const [enrichedList, pdiRows, rawBudgets, rawPurchases, rawOthers] = await Promise.all([
    enrichDispatchPlanList([row]),
    directusGet<RawPostDispatchInvoiceRow>(
      `/items/post_dispatch_invoices?filter[post_dispatch_plan_id][_eq]=${planId}&limit=-1&sort=sequence,id&fields=id,post_dispatch_plan_id,invoice_id,distance,status,sequence,invoiceAt,isCleared,remarks`
    ),
    directusGet<RawPostDispatchBudgetRow>(
      `/items/post_dispatch_budgeting?filter[post_dispatch_plan_id][_eq]=${planId}&limit=-1&fields=id,post_dispatch_plan_id,coa_id,remarks,amount`
    ),
    directusGet<RawPostDispatchPurchaseRow>(
      `/items/post_dispatch_purchases?filter[post_dispatch_plan_id][_eq]=${planId}&limit=-1&sort=sequence,id&fields=id,post_dispatch_plan_id,po_id,distance,sequence,status`
    ).catch(() => [] as RawPostDispatchPurchaseRow[]),
    directusGet<RawPostDispatchOtherRow>(
      `/items/post_dispatch_plan_others?filter[post_dispatch_plan_id][_eq]=${planId}&limit=-1&sort=sequence,id&fields=id,post_dispatch_plan_id,remarks,distance,sequence,status`
    ).catch(() => [] as RawPostDispatchOtherRow[]),
  ]);

  const base = enrichedList[0];
  const invoiceIds = Array.from(
    new Set(pdiRows.map((p) => toId(p.invoice_id)).filter((n) => n > 0))
  );
  const coaIds = Array.from(
    new Set(rawBudgets.map((b) => toId(b.coa_id)).filter((n) => n > 0))
  );
  const poIds = Array.from(
    new Set(rawPurchases.map((p) => toId(p.po_id)).filter((n) => n > 0))
  );

  const [rawInvoices, coaRows, poRows] = await Promise.all([
    invoiceIds.length > 0
      ? directusGet<RawSalesInvoiceRow>(
          `/items/sales_invoice?filter[invoice_id][_in]=${invoiceIds.join(
            ","
          )}&limit=-1&fields=invoice_id,order_id,invoice_no,total_amount,net_amount,transaction_status,invoice_date,isDispatched,isReplaced`
        )
      : Promise.resolve([]),
    coaIds.length > 0
      ? directusGet<{ coa_id: number; account_title: string; gl_code?: string }>(
          `/items/chart_of_accounts?filter[coa_id][_in]=${coaIds.join(
            ","
          )}&limit=-1&fields=coa_id,account_title,gl_code`
        )
      : Promise.resolve([]),
    poIds.length > 0
      ? directusGet<{
          purchase_order_id: number;
          purchase_order_no: string;
          supplier_name?: string | number | Record<string, unknown> | null;
        }>(
          `/items/purchase_order?filter[purchase_order_id][_in]=${poIds.join(
            ","
          )}&limit=-1&fields=purchase_order_id,purchase_order_no,supplier_name`
        ).catch(
          () =>
            [] as {
              purchase_order_id: number;
              purchase_order_no: string;
              supplier_name?: string | number | Record<string, unknown> | null;
            }[]
        )
      : Promise.resolve([]),
  ]);

  const poSupplierMap = await resolveSupplierNameMap(poRows.map((p) => p.supplier_name));

  const { orders, orderByInvoiceId } = await resolveOrdersForInvoices(rawInvoices);
  const orderIds = Array.from(new Set(orders.map((o) => Number(o.order_id)).filter(Boolean)));
  const customerCodes = Array.from(new Set(orders.map((o) => o.customer_code).filter(Boolean)));

  const [customers, rawOrderDetails] = await Promise.all([
    customerCodes.length > 0
      ? directusGet<RawCustomerRow>(
          `/items/customer?filter[customer_code][_in]=${customerCodes
            .map((c) => encodeURIComponent(c))
            .join(",")}&limit=-1&fields=customer_code,customer_name,store_name,city`
        )
      : Promise.resolve([]),
    orderIds.length > 0
      ? directusGet<Record<string, unknown>>(
          `/items/sales_order_details?filter[order_id][_in]=${orderIds.join(",")}&limit=-1`
        ).catch(async () =>
          directusGet<Record<string, unknown>>(
            `/items/sales_order_details?filter[order_id][_in]=${orderIds.join(
              ","
            )}&fields=detail_id,order_id,product_id,ordered_quantity&limit=-1`
          ).catch(() => [])
        )
      : Promise.resolve([]),
  ]);

  const productIds = Array.from(
    new Set(rawOrderDetails.map((d) => toId(d.product_id)).filter((id) => id > 0))
  );
  const productRows =
    productIds.length > 0
      ? await directusGet<Record<string, unknown>>(
          `/items/products?filter[product_id][_in]=${productIds.join(
            ","
          )}&fields=product_id,product_name,product_code&limit=-1`
        ).catch(async () =>
          directusGet<Record<string, unknown>>(
            `/items/products?filter[product_id][_in]=${productIds.join(",")}&limit=-1`
          ).catch(() => [])
        )
      : [];

  const prodNameMap = new Map<number, string>();
  for (const p of productRows) {
    const pId = toId(p.product_id || p.id);
    const pName = String(
      p.product_name || p.description || p.name || p.product_code || `Product #${pId}`
    ).trim();
    if (pId) prodNameMap.set(pId, pName);
  }

  const productAggMap = new Map<
    string,
    { product_id?: number; product_name: string; total_quantity: number }
  >();
  for (const sod of rawOrderDetails) {
    const pId = toId(sod.product_id);
    let pName = "";
    if (typeof sod.product_id === "object" && sod.product_id !== null) {
      const rel = sod.product_id as Record<string, unknown>;
      pName = String(rel.product_name || rel.description || rel.name || rel.product_code || "").trim();
    }
    if (!pName && pId) {
      pName = prodNameMap.get(pId) || `Product #${pId}`;
    }
    if (!pName) {
      pName = `Item #${toId(sod.detail_id) || "Unknown"}`;
    }

    const qty = Number(
      sod.ordered_quantity ?? sod.quantity ?? sod.allocated_quantity ?? sod.served_quantity ?? 0
    );
    const existing = productAggMap.get(pName);
    if (existing) {
      existing.total_quantity += qty;
    } else {
      productAggMap.set(pName, {
        product_id: pId || undefined,
        product_name: pName,
        total_quantity: qty,
      });
    }
  }

  const productsSummary = Array.from(productAggMap.values()).sort((a, b) =>
    a.product_name.localeCompare(b.product_name)
  );

  const invoiceRowMap = new Map(rawInvoices.map((i) => [Number(i.invoice_id), i]));
  const customerMap = new Map(customers.map((c) => [c.customer_code, c]));
  const coaMap = new Map(coaRows.map((c) => [Number(c.coa_id), c]));
  const poMap = new Map(poRows.map((p) => [Number(p.purchase_order_id), p]));

  // Group post_dispatch_invoices rows by sales_order_id, preserving sequence order
  const orderGroupMap = new Map<
    number,
    {
      firstPdiId: number;
      minSequence: number;
      so: RawSalesOrderRow;
      invoices: EligibleInvoice[];
    }
  >();

  for (let idx = 0; idx < pdiRows.length; idx++) {
    const pdi = pdiRows[idx];
    const invId = toId(pdi.invoice_id);
    if (!invId) continue;
    const rawInv = invoiceRowMap.get(invId);
    const so = orderByInvoiceId.get(invId);
    if (!so) continue;

    const invEntry: EligibleInvoice = {
      invoice_id: invId,
      invoice_no: rawInv?.invoice_no ? String(rawInv.invoice_no).trim() : `INV-${invId}`,
      total_amount: Number(rawInv?.total_amount ?? rawInv?.net_amount ?? 0),
      transaction_status: rawInv?.transaction_status ?? null,
      invoice_date: rawInv?.invoice_date ?? null,
    };

    const soId = Number(so.order_id);
    const seq = Number(pdi.sequence ?? idx + 1);
    const existing = orderGroupMap.get(soId);
    if (existing) {
      if (!existing.invoices.some((i) => i.invoice_id === invId)) {
        existing.invoices.push(invEntry);
      }
      if (seq < existing.minSequence) existing.minSequence = seq;
    } else {
      orderGroupMap.set(soId, {
        firstPdiId: Number(pdi.id),
        minSequence: seq,
        so,
        invoices: [invEntry],
      });
    }
  }

  const sortedOrderGroups = Array.from(orderGroupMap.values()).sort(
    (a, b) => a.minSequence - b.minSequence
  );

  const salesOrders: DispatchPlanSalesOrderRef[] = sortedOrderGroups.map((group) => {
    const { so, invoices: invs, firstPdiId } = group;
    const cust = so.customer_code ? customerMap.get(so.customer_code) : undefined;
    const primaryInv = invs[0] || null;
    const invTotal =
      invs.length > 0
        ? invs.reduce((sum, x) => sum + Number(x.total_amount || 0), 0)
        : Number(so.total_amount ?? so.net_amount ?? 0);

    return {
      detail_id: firstPdiId,
      sales_order_id: Number(so.order_id),
      order_no: so.order_no || `SO-${so.order_id}`,
      order_status: so.order_status || "-",
      customer_code: so.customer_code || "-",
      customer_name: cust?.customer_name || so.customer_code || "-",
      store_name: cust?.store_name || cust?.customer_name || "-",
      city: cust?.city || "-",
      invoice_id: primaryInv?.invoice_id ?? null,
      invoice_no: primaryInv?.invoice_no ?? null,
      invoices: invs,
      amount: invTotal,
      weight: null,
      created_date: so.created_date ?? so.order_date ?? null,
    };
  });

  const budgetRows: DispatchPlanBudgetRow[] = rawBudgets.map((b) => {
    const cId = toId(b.coa_id);
    const coa = coaMap.get(cId);
    return {
      id: Number(b.id),
      coa_id: cId,
      account_title: coa?.account_title || (cId ? `COA #${cId}` : "-"),
      gl_code: coa?.gl_code || "",
      amount: Number(b.amount || 0),
      remarks: b.remarks ?? null,
    };
  });

  const totalInvoiceCount = salesOrders.reduce(
    (sum, s) => sum + (s.invoices.length > 0 ? s.invoices.length : 1),
    0
  );

  const deliveryStops: UnifiedRouteStop[] = sortedOrderGroups.map((group, idx) => {
    const soRef = salesOrders[idx];
    return {
      id: `so-${soRef.sales_order_id}`,
      type: "DELIVERY",
      sequence: group.minSequence || idx + 1,
      sales_order_id: soRef.sales_order_id,
      order_no: soRef.order_no,
      order_status: soRef.order_status,
      customer_name: soRef.customer_name,
      store_name: soRef.store_name,
      city: soRef.city,
      invoices: soRef.invoices,
      amount: soRef.amount,
      weight: soRef.weight || 0,
    };
  });

  const poStops: UnifiedRouteStop[] = rawPurchases.map((po, idx) => {
    const pId = toId(po.po_id);
    const poInfo = poMap.get(pId);
    return {
      id: `po-${pId}-${po.id}`,
      type: "PO",
      sequence: Number(po.sequence ?? deliveryStops.length + idx + 1),
      po_id: pId,
      po_no: poInfo?.purchase_order_no || `PO #${pId}`,
      supplier_name: formatSupplierName(poInfo?.supplier_name, poSupplierMap) || undefined,
      distance: Number(po.distance || 0),
      status: po.status || "Not Fulfilled",
    };
  });

  const manualStops: UnifiedRouteStop[] = rawOthers.map((oth, idx) => ({
    id: `manual-${oth.id}`,
    type: "MANUAL",
    sequence: Number(oth.sequence ?? deliveryStops.length + poStops.length + idx + 1),
    remarks: oth.remarks || "Manual Stop",
    distance: Number(oth.distance || 0),
    status: oth.status || "Not Fulfilled",
  }));

  const stops = [...deliveryStops, ...poStops, ...manualStops]
    .sort((a, b) => a.sequence - b.sequence)
    .map((s, idx) => ({ ...s, sequence: idx + 1 }));

  return {
    ...base,
    vehicle_id: row.vehicle_id ? Number(row.vehicle_id) : null,
    stop_count: stops.length,
    invoice_count: totalInvoiceCount,
    rejection_reason: base.rejection_reason ?? null,
    approved_by: base.approved_by ?? null,
    approved_by_name: base.approved_by_name ?? null,
    approved_at: base.approved_at ?? null,
    rejected_by: base.rejected_by ?? null,
    rejected_by_name: base.rejected_by_name ?? null,
    rejected_at: base.rejected_at ?? null,
    sales_orders: salesOrders,
    budget_rows: budgetRows,
    stops,
    products: productsSummary,
  };
}

export function toUtcSqlTimestamp(val: string): string {
  const parsed = parseUtc(val);
  if (!parsed) return "";
  return nowUtcSql(parsed);
}

export interface StopInput {
  type?: "DELIVERY" | "MANUAL" | "PO";
  sequence?: number;
  sales_order_id?: number;
  po_id?: number;
  remarks?: string;
  distance?: number;
}

/**
 * Builds sequenced `post_dispatch_invoices`, `post_dispatch_purchases`, and
 * `post_dispatch_plan_others` payloads from `stops` and `salesOrderIds`.
 * Enforces that every selected Sales Order has at least one valid `sales_invoice`.
 */
export async function buildAndValidateStopPayloads(params: {
  planId: number;
  salesOrderIds: number[];
  stops?: StopInput[];
  excludePlanId?: number;
}): Promise<
  | {
      ok: true;
      invoicePayloads: Array<{
        post_dispatch_plan_id: number;
        invoice_id: number;
        sequence: number;
        status: string;
        isCleared: number;
      }>;
      purchasePayloads: Array<{
        post_dispatch_plan_id: number;
        po_id: number;
        distance: number;
        sequence: number;
        status: string;
      }>;
      otherPayloads: Array<{
        post_dispatch_plan_id: number;
        remarks: string;
        distance: number;
        sequence: number;
        status: string;
      }>;
    }
  | { ok: false; status: number; message: string }
> {
  const { planId, salesOrderIds, stops, excludePlanId } = params;

  const orders =
    salesOrderIds.length > 0
      ? await directusGet<RawSalesOrderRow>(
          `/items/sales_order?filter[order_id][_in]=${salesOrderIds.join(
            ","
          )}&limit=-1&fields=order_id,order_no,order_status`
        )
      : [];

  if (orders.length !== salesOrderIds.length) {
    return {
      ok: false,
      status: 400,
      message: "One or more selected Sales Orders could not be found.",
    };
  }

  const { invoiceMap, rawInvoices } = await fetchInvoicesForOrders(orders);

  const missingInvoiceOrders = orders.filter(
    (o) => getInvoicesForOrder(invoiceMap, Number(o.order_id), o.order_no).length === 0
  );
  if (missingInvoiceOrders.length > 0) {
    return {
      ok: false,
      status: 400,
      message: `Every Sales Order must have a Sales Invoice before dispatch planning. Missing invoice for: ${missingInvoiceOrders
        .map((o) => o.order_no)
        .join(", ")}`,
    };
  }

  // Check for conflicts on post_dispatch_invoices
  const allInvIds = Array.from(
    new Set(rawInvoices.map((inv) => Number(inv.invoice_id)).filter(Boolean))
  );
  if (allInvIds.length > 0) {
    const existingLinks = await directusGet<RawPostDispatchInvoiceRow>(
      `/items/post_dispatch_invoices?filter[invoice_id][_in]=${allInvIds.join(
        ","
      )}&limit=-1&fields=id,post_dispatch_plan_id,invoice_id`
    );
    const otherPlanIds = Array.from(
      new Set(
        existingLinks
          .map((l) => toId(l.post_dispatch_plan_id))
          .filter((id) => id > 0 && id !== excludePlanId)
      )
    );
    if (otherPlanIds.length > 0) {
      const linkedPlans = await directusGet<RawPostDispatchPlanRow>(
        `/items/post_dispatch_plan?filter[id][_in]=${otherPlanIds.join(
          ","
        )}&limit=-1&fields=id,doc_no,status`
      );
      const activeConflicts = linkedPlans.filter((p) => p.status !== "Reject");
      if (activeConflicts.length > 0) {
        return {
          ok: false,
          status: 409,
          message: `One or more selected invoices are already assigned to active Dispatch Plan(s): ${activeConflicts
            .map((p) => p.doc_no || `DP-${p.id}`)
            .join(", ")}`,
        };
      }
    }
  }

  const orderById = new Map(orders.map((o) => [Number(o.order_id), o]));
  const invoicePayloads: Array<{
    post_dispatch_plan_id: number;
    invoice_id: number;
    sequence: number;
    status: string;
    isCleared: number;
  }> = [];
  const purchasePayloads: Array<{
    post_dispatch_plan_id: number;
    po_id: number;
    distance: number;
    sequence: number;
    status: string;
  }> = [];
  const otherPayloads: Array<{
    post_dispatch_plan_id: number;
    remarks: string;
    distance: number;
    sequence: number;
    status: string;
  }> = [];

  const seenInvoiceIds = new Set<number>();
  const orderedStops = Array.isArray(stops) && stops.length > 0 ? stops : [];

  let seq = 1;
  for (const stop of orderedStops) {
    if (stop.type === "DELIVERY" && stop.sales_order_id) {
      const so = orderById.get(Number(stop.sales_order_id));
      if (!so) continue;
      const invs = getInvoicesForOrder(invoiceMap, Number(so.order_id), so.order_no);
      for (const inv of invs) {
        if (seenInvoiceIds.has(inv.invoice_id)) continue;
        seenInvoiceIds.add(inv.invoice_id);
        invoicePayloads.push({
          post_dispatch_plan_id: planId,
          invoice_id: inv.invoice_id,
          sequence: seq++,
          status: "Not Fulfilled",
          isCleared: 0,
        });
      }
    } else if (stop.type === "PO" && stop.po_id) {
      purchasePayloads.push({
        post_dispatch_plan_id: planId,
        po_id: Number(stop.po_id),
        distance: Number(stop.distance || 0),
        sequence: seq++,
        status: "Not Fulfilled",
      });
    } else if (stop.type === "MANUAL") {
      otherPayloads.push({
        post_dispatch_plan_id: planId,
        remarks: (stop.remarks || "Manual Stop").trim(),
        distance: Number(stop.distance || 0),
        sequence: seq++,
        status: "Not Fulfilled",
      });
    }
  }

  // Ensure any salesOrderIds omitted from stops still get linked into post_dispatch_invoices
  for (const soId of salesOrderIds) {
    const so = orderById.get(soId);
    if (!so) continue;
    const invs = getInvoicesForOrder(invoiceMap, Number(so.order_id), so.order_no);
    for (const inv of invs) {
      if (seenInvoiceIds.has(inv.invoice_id)) continue;
      seenInvoiceIds.add(inv.invoice_id);
      invoicePayloads.push({
        post_dispatch_plan_id: planId,
        invoice_id: inv.invoice_id,
        sequence: seq++,
        status: "Not Fulfilled",
        isCleared: 0,
      });
    }
  }

  return {
    ok: true,
    invoicePayloads,
    purchasePayloads,
    otherPayloads,
  };
}

/**
 * Replaces `post_dispatch_plan_staff` rows for a plan with the current Driver and Helper.
 */
export async function syncPostDispatchStaff(
  planId: number,
  driverId: number | null,
  helperId: number | null
): Promise<void> {
  const existingStaff = await directusGet<RawPostDispatchStaffRow>(
    `/items/post_dispatch_plan_staff?filter[post_dispatch_plan_id][_eq]=${planId}&limit=-1&fields=id`
  ).catch(() => [] as RawPostDispatchStaffRow[]);

  if (existingStaff.length > 0) {
    await fetch(`${DIRECTUS_URL}/items/post_dispatch_plan_staff`, {
      method: "DELETE",
      headers: directusHeaders,
      body: JSON.stringify(existingStaff.map((s) => s.id)),
    });
  }

  const staffPayloads: Array<{
    post_dispatch_plan_id: number;
    user_id: number;
    role: "Driver" | "Helper";
    is_present: number;
  }> = [];

  if (driverId && driverId > 0) {
    staffPayloads.push({
      post_dispatch_plan_id: planId,
      user_id: driverId,
      role: "Driver",
      is_present: 0,
    });
  }
  if (helperId && helperId > 0) {
    staffPayloads.push({
      post_dispatch_plan_id: planId,
      user_id: helperId,
      role: "Helper",
      is_present: 0,
    });
  }

  if (staffPayloads.length > 0) {
    const res = await fetch(`${DIRECTUS_URL}/items/post_dispatch_plan_staff`, {
      method: "POST",
      headers: directusHeaders,
      body: JSON.stringify(staffPayloads),
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => "");
      throw new Error(`Failed to save crew assignments: ${sanitizeDirectusError(errTxt, res.status)}`);
    }
  }
}

/**
 * Shared paginated list query over `post_dispatch_plan` for both Creation and Approval views.
 */
export async function queryPostDispatchPlanList(params: {
  search: string;
  branchId: number | null;
  status: string;
  page: number;
  pageSize: number;
}) {
  const { search, branchId, status, page, pageSize } = params;

  const qs = new URLSearchParams({
    limit: "-1",
    sort: "-date_encoded,-id",
    fields: "*",
    "filter[status][_in]": "For Approval,For Dispatch,For Inbound,For Clearance,Posted,Reject",
  });
  if (branchId && !Number.isNaN(branchId)) {
    qs.set("filter[starting_point][_eq]", String(branchId));
  }

  const activeRows = await directusGet<RawPostDispatchPlanRow>(
    `/items/post_dispatch_plan?${qs.toString()}`
  );

  const isForApproval = (s: string) => s === "For Approval";
  const isApprovedOrActive = (s: string) =>
    s === "For Clearance" || s === "Posted" || s === "For Dispatch" || s === "For Inbound";
  const isRejected = (s: string) => s === "Reject";

  const counts = {
    all: activeRows.length,
    Pending: activeRows.filter((r) => isForApproval(r.status)).length,
    Approved: activeRows.filter((r) => isApprovedOrActive(r.status)).length,
    Rejected: activeRows.filter((r) => isRejected(r.status)).length,
  };

  let candidates =
    status && status !== "All"
      ? activeRows.filter((r) => {
          if (status === "Pending" || status === "For Approval") return isForApproval(r.status);
          if (status === "Approved") return isApprovedOrActive(r.status);
          if (status === "Rejected" || status === "Reject") return isRejected(r.status);
          return r.status === status;
        })
      : activeRows;

  if (search && candidates.length > 0) {
    const planIds = candidates.map((r) => Number(r.id)).filter(Boolean);
    const branchIds = Array.from(
      new Set(candidates.map((r) => Number(r.starting_point)).filter((n) => !Number.isNaN(n) && n > 0))
    );
    const staffRows =
      planIds.length > 0
        ? await directusGet<RawPostDispatchStaffRow>(
            `/items/post_dispatch_plan_staff?filter[post_dispatch_plan_id][_in]=${planIds.join(
              ","
            )}&limit=-1&fields=post_dispatch_plan_id,user_id,role`
          ).catch(() => [] as RawPostDispatchStaffRow[])
        : [];

    const staffByPlan = new Map<number, number[]>();
    for (const st of staffRows) {
      const pId = toId(st.post_dispatch_plan_id);
      const uId = toId(st.user_id);
      if (!pId || !uId) continue;
      const list = staffByPlan.get(pId) || [];
      list.push(uId);
      staffByPlan.set(pId, list);
    }

    const userIds = Array.from(
      new Set(
        [
          ...candidates.map((r) => Number(r.driver_id)),
          ...staffRows.map((s) => toId(s.user_id)),
        ].filter((n) => !Number.isNaN(n) && n > 0)
      )
    );

    const [branches, users] = await Promise.all([
      branchIds.length > 0
        ? directusGet<{ id: number; branch_name: string }>(
            `/items/branches?filter[id][_in]=${branchIds.join(",")}&limit=-1&fields=id,branch_name`
          )
        : Promise.resolve([]),
      userIds.length > 0
        ? directusGet<{ user_id: number; user_fname?: string | null; user_lname?: string | null }>(
            `/items/user?filter[user_id][_in]=${userIds.join(",")}&limit=-1&fields=user_id,user_fname,user_lname`
          )
        : Promise.resolve([]),
    ]);

    const branchMap = new Map(branches.map((b) => [Number(b.id), (b.branch_name || "").toLowerCase()]));
    const userMap = new Map(
      users.map((u) => [
        Number(u.user_id),
        [u.user_fname, u.user_lname].filter(Boolean).join(" ").toLowerCase(),
      ])
    );

    candidates = candidates.filter((r) => {
      const bName = r.starting_point ? branchMap.get(Number(r.starting_point)) || "" : "";
      const dName = r.driver_id ? userMap.get(Number(r.driver_id)) || "" : "";
      const staffNames = (staffByPlan.get(Number(r.id)) || []).map((uid) => userMap.get(uid) || "");
      return (
        (r.doc_no || "").toLowerCase().includes(search) ||
        (r.remarks || "").toLowerCase().includes(search) ||
        bName.includes(search) ||
        dName.includes(search) ||
        staffNames.some((n) => n.includes(search))
      );
    });
  }

  const total = candidates.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const startIdx = (page - 1) * pageSize;
  const pageRows = candidates.slice(startIdx, startIdx + pageSize);
  const paginated = await enrichDispatchPlanList(pageRows);

  return {
    data: paginated,
    total,
    page,
    pageSize,
    totalPages,
    counts,
  };
}
