import React from "react";
import { cookies } from "next/headers";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { NavUser } from "@/components/shared/app-sidebar/nav-user";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import SgaSettingsModule from "@/modules/system-governance-approvals/dashboard/SgaSettingsModule";

export const dynamic = "force-dynamic";

export const metadata = {
    title: "KPI Settings | VOS ERP",
    description:
        "Configure Manufacturing & R&D KPI targets, thresholds, SLAs, effective-dated versions, and audit history.",
};

const COOKIE_NAME = "vos_mm_access_token";

function decodeJwtPayload(token: string): Record<string, unknown> | null {
    try {
        const parts = token.split(".");
        if (parts.length < 2) return null;
        const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
        return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
    } catch {
        return null;
    }
}

function buildHeaderUser(token: string | null | undefined) {
    const payload = token ? decodeJwtPayload(token) : null;
    const pick = (keys: string[]) => {
        for (const k of keys) {
            const v = payload?.[k];
            if (typeof v === "string" && v.trim()) return v.trim();
        }
        return "";
    };
    const first = pick(["Firstname", "FirstName", "firstName", "firstname", "first_name"]);
    const last = pick(["LastName", "Lastname", "lastName", "lastname", "last_name"]);
    const email = pick(["email", "Email"]);
    return {
        name: [first, last].filter(Boolean).join(" ") || email || "User",
        email,
        avatar: "/avatars/shadcn.jpg",
    };
}

export default async function SgaKpiSettingsPage() {
    const cookieStore = await cookies();
    const headerUser = buildHeaderUser(cookieStore.get(COOKIE_NAME)?.value ?? null);

    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <header className="relative z-10 flex h-14 shrink-0 items-center justify-between border-b bg-background shadow-xs sm:h-16 overflow-hidden">
                <div className="flex h-full min-w-0 items-center gap-2 px-3 sm:px-4 overflow-hidden">
                    <SidebarTrigger className="-ml-1 shrink-0" />
                    <Separator
                        orientation="vertical"
                        className="hidden sm:block mr-2 data-[orientation=vertical]:h-4 shrink-0"
                    />
                    <div className="min-w-0 overflow-hidden">
                        <Breadcrumb>
                            <BreadcrumbList className="min-w-0 overflow-hidden">
                                <BreadcrumbItem className="hidden md:block shrink-0">
                                    <BreadcrumbLink href="/sga">
                                        System Governance & Approvals
                                    </BreadcrumbLink>
                                </BreadcrumbItem>
                                <BreadcrumbSeparator className="hidden md:block shrink-0" />
                                <BreadcrumbItem className="hidden sm:block shrink-0">
                                    <BreadcrumbLink href="/sga/dashboard">
                                        KPI Dashboard
                                    </BreadcrumbLink>
                                </BreadcrumbItem>
                                <BreadcrumbSeparator className="hidden sm:block shrink-0" />
                                <BreadcrumbItem className="min-w-0 overflow-hidden">
                                    <BreadcrumbPage className="truncate max-w-[56vw] sm:max-w-[60vw] md:max-w-none">
                                        KPI Settings
                                    </BreadcrumbPage>
                                </BreadcrumbItem>
                            </BreadcrumbList>
                        </Breadcrumb>
                    </div>
                </div>
                <div className="flex h-full items-center px-2 sm:px-4 shrink-0 max-w-[48vw] sm:max-w-none overflow-hidden">
                    <NavUser user={headerUser} />
                </div>
            </header>

            <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6 bg-background">
                <SgaSettingsModule />
            </main>
        </div>
    );
}
