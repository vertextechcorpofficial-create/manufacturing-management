import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";

import { getSidebarNavigation } from "@/actions/app-sidebar";
import { MasterDataHub } from "@/app/(master-data)/md/_components/master-data-hub";
import { NavUser } from "@/components/shared/app-sidebar/nav-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COOKIE_NAME = "vos_mm_access_token";

function decodeJwtPayload(token: string): Record<string, unknown> | null {
    try {
        const parts = token.split(".");
        if (parts.length < 2) return null;

        const p = parts[1];
        const b64 = p.replace(/-/g, "+").replace(/_/g, "/");
        const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);

        const json = Buffer.from(padded, "base64").toString("utf8");
        return JSON.parse(json);
    } catch {
        return null;
    }
}

function pickString(obj: Record<string, unknown> | null | undefined, keys: string[]): string {
    for (const k of keys) {
        const v = obj ? obj[k] : undefined;
        if (typeof v === "string" && v.trim()) return v.trim();
    }
    return "";
}

function buildHeaderUserFromToken(token: string | null | undefined) {
    const payload = token ? decodeJwtPayload(token) : null;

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
    const email = pickString(payload, ["email", "Email"]);

    const name = [first, last].filter(Boolean).join(" ") || email || "User";

    return {
        name,
        email: email || "",
        avatar: "/avatars/shadcn.jpg",
    };
}

export default async function Page() {
    const [cookieStore, navItems] = await Promise.all([
        cookies(),
        getSidebarNavigation("md"),
    ]);

    const token = cookieStore.get(COOKIE_NAME)?.value ?? null;
    const headerUser = buildHeaderUserFromToken(token);

    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {/* Fixed Topbar */}
            <header className="relative z-10 flex h-14 shrink-0 items-center justify-between border-b bg-background shadow-sm sm:h-16 overflow-hidden">
                <div className="flex h-full min-w-0 items-center gap-2 px-3 sm:px-4 overflow-hidden">
                    <Link
                        href="/main-dashboard"
                        className="flex items-center gap-2.5 rounded-md px-1.5 py-1 transition-colors hover:bg-accent/60 shrink-0"
                    >
                        <div className="flex aspect-square size-10 items-center justify-center overflow-hidden">
                            <Image
                                src="/vertex_logo_black.png"
                                alt="VOS Logo"
                                width={40}
                                height={40}
                                className="h-9 w-10 object-contain dark:invert"
                                priority
                            />
                        </div>

                        <div className="grid text-left text-sm leading-tight">
                            <span className="truncate font-medium">VOS Web</span>
                            <span className="truncate text-xs text-muted-foreground">
                                Master Data
                            </span>
                        </div>
                    </Link>
                </div>

                <div className="flex h-full items-center px-2 sm:px-4 shrink-0 max-w-[48vw] sm:max-w-none overflow-hidden">
                    <NavUser user={headerUser} />
                </div>
            </header>

            {/* Full-Page Card Hub */}
            <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden bg-muted/20 p-2 sm:p-4">
                <MasterDataHub items={navItems} />
            </main>
        </div>
    );
}
