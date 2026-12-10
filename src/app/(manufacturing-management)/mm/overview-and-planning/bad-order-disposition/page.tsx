import React from "react";
import { cookies } from "next/headers";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { NavUser } from "@/components/shared/app-sidebar/nav-user";
import BadOrderDispositionModule from "@/modules/manufacturing-management/overview-and-planning/bad-order-disposition/BadOrderDispositionModule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COOKIE_NAME = "vos_mm_access_token";

interface DecodedToken {
    Firstname?: string;
    FirstName?: string;
    first_name?: string;
    LastName?: string;
    last_name?: string;
    email?: string;
    [key: string]: unknown;
}

function decodeJwtPayload(token: string): DecodedToken | null {
    try {
        const parts = token.split(".");
        if (parts.length < 2) return null;
        const json = Buffer.from(
            parts[1].replace(/-/g, "+").replace(/_/g, "/"),
            "base64"
        ).toString("utf8");
        return JSON.parse(json) as DecodedToken;
    } catch {
        return null;
    }
}

export default async function BadOrderDispositionPage() {
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value ?? null;

    let headerUser = {
        name: "User",
        email: "",
        avatar: "/avatars/shadcn.jpg",
    };

    if (token) {
        const payload = decodeJwtPayload(token);
        const first =
            payload?.Firstname || payload?.FirstName || payload?.first_name || "";
        const last = payload?.LastName || payload?.last_name || "";
        const email = payload?.email || "";
        headerUser = {
            name: [first, last].filter(Boolean).join(" ") || email || "User",
            email,
            avatar: "/avatars/shadcn.jpg",
        };
    }

    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <header className="relative z-10 flex h-14 shrink-0 items-center justify-between overflow-hidden border-b bg-background shadow-sm sm:h-16">
                <div className="flex h-full min-w-0 items-center gap-2 overflow-hidden px-3 sm:px-4">
                    <SidebarTrigger className="-ml-1 shrink-0" />
                    <Separator
                        orientation="vertical"
                        className="mr-2 hidden shrink-0 data-[orientation=vertical]:h-4 sm:block"
                    />
                    <div className="min-w-0 overflow-hidden">
                        <Breadcrumb>
                            <BreadcrumbList className="min-w-0 overflow-hidden">
                                <BreadcrumbItem className="hidden shrink-0 md:block">
                                    <BreadcrumbLink href="/mm">Manufacturing</BreadcrumbLink>
                                </BreadcrumbItem>
                                <BreadcrumbSeparator className="hidden shrink-0 md:block" />
                                <BreadcrumbItem className="hidden shrink-0 lg:block">
                                    <BreadcrumbLink href="#">
                                        Overview &amp; Planning
                                    </BreadcrumbLink>
                                </BreadcrumbItem>
                                <BreadcrumbSeparator className="hidden shrink-0 lg:block" />
                                <BreadcrumbItem className="min-w-0 overflow-hidden">
                                    <BreadcrumbPage className="truncate">
                                        Bad Order Disposition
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

            <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden bg-background p-3 sm:p-5">
                <BadOrderDispositionModule />
            </main>
        </div>
    );
}
