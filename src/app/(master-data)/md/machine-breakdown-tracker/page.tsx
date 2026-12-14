import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { MdBackButton } from "@/app/(master-data)/md/_components/md-back-button";
import { NavUser } from "@/components/shared/app-sidebar/nav-user";
import { cookies } from "next/headers";
import { decodeJwtPayload } from "@/lib/auth-utils";
import { BreakdownTrackerProvider } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/providers/BreakdownTrackerProvider";
import { BreakdownTrackerPage } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/BreakdownTrackerPage";
import type { BreakdownViewTab } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/breakdown.types";

const VALID_TABS: ReadonlySet<string> = new Set(["floor", "report", "board", "parts", "pm", "reports"]);

function parseTabParam(raw: string | undefined): BreakdownViewTab {
    const val = String(raw || "").trim().toLowerCase();
    return VALID_TABS.has(val) ? (val as BreakdownViewTab) : "floor";
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const metadata = {
    title: "Machine Breakdown Tracker | VOS ERP",
    description: "Track machine breakdowns from report to verified repair with Shop Floor Execution sync.",
};

function pickString(obj: Record<string, unknown> | null | undefined, keys: string[]): string {
    for (const k of keys) {
        const v = obj ? obj[k] : undefined;
        if (typeof v === "string" && v.trim()) return v.trim();
    }
    return "";
}

function buildHeaderUserFromToken(token: string | null | undefined) {
    const payload = token ? (decodeJwtPayload(token) as Record<string, unknown> | null) : null;
    const first = pickString(payload, [
        "Firstname",
        "FirstName",
        "firstName",
        "firstname",
        "first_name",
    ]);
    const last = pickString(payload, [
        "LastName",
        "Lastname",
        "lastName",
        "lastname",
        "last_name",
    ]);
    const email = pickString(payload, ["email", "Email", "user_email"]) || "";
    const name = [first, last].filter(Boolean).join(" ").trim() || email || "User";
    return { name, email, avatar: "" };
}

export default async function MachineBreakdownTrackerPage({
    searchParams,
}: {
    searchParams: Promise<{ tab?: string; machineId?: string; jo?: string; step?: string }>;
}) {
    const [cookieStore, resolvedSearch] = await Promise.all([cookies(), searchParams]);
    const token = cookieStore.get("vos_mm_access_token")?.value;
    const headerUser = buildHeaderUserFromToken(token);

    const initialView = parseTabParam(resolvedSearch?.tab);
    const parsedMachineId = resolvedSearch?.machineId ? Number(resolvedSearch.machineId) : null;
    const initialMachineId =
        parsedMachineId !== null && Number.isSafeInteger(parsedMachineId) && parsedMachineId > 0
            ? parsedMachineId
            : null;
    const joLabel = String(resolvedSearch?.jo || "").trim();
    const stepLabel = String(resolvedSearch?.step || "").trim();
    const initialDescription =
        joLabel && stepLabel
            ? `Breakdown reported during ${joLabel} (${stepLabel}).`
            : joLabel
                ? `Breakdown reported during ${joLabel}.`
                : "";

    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {/* Topbar */}
            <header className="relative z-10 flex h-14 shrink-0 items-center justify-between overflow-hidden border-b bg-background shadow-sm sm:h-16">
                <div className="flex h-full min-w-0 items-center gap-2 overflow-hidden px-3 sm:px-4">
                    <MdBackButton />
                    <Separator
                        orientation="vertical"
                        className="mr-2 hidden shrink-0 data-[orientation=vertical]:h-4 sm:block"
                    />
                    <div className="min-w-0 overflow-hidden">
                        <Breadcrumb>
                            <BreadcrumbList className="min-w-0 overflow-hidden">
                                <BreadcrumbItem className="hidden shrink-0 md:block">
                                    <BreadcrumbLink href="/md">Master Data</BreadcrumbLink>
                                </BreadcrumbItem>
                                <BreadcrumbSeparator className="hidden shrink-0 md:block" />
                                <BreadcrumbItem className="min-w-0 overflow-hidden">
                                    <BreadcrumbPage className="max-w-[56vw] truncate sm:max-w-[60vw] md:max-w-none">
                                        Machine Breakdown Tracker
                                    </BreadcrumbPage>
                                </BreadcrumbItem>
                            </BreadcrumbList>
                        </Breadcrumb>
                    </div>
                </div>

                <div className="flex h-full max-w-[48vw] shrink-0 items-center overflow-hidden px-2 sm:max-w-none sm:px-4">
                    <NavUser user={headerUser} />
                </div>
            </header>

            {/* Scrollable Content wrapper */}
            <main className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto bg-background p-2 sm:p-4">
                <BreakdownTrackerProvider initialView={initialView}>
                    <BreakdownTrackerPage
                        initialMachineId={initialMachineId}
                        initialDescription={initialDescription}
                    />
                </BreakdownTrackerProvider>
            </main>
        </div>
    );
}
