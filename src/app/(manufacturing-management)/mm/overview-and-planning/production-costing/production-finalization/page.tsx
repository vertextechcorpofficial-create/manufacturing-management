import { cookies } from "next/headers";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { NavUser } from "@/components/shared/app-sidebar/nav-user";
import { loadJobCloseOutRegisterBootstrap } from "@/app/api/manufacturing/overview-and-planning/production-costing/_shared/server-helpers";
import ProductionFinalizationModule from "@/modules/manufacturing-management/overview-and-planning/production-costing/production-finalization/ProductionFinalizationModule";

export const metadata = {
    title: "Production Finalization | Production Costing | VOS ERP",
    description:
        "PAS 2 / IAS 2 job cost settlement, Finished Goods lot allocation, and Job Order close-out.",
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function buildHeaderUser(token: string | null | undefined) {
    try {
        if (!token) return { name: "User", email: "", avatar: "" };
        const parts = token.split(".");
        if (parts.length < 2) return { name: "User", email: "", avatar: "" };
        const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
        const p = JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as Record<string, unknown>;
        const first = String(p.Firstname ?? p.FirstName ?? p.firstName ?? p.first_name ?? "").trim();
        const last = String(p.LastName ?? p.Lastname ?? p.lastName ?? p.last_name ?? "").trim();
        const email = String(p.email ?? p.Email ?? "").trim();
        return { name: [first, last].filter(Boolean).join(" ") || email || "User", email, avatar: "" };
    } catch {
        return { name: "User", email: "", avatar: "" };
    }
}

export default async function JobCloseOutPage({
    searchParams,
}: {
    searchParams: Promise<{ jobOrderId?: string }>;
}) {
    const [cookieStore, resolvedSearch, bootstrap] = await Promise.all([
        cookies(),
        searchParams,
        loadJobCloseOutRegisterBootstrap(),
    ]);

    const headerUser = buildHeaderUser(cookieStore.get("vos_mm_access_token")?.value);
    const parsedId = resolvedSearch?.jobOrderId ? Number(resolvedSearch.jobOrderId) : null;
    const initialJobOrderId =
        parsedId !== null && Number.isSafeInteger(parsedId) && parsedId > 0 ? parsedId : null;

    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <header className="relative z-10 flex h-14 shrink-0 items-center justify-between border-b bg-background shadow-sm sm:h-16 overflow-hidden">
                <div className="flex h-full min-w-0 items-center gap-2 px-3 sm:px-4 overflow-hidden">
                    <SidebarTrigger className="-ml-1 shrink-0" />
                    <Separator orientation="vertical" className="hidden sm:block mr-2 data-[orientation=vertical]:h-4 shrink-0" />
                    <div className="min-w-0 overflow-hidden">
                        <Breadcrumb>
                            <BreadcrumbList className="min-w-0 overflow-hidden">
                                <BreadcrumbItem className="hidden md:block shrink-0">
                                    <BreadcrumbLink href="#">Overview &amp; Planning</BreadcrumbLink>
                                </BreadcrumbItem>
                                <BreadcrumbSeparator className="hidden md:block shrink-0" />
                                <BreadcrumbItem className="hidden md:block shrink-0">
                                    <BreadcrumbLink href="#">Production Costing</BreadcrumbLink>
                                </BreadcrumbItem>
                                <BreadcrumbSeparator className="hidden md:block shrink-0" />
                                <BreadcrumbItem className="min-w-0 overflow-hidden">
                                    <BreadcrumbPage className="truncate">Production Finalization</BreadcrumbPage>
                                </BreadcrumbItem>
                            </BreadcrumbList>
                        </Breadcrumb>
                    </div>
                </div>
                <div className="flex h-full items-center px-2 sm:px-4 shrink-0 overflow-hidden">
                    <NavUser user={headerUser} />
                </div>
            </header>

            <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 bg-background">
                <ProductionFinalizationModule
                    initialData={bootstrap.data}
                    initialError={bootstrap.error}
                    initialJobOrderId={initialJobOrderId}
                />
            </main>
        </div>
    );
}
