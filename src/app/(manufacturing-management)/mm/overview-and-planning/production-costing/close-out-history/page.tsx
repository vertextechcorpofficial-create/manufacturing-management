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
import { loadCloseOutHistoryBootstrap } from "@/app/api/manufacturing/overview-and-planning/production-costing/_shared/server-helpers";
import CloseOutHistoryModule from "@/modules/manufacturing-management/overview-and-planning/production-costing/close-out-history/CloseOutHistoryModule";

export const metadata = {
    title: "Close-Out History | Production Costing | VOS ERP",
    description: "Closed Job Order costing summary and complete close-out audit trail.",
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

export default async function CloseOutHistoryPage() {
    const [cookieStore, bootstrap] = await Promise.all([
        cookies(),
        loadCloseOutHistoryBootstrap(),
    ]);

    const headerUser = buildHeaderUser(cookieStore.get("vos_mm_access_token")?.value);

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
                                    <BreadcrumbPage className="truncate">Close-Out History</BreadcrumbPage>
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
                <CloseOutHistoryModule initialData={bootstrap.data} initialError={bootstrap.error} />
            </main>
        </div>
    );
}
