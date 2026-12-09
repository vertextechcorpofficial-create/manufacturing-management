import SupplierKpiModule from "@/modules/business-intelligence-and-analytics/supplier-kpi/SupplierKpiModule";
import { SupplierKpiPageShell } from "./_page-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const metadata = {
    title: "Supplier KPI Dashboard | VOS ERP",
    description: "Lead time, fulfillment, performance tendencies, and source-of-origin analytics."
};

export default function SupplierKpiPage() {
    return (
        <SupplierKpiPageShell>
            <SupplierKpiModule />
        </SupplierKpiPageShell>
    );
}
