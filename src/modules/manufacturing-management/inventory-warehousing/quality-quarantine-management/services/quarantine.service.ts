import { quarantineRepo } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.repo";
import {
  APPROVED_STATUSES,
  OPEN_QUARANTINE_STATUSES,
  computeAgingDays,
  computeExposureValue,
  computeNetQualityCost,
  computeOverdueDays,
  formatCaseNo,
  getAgingBucket,
  isCaseOverdue,
  mapDispositionToApprovedStatus,
  nowInTimeZoneSql,
  reconcileDispositionQuantities,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.helpers";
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
  DispositionType,
  QuarantineCaseDetail,
  QuarantineCaseRow,
  QuarantineKpis,
  QuarantineRegisterFilters,
  QuarantineRegisterItem,
  QuarantineReportSummary,
  QuarantineStatus,
  QuarantineStockItemRow,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

function buildLookupMaps(lookups: Awaited<ReturnType<typeof quarantineRepo.fetchLookups>>) {
  return {
    branchMap: new Map(lookups.branches.map((b) => [b.id, b.name])),
    userMap: new Map(lookups.users.map((u) => [u.id, u.name])),
    deptMap: new Map(lookups.departments.map((d) => [d.id, d.name])),
    supplierMap: new Map(lookups.suppliers.map((s) => [s.id, s.name])),
    productMap: new Map(lookups.products.map((p) => [p.product_id, p])),
  };
}

function hydrateRegisterItem(
  c: QuarantineCaseRow,
  stockItems: QuarantineStockItemRow[],
  maps: ReturnType<typeof buildLookupMaps>
): QuarantineRegisterItem {
  const primary = stockItems[0];
  const primaryProduct = primary ? maps.productMap.get(primary.product_id) : undefined;
  const totalAffected = stockItems.reduce((s, i) => s + Number(i.qty_affected || 0), 0);
  const totalRemaining = stockItems.reduce((s, i) => s + Number(i.qty_remaining_hold || 0), 0);
  const totalExposure = stockItems.reduce((s, i) => s + Number(i.exposure_value || 0), 0);
  const agingDays = computeAgingDays(c.detected_at, c.closed_at);

  return {
    ...c,
    branch_name: maps.branchMap.get(c.branch_id) ?? `Branch #${c.branch_id}`,
    owner_name: maps.userMap.get(c.owner_id) ?? `User #${c.owner_id}`,
    detected_by_name: maps.userMap.get(c.detected_by) ?? `User #${c.detected_by}`,
    supplier_name: c.supplier_id ? (maps.supplierMap.get(c.supplier_id) ?? null) : null,
    primary_product_code: primaryProduct?.product_code ?? null,
    primary_product_name: primaryProduct?.product_name ?? null,
    primary_lot_no: primary?.lot_no ?? primary?.batch_no ?? primary?.serial_no ?? null,
    total_affected_qty: Math.round(totalAffected * 10000) / 10000,
    total_remaining_hold_qty: Math.round(totalRemaining * 10000) / 10000,
    total_exposure_value: Math.round(totalExposure * 10000) / 10000,
    aging_days: agingDays,
    is_overdue: isCaseOverdue(c.target_decision_date, c.status),
    stock_items_count: stockItems.length,
  };
}

export const quarantineService = {
  async listRegister(filters: QuarantineRegisterFilters): Promise<{
    items: QuarantineRegisterItem[];
    total: number;
    kpis: QuarantineKpis;
  }> {
    const [cases, allStockItems, lookups] = await Promise.all([
      quarantineRepo.listCases(500),
      quarantineRepo.listAllStockItems(),
      quarantineRepo.fetchLookups(),
    ]);

    const maps = buildLookupMaps(lookups);
    const stockByCase = new Map<number, QuarantineStockItemRow[]>();
    for (const item of allStockItems) {
      const list = stockByCase.get(item.case_id) ?? [];
      list.push(item);
      stockByCase.set(item.case_id, list);
    }

    const hydrated = cases.map((c) => hydrateRegisterItem(c, stockByCase.get(c.id) ?? [], maps));

    // Compute KPIs across all cases
    const openCases = hydrated.filter((c) => OPEN_QUARANTINE_STATUSES.has(c.status));
    const kpis: QuarantineKpis = {
      open_cases: openCases.length,
      quarantined_qty: openCases.reduce((s, c) => s + c.total_remaining_hold_qty, 0),
      total_exposure_value: openCases.reduce((s, c) => s + c.total_exposure_value, 0),
      overdue_cases: openCases.filter((c) => c.is_overdue).length,
      critical_open_cases: openCases.filter((c) => c.severity === "CRITICAL").length,
      pending_approval_cases: openCases.filter((c) => c.status === "FOR_DISPOSITION_APPROVAL").length,
    };

    // Apply filters
    let filtered = hydrated;
    if (filters.source_type && filters.source_type !== "ALL") {
      filtered = filtered.filter((c) => c.source_type === filters.source_type);
    }
    if (filters.item_type && filters.item_type !== "ALL") {
      filtered = filtered.filter((c) => c.item_type === filters.item_type);
    }
    if (filters.severity && filters.severity !== "ALL") {
      filtered = filtered.filter((c) => c.severity === filters.severity);
    }
    if (filters.status && filters.status !== "ALL") {
      if (filters.status === "OPEN") {
        filtered = filtered.filter((c) => OPEN_QUARANTINE_STATUSES.has(c.status));
      } else {
        filtered = filtered.filter((c) => c.status === filters.status);
      }
    }
    if (filters.branch_id && filters.branch_id !== "ALL") {
      const bId = Number(filters.branch_id);
      if (bId > 0) filtered = filtered.filter((c) => c.branch_id === bId);
    }
    if (filters.aging_bucket && filters.aging_bucket !== "ALL") {
      if (filters.aging_bucket === "OVERDUE") {
        filtered = filtered.filter((c) => c.is_overdue);
      } else {
        filtered = filtered.filter((c) => getAgingBucket(c.aging_days) === filters.aging_bucket);
      }
    }
    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      filtered = filtered.filter((c) => c.case_no.toLowerCase().includes(q));
    }

    const total = filtered.length;
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.max(1, Math.min(100, filters.limit ?? 20));
    const start = (page - 1) * limit;

    return {
      items: filtered.slice(start, start + limit),
      total,
      kpis,
    };
  },

  async getCaseDetail(id: number): Promise<QuarantineCaseDetail | null> {
    const baseCase = await quarantineRepo.getCaseById(id);
    if (!baseCase) return null;

    const [stockItems, inspections, dispositions, approvals, attachments, lookups] =
      await Promise.all([
        quarantineRepo.listStockItemsByCaseIds([id]),
        quarantineRepo.listInspectionsByCaseId(id),
        quarantineRepo.listDispositionsByCaseId(id),
        quarantineRepo.listApprovalsByCaseId(id),
        quarantineRepo.listAttachmentsByCaseId(id),
        quarantineRepo.fetchLookups(),
      ]);

    const maps = buildLookupMaps(lookups);
    const registerItem = hydrateRegisterItem(baseCase, stockItems, maps);

    return {
      ...registerItem,
      stock_items: stockItems.map((si) => {
        const prod = maps.productMap.get(si.product_id);
        return {
          ...si,
          product_code: prod?.product_code ?? null,
          product_name: prod?.product_name ?? `Product #${si.product_id}`,
        };
      }),
      inspections: inspections.map((ins) => ({
        ...ins,
        inspector_name: maps.userMap.get(ins.inspector_id) ?? `User #${ins.inspector_id}`,
      })),
      dispositions: dispositions.map((d) => ({
        ...d,
        department_name: d.responsible_department_id
          ? (maps.deptMap.get(d.responsible_department_id) ?? null)
          : null,
        witness_name: d.witness_id ? (maps.userMap.get(d.witness_id) ?? null) : null,
        downgrade_product_name: d.downgrade_product_id
          ? (maps.productMap.get(d.downgrade_product_id)?.product_name ?? null)
          : null,
      })),
      approvals: approvals.map((a) => ({
        ...a,
        acted_by_name: maps.userMap.get(a.acted_by) ?? `User #${a.acted_by}`,
        requested_by_name: a.requested_by ? (maps.userMap.get(a.requested_by) ?? null) : null,
      })),
      attachments: attachments.map((att) => ({
        ...att,
        uploaded_by_name: maps.userMap.get(att.uploaded_by) ?? `User #${att.uploaded_by}`,
      })),
    };
  },

  async createCase(
    input: CreateQuarantineCaseInput,
    actorUserId: number
  ): Promise<QuarantineCaseDetail> {
    // Rule: Duplicate active serial prevention
    for (const item of input.stock_items) {
      if (item.serial_no && item.serial_no.trim()) {
        const existing = await quarantineRepo.findActiveHoldBySerial(item.serial_no.trim());
        if (existing.length > 0) {
          throw new Error(
            `Serial "${item.serial_no}" is already under an active quarantine hold (Case #${existing[0].case_id}).`
          );
        }
      }
      if (item.qty_affected > item.qty_identified) {
        throw new Error("Affected quantity cannot exceed identified on-hand quantity.");
      }
    }

    if (input.post_hold_immediately && !input.quarantine_location?.trim()) {
      throw new Error("Quarantine location is required before posting a hold.");
    }

    const [existingCases, timeZone] = await Promise.all([
      quarantineRepo.listCases(500),
      quarantineRepo.getConfiguredTimeZone(),
    ]);
    const year = new Date().getFullYear();
    const caseNo = formatCaseNo(year, existingCases.length + 1);
    const nowLocal = nowInTimeZoneSql(timeZone);

    const createdCase = await quarantineRepo.createCase({
      case_no: caseNo,
      source_type: input.source_type,
      source_reference: input.source_reference ?? null,
      source_record_id: input.source_record_id ?? null,
      item_type: input.item_type,
      company_id: input.company_id ?? null,
      branch_id: input.branch_id,
      warehouse_id: input.warehouse_id ?? null,
      quarantine_location: input.quarantine_location ?? null,
      supplier_id: input.supplier_id ?? null,
      job_order_id: input.job_order_id ?? null,
      defect_reason_id: input.defect_reason_id ?? null,
      defect_code: input.defect_code,
      severity: input.severity,
      description: input.description ?? null,
      owner_id: input.owner_id,
      target_decision_date: input.target_decision_date,
      status: input.post_hold_immediately ? "QUARANTINED" : "DRAFT",
      item_type_metadata: input.item_type_metadata ?? null,
      detected_by: actorUserId,
      detected_at: nowLocal,
      hold_posted_at: input.post_hold_immediately ? nowLocal : null,
      created_by: actorUserId,
      created_at: nowLocal,
    });

    for (const item of input.stock_items) {
      const exposure = computeExposureValue(item.qty_affected, item.unit_cost);
      await quarantineRepo.createStockItem({
        case_id: createdCase.id,
        product_id: item.product_id,
        inventory_lot_id: item.inventory_lot_id ?? null,
        lot_no: item.lot_no ?? null,
        batch_no: item.batch_no ?? null,
        serial_no: item.serial_no ?? null,
        barcode: item.barcode ?? null,
        uom_id: item.uom_id ?? null,
        qty_identified: item.qty_identified,
        qty_sampled: 0,
        qty_affected: item.qty_affected,
        qty_accepted: 0,
        qty_rejected: 0,
        qty_remaining_hold: item.qty_affected,
        manufacture_date: item.manufacture_date ?? null,
        expiry_date: item.expiry_date ?? null,
        source_location: item.source_location ?? null,
        quarantine_location: item.quarantine_location ?? input.quarantine_location ?? null,
        unit_cost: item.unit_cost,
        exposure_value: exposure,
        stock_condition: item.stock_condition,
        related_lots: item.related_lots ?? null,
        is_active_hold: 1,
      });
    }

    const detail = await this.getCaseDetail(createdCase.id);
    if (!detail) throw new Error("Failed to load created quarantine case.");
    return detail;
  },

  async postHold(caseId: number, input: PostHoldInput, actorUserId: number) {
    const existing = await quarantineRepo.getCaseById(caseId);
    if (!existing) throw new Error("Quarantine case not found.");
    if (existing.status !== "DRAFT") {
      throw new Error(`Hold can only be posted from DRAFT status (current: ${existing.status}).`);
    }

    const timeZone = await quarantineRepo.getConfiguredTimeZone();
    const nowLocal = nowInTimeZoneSql(timeZone);
    await quarantineRepo.updateCase(caseId, {
      status: "QUARANTINED",
      quarantine_location: input.quarantine_location,
      hold_posted_at: nowLocal,
      updated_by: actorUserId,
    });

    const stockItems = await quarantineRepo.listStockItemsByCaseIds([caseId]);
    for (const si of stockItems) {
      await quarantineRepo.updateStockItem(si.id, {
        quarantine_location: si.quarantine_location || input.quarantine_location,
        is_active_hold: 1,
      });
    }

    return this.getCaseDetail(caseId);
  },

  async recordInspection(caseId: number, input: RecordInspectionInput, actorUserId: number) {
    const existing = await quarantineRepo.getCaseById(caseId);
    if (!existing) throw new Error("Quarantine case not found.");
    if (existing.status === "CLOSED" || existing.status === "CANCELLED") {
      throw new Error("Closed or cancelled cases cannot be edited.");
    }
    if (existing.status === "DRAFT") {
      throw new Error("Post the quarantine hold before recording QA inspection.");
    }

    const timeZone = await quarantineRepo.getConfiguredTimeZone();
    const nowLocal = nowInTimeZoneSql(timeZone);
    await quarantineRepo.createInspection({
      case_id: caseId,
      sampling_method: input.sampling_method ?? null,
      sample_size: input.sample_size ?? null,
      test_method: input.test_method ?? null,
      specification: input.specification ?? null,
      tolerance: input.tolerance ?? null,
      inspector_id: input.inspector_id,
      test_date: input.test_date || nowLocal,
      measured_value: input.measured_value ?? null,
      pass_fail: input.pass_fail,
      observation: input.observation ?? null,
      lab_reference: input.lab_reference ?? null,
      conclusion: input.conclusion ?? null,
      cause_category: input.cause_category ?? null,
      detailed_root_cause: input.detailed_root_cause ?? null,
      responsible_source: input.responsible_source ?? null,
      capa_reference: input.capa_reference ?? null,
    });

    const nextStatus: QuarantineStatus = input.awaiting_external_results
      ? "AWAITING_RESULTS"
      : "UNDER_INSPECTION";

    await quarantineRepo.updateCase(caseId, {
      status: nextStatus,
      updated_by: actorUserId,
    });

    return this.getCaseDetail(caseId);
  },

  async submitDisposition(caseId: number, input: SubmitDispositionInput, actorUserId: number) {
    const existing = await quarantineRepo.getCaseById(caseId);
    if (!existing) throw new Error("Quarantine case not found.");
    if (existing.status === "CLOSED" || existing.status === "CANCELLED") {
      throw new Error("Closed or cancelled cases cannot be modified.");
    }

    const stockItems = await quarantineRepo.listStockItemsByCaseIds([caseId]);
    const check = reconcileDispositionQuantities(stockItems, input.dispositions);
    if (!check.isBalanced) {
      throw new Error(
        `Disposition quantities (${check.totalAssigned}) must equal total affected quantity (${check.totalAffected}).`
      );
    }

    // Replace any unexecuted pending dispositions
    const existingDisps = await quarantineRepo.listDispositionsByCaseId(caseId);
    for (const d of existingDisps) {
      if (d.execution_status === "PENDING_APPROVAL" || d.execution_status === "REJECTED") {
        await quarantineRepo.deleteDisposition(d.id);
      }
    }

    for (const line of input.dispositions) {
      await quarantineRepo.createDisposition({
        case_id: caseId,
        stock_item_id: line.stock_item_id ?? stockItems[0]?.id ?? null,
        disposition_type: line.disposition_type,
        quantity: line.quantity,
        executed_quantity: 0,
        responsible_department_id: line.responsible_department_id ?? null,
        destination_location: line.destination_location ?? null,
        rework_job_order_ref: line.rework_job_order_ref ?? null,
        rtv_reference: line.rtv_reference ?? null,
        downgrade_product_id: line.downgrade_product_id ?? null,
        disposal_method: line.disposal_method ?? null,
        witness_id: line.witness_id ?? null,
        disposal_certificate_ref: line.disposal_certificate_ref ?? null,
        new_lot_no: line.new_lot_no ?? null,
        review_date: line.review_date ?? null,
        execution_status: "PENDING_APPROVAL",
        rework_cost: line.rework_cost,
        write_off_value: line.write_off_value,
        supplier_recovery: line.supplier_recovery,
        debit_note_ref: line.debit_note_ref ?? null,
        replacement_ref: line.replacement_ref ?? null,
        insurance_ref: line.insurance_ref ?? null,
        remarks: line.remarks ?? null,
        created_by: actorUserId,
      });
    }

    const timeZone = await quarantineRepo.getConfiguredTimeZone();
    await quarantineRepo.createApproval({
      case_id: caseId,
      action_type: "SUBMIT",
      authority_level: "QA_INSPECTOR",
      requested_by: actorUserId,
      acted_by: actorUserId,
      comments: input.comments ?? "Submitted disposition recommendation for approval.",
      created_at: nowInTimeZoneSql(timeZone),
    });

    await quarantineRepo.updateCase(caseId, {
      status: "FOR_DISPOSITION_APPROVAL",
      updated_by: actorUserId,
    });

    return this.getCaseDetail(caseId);
  },

  async decideApproval(caseId: number, input: ApprovalDecisionInput, actorUserId: number) {
    const existing = await quarantineRepo.getCaseById(caseId);
    if (!existing) throw new Error("Quarantine case not found.");
    if (existing.status !== "FOR_DISPOSITION_APPROVAL") {
      throw new Error("Case must be in FOR_DISPOSITION_APPROVAL status.");
    }

    const dispositions = await quarantineRepo.listDispositionsByCaseId(caseId);
    if (dispositions.length === 0) {
      throw new Error("No disposition lines found to approve.");
    }

    let nextStatus: QuarantineStatus = "UNDER_INSPECTION";

    if (input.decision === "APPROVE") {
      for (const d of dispositions) {
        if (d.execution_status === "PENDING_APPROVAL") {
          await quarantineRepo.updateDisposition(d.id, { execution_status: "APPROVED" });
        }
      }
      nextStatus = mapDispositionToApprovedStatus(dispositions);
    } else if (input.decision === "REJECT") {
      for (const d of dispositions) {
        if (d.execution_status === "PENDING_APPROVAL") {
          await quarantineRepo.updateDisposition(d.id, { execution_status: "REJECTED" });
        }
      }
      nextStatus = "UNDER_INSPECTION";
    } else {
      nextStatus = "AWAITING_RESULTS";
    }

    const timeZone = await quarantineRepo.getConfiguredTimeZone();
    await quarantineRepo.createApproval({
      case_id: caseId,
      action_type: input.decision,
      authority_level: input.authority_level,
      acted_by: actorUserId,
      comments: input.comments ?? null,
      created_at: nowInTimeZoneSql(timeZone),
    });

    await quarantineRepo.updateCase(caseId, {
      status: nextStatus,
      updated_by: actorUserId,
    });

    return this.getCaseDetail(caseId);
  },

  async executePosting(caseId: number, input: ExecutePostingInput, actorUserId: number) {
    const existing = await quarantineRepo.getCaseById(caseId);
    if (!existing) throw new Error("Quarantine case not found.");
    if (!APPROVED_STATUSES.has(existing.status)) {
      throw new Error("Disposition must be approved before execution posting.");
    }

    // Idempotency check
    const alreadyPosted = await quarantineRepo.findDispositionByIdempotencyKey(input.idempotency_key);
    if (alreadyPosted) {
      return this.getCaseDetail(caseId);
    }

    const dispositions = await quarantineRepo.listDispositionsByCaseId(caseId);
    const target = dispositions.find((d) => d.id === input.disposition_id);
    if (!target) throw new Error("Disposition line not found.");
    if (target.execution_status !== "APPROVED" && target.execution_status !== "PARTIALLY_EXECUTED") {
      throw new Error(`Disposition line is not ready for execution (${target.execution_status}).`);
    }

    const remainingForLine = Number(target.quantity) - Number(target.executed_quantity);
    if (input.execute_quantity > remainingForLine + 0.0001) {
      throw new Error(
        `Executed quantity (${input.execute_quantity}) exceeds remaining approved quantity (${remainingForLine}).`
      );
    }

    // Disposal controls validation
    if (target.disposition_type === "SCRAP_DISPOSE") {
      const method = input.disposal_method || target.disposal_method;
      const cert = input.disposal_certificate_ref || target.disposal_certificate_ref;
      if (!method || !cert) {
        throw new Error(
          "Scrap/Disposal execution requires both a disposal method and certificate/evidence reference."
        );
      }
    }

    const timeZone = await quarantineRepo.getConfiguredTimeZone();
    const nowLocal = nowInTimeZoneSql(timeZone);
    const newExecuted = Math.round((Number(target.executed_quantity) + input.execute_quantity) * 10000) / 10000;
    const isLineDone = Math.abs(newExecuted - Number(target.quantity)) < 0.0001;

    await quarantineRepo.updateDisposition(target.id, {
      executed_quantity: newExecuted,
      execution_status: isLineDone ? "EXECUTED" : "PARTIALLY_EXECUTED",
      destination_location: input.destination_location ?? target.destination_location,
      rework_job_order_ref: input.rework_job_order_ref ?? target.rework_job_order_ref,
      rtv_reference: input.rtv_reference ?? target.rtv_reference,
      disposal_method: input.disposal_method ?? target.disposal_method,
      witness_id: input.witness_id ?? target.witness_id,
      disposal_certificate_ref: input.disposal_certificate_ref ?? target.disposal_certificate_ref,
      new_lot_no: input.new_lot_no ?? target.new_lot_no,
      posting_date: nowLocal,
      posting_reference: input.posting_reference ?? `${existing.case_no}-POST-${target.id}`,
      idempotency_key: input.idempotency_key,
      remarks: input.remarks ?? target.remarks,
    });

    // Reduce remaining hold on stock item
    const stockItems = await quarantineRepo.listStockItemsByCaseIds([caseId]);
    const stockItem =
      stockItems.find((si) => si.id === target.stock_item_id) ?? stockItems[0];
    if (stockItem) {
      const nextRemaining = Math.max(
        0,
        Math.round((Number(stockItem.qty_remaining_hold) - input.execute_quantity) * 10000) / 10000
      );
      await quarantineRepo.updateStockItem(stockItem.id, {
        qty_remaining_hold: nextRemaining,
        is_active_hold: nextRemaining <= 0.0001 ? 0 : 1,
      });
    }

    // Check if all dispositions are fully executed
    const updatedDisps = await quarantineRepo.listDispositionsByCaseId(caseId);
    const allExecuted = updatedDisps.every((d) => d.execution_status === "EXECUTED");

    await quarantineRepo.updateCase(caseId, {
      status: allExecuted ? "CLOSED" : "PARTIALLY_DISPOSED",
      closed_at: allExecuted ? nowLocal : null,
      updated_by: actorUserId,
    });

    return this.getCaseDetail(caseId);
  },

  async reopenCase(caseId: number, input: ReopenCaseInput, actorUserId: number) {
    const existing = await quarantineRepo.getCaseById(caseId);
    if (!existing) throw new Error("Quarantine case not found.");
    if (existing.status !== "CLOSED") {
      throw new Error("Only CLOSED cases can be reopened.");
    }

    const timeZone = await quarantineRepo.getConfiguredTimeZone();
    await quarantineRepo.createApproval({
      case_id: caseId,
      action_type: "REOPEN",
      authority_level: input.authority_level,
      acted_by: actorUserId,
      comments: input.reason,
      created_at: nowInTimeZoneSql(timeZone),
    });

    await quarantineRepo.updateCase(caseId, {
      status: "UNDER_INSPECTION",
      closed_at: null,
      updated_by: actorUserId,
    });

    return this.getCaseDetail(caseId);
  },

  async cancelDraft(caseId: number, actorUserId: number) {
    const existing = await quarantineRepo.getCaseById(caseId);
    if (!existing) throw new Error("Quarantine case not found.");
    if (existing.status !== "DRAFT") {
      throw new Error("Only DRAFT cases can be cancelled before hold posting.");
    }

    await quarantineRepo.updateCase(caseId, {
      status: "CANCELLED",
      updated_by: actorUserId,
    });

    const stockItems = await quarantineRepo.listStockItemsByCaseIds([caseId]);
    for (const si of stockItems) {
      await quarantineRepo.updateStockItem(si.id, { is_active_hold: 0 });
    }

    return this.getCaseDetail(caseId);
  },

  async expandRelatedLots(caseId: number, input: ExpandRelatedLotsInput) {
    const existing = await quarantineRepo.getCaseById(caseId);
    if (!existing) throw new Error("Quarantine case not found.");
    if (existing.status === "CLOSED" || existing.status === "CANCELLED") {
      throw new Error("Cannot expand lots on a closed or cancelled case.");
    }

    for (const item of input.stock_items) {
      if (item.serial_no && item.serial_no.trim()) {
        const dup = await quarantineRepo.findActiveHoldBySerial(item.serial_no.trim());
        if (dup.length > 0) {
          throw new Error(`Serial "${item.serial_no}" is already active in another quarantine case.`);
        }
      }
      await quarantineRepo.createStockItem({
        case_id: caseId,
        product_id: item.product_id,
        inventory_lot_id: item.inventory_lot_id ?? null,
        lot_no: item.lot_no ?? null,
        batch_no: item.batch_no ?? null,
        serial_no: item.serial_no ?? null,
        barcode: item.barcode ?? null,
        uom_id: item.uom_id ?? null,
        qty_identified: item.qty_identified,
        qty_sampled: 0,
        qty_affected: item.qty_affected,
        qty_accepted: 0,
        qty_rejected: 0,
        qty_remaining_hold: item.qty_affected,
        manufacture_date: item.manufacture_date ?? null,
        expiry_date: item.expiry_date ?? null,
        source_location: item.source_location ?? null,
        quarantine_location: item.quarantine_location ?? existing.quarantine_location ?? null,
        unit_cost: item.unit_cost,
        exposure_value: computeExposureValue(item.qty_affected, item.unit_cost),
        stock_condition: item.stock_condition,
        related_lots: item.related_lots ?? null,
        is_active_hold: 1,
      });
    }

    return this.getCaseDetail(caseId);
  },

  async addAttachment(caseId: number, input: AddAttachmentInput, actorUserId: number) {
    const existing = await quarantineRepo.getCaseById(caseId);
    if (!existing) throw new Error("Quarantine case not found.");

    await quarantineRepo.createAttachment({
      case_id: caseId,
      inspection_id: input.inspection_id ?? null,
      disposition_id: input.disposition_id ?? null,
      file_id: input.file_id,
      file_name: input.file_name ?? null,
      attachment_type: input.attachment_type,
      uploaded_by: actorUserId,
    });

    return this.getCaseDetail(caseId);
  },

  async getReports(): Promise<QuarantineReportSummary> {
    const [cases, stockItems, dispositions, inspections, lookups] = await Promise.all([
      quarantineRepo.listCases(500),
      quarantineRepo.listAllStockItems(),
      quarantineRepo.listAllDispositions(),
      quarantineRepo.listAllInspections(),
      quarantineRepo.fetchLookups(),
    ]);

    const maps = buildLookupMaps(lookups);
    const stockByCase = new Map<number, QuarantineStockItemRow[]>();
    for (const si of stockItems) {
      const list = stockByCase.get(si.case_id) ?? [];
      list.push(si);
      stockByCase.set(si.case_id, list);
    }

    const hydrated = cases.map((c) => hydrateRegisterItem(c, stockByCase.get(c.id) ?? [], maps));

    // 1. Aging buckets (open cases)
    const bucketAcc = new Map<string, { case_count: number; qty: number; exposure_value: number }>([
      ["0-7 Days", { case_count: 0, qty: 0, exposure_value: 0 }],
      ["8-15 Days", { case_count: 0, qty: 0, exposure_value: 0 }],
      ["16-30 Days", { case_count: 0, qty: 0, exposure_value: 0 }],
      ["Over 30 Days", { case_count: 0, qty: 0, exposure_value: 0 }],
    ]);
    for (const c of hydrated.filter((x) => OPEN_QUARANTINE_STATUSES.has(x.status))) {
      const b = getAgingBucket(c.aging_days);
      const label =
        b === "0_7"
          ? "0-7 Days"
          : b === "8_15"
            ? "8-15 Days"
            : b === "16_30"
              ? "16-30 Days"
              : "Over 30 Days";
      const cur = bucketAcc.get(label)!;
      cur.case_count += 1;
      cur.qty += c.total_remaining_hold_qty;
      cur.exposure_value += c.total_exposure_value;
    }

    // 2. Defect Pareto
    const defectAcc = new Map<string, { case_count: number; qty: number; exposure_value: number }>();
    for (const c of hydrated) {
      const key = c.defect_code || "UNSPECIFIED";
      const cur = defectAcc.get(key) ?? { case_count: 0, qty: 0, exposure_value: 0 };
      cur.case_count += 1;
      cur.qty += c.total_affected_qty;
      cur.exposure_value += c.total_exposure_value;
      defectAcc.set(key, cur);
    }

    // 3. Disposition summary
    const dispAcc = new Map<
      DispositionType,
      { line_count: number; planned_qty: number; executed_qty: number }
    >();
    let totalRework = 0;
    let totalWriteOff = 0;
    let totalRecovery = 0;
    for (const d of dispositions) {
      const cur = dispAcc.get(d.disposition_type) ?? {
        line_count: 0,
        planned_qty: 0,
        executed_qty: 0,
      };
      cur.line_count += 1;
      cur.planned_qty += Number(d.quantity || 0);
      cur.executed_qty += Number(d.executed_quantity || 0);
      dispAcc.set(d.disposition_type, cur);

      totalRework += Number(d.rework_cost || 0);
      totalWriteOff += Number(d.write_off_value || 0);
      totalRecovery += Number(d.supplier_recovery || 0);
    }

    // 4. Supplier summary
    const supplierAcc = new Map<
      number,
      { supplier_name: string; case_count: number; total_qty: number; write_off_value: number; supplier_recovery: number }
    >();
    const dispByCase = new Map<number, typeof dispositions>();
    for (const d of dispositions) {
      const list = dispByCase.get(d.case_id) ?? [];
      list.push(d);
      dispByCase.set(d.case_id, list);
    }

    for (const c of hydrated) {
      if (!c.supplier_id) continue;
      const cur = supplierAcc.get(c.supplier_id) ?? {
        supplier_name: c.supplier_name ?? `Supplier #${c.supplier_id}`,
        case_count: 0,
        total_qty: 0,
        write_off_value: 0,
        supplier_recovery: 0,
      };
      cur.case_count += 1;
      cur.total_qty += c.total_affected_qty;
      const cDisps = dispByCase.get(c.id) ?? [];
      cur.write_off_value += cDisps.reduce((s, d) => s + Number(d.write_off_value || 0), 0);
      cur.supplier_recovery += cDisps.reduce((s, d) => s + Number(d.supplier_recovery || 0), 0);
      supplierAcc.set(c.supplier_id, cur);
    }

    // 5. Production & Packaging summaries
    const inspByCase = new Map<number, string>();
    for (const ins of inspections) {
      if (ins.cause_category && !inspByCase.has(ins.case_id)) {
        inspByCase.set(ins.case_id, ins.cause_category);
      }
    }

    const productionSummary = hydrated
      .filter((c) => c.item_type === "FINISHED_GOODS" || c.item_type === "SEMI_FINISHED_GOODS")
      .slice(0, 20)
      .map((c) => ({
        item_name: c.primary_product_name ?? c.case_no,
        job_order_no: c.item_type_metadata?.job_order_no ?? c.source_reference ?? "-",
        case_count: 1,
        total_qty: c.total_affected_qty,
        root_cause: inspByCase.get(c.id) ?? c.defect_code,
      }));

    const packagingSummary = hydrated
      .filter((c) => c.item_type === "PACKAGING_MATERIALS")
      .slice(0, 20)
      .map((c) => ({
        product_name: c.primary_product_name ?? c.case_no,
        artwork_version: c.item_type_metadata?.artwork_version ?? "N/A",
        case_count: 1,
        total_qty: c.total_affected_qty,
      }));

    // 6. Overdue & Recall traceability
    const overdueItems = hydrated
      .filter((c) => c.is_overdue)
      .map((c) => ({
        id: c.id,
        case_no: c.case_no,
        status: c.status,
        severity: c.severity,
        owner_name: c.owner_name ?? "-",
        target_decision_date: c.target_decision_date,
        overdue_days: computeOverdueDays(c.target_decision_date),
        exposure_value: c.total_exposure_value,
      }))
      .sort((a, b) => b.overdue_days - a.overdue_days);

    const recallTraceability = hydrated
      .filter(
        (c) =>
          c.source_type === "RECALL_QUALITY_ALERT" ||
          (stockByCase.get(c.id) ?? []).some((si) => (si.related_lots?.length ?? 0) > 0)
      )
      .map((c) => {
        const related = (stockByCase.get(c.id) ?? []).flatMap((si) => si.related_lots ?? []);
        return {
          case_no: c.case_no,
          source_type: c.source_type,
          product_name: c.primary_product_name ?? "-",
          lot_no: c.primary_lot_no ?? "-",
          related_lots: Array.from(new Set(related)),
          status: c.status,
        };
      });

    return {
      aging_buckets: Array.from(bucketAcc.entries()).map(([bucket, v]) => ({ bucket, ...v })),
      defect_pareto: Array.from(defectAcc.entries())
        .map(([defect_code, v]) => ({ defect_code, ...v }))
        .sort((a, b) => b.case_count - a.case_count),
      disposition_summary: Array.from(dispAcc.entries()).map(([disposition_type, v]) => ({
        disposition_type,
        ...v,
      })),
      financial_summary: {
        total_exposure_value: hydrated
          .filter((c) => OPEN_QUARANTINE_STATUSES.has(c.status))
          .reduce((s, c) => s + c.total_exposure_value, 0),
        total_rework_cost: totalRework,
        total_write_off_value: totalWriteOff,
        total_supplier_recovery: totalRecovery,
        net_quality_cost: computeNetQualityCost(totalRework, totalWriteOff, totalRecovery),
      },
      supplier_summary: Array.from(supplierAcc.entries()).map(([supplier_id, v]) => ({
        supplier_id,
        ...v,
      })),
      production_summary: productionSummary,
      packaging_summary: packagingSummary,
      overdue_items: overdueItems,
      recall_traceability: recallTraceability,
    };
  },
};
