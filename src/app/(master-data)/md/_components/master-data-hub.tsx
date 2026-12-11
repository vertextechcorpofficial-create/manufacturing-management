"use client";

import * as React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
    Boxes,
    Building2,
    Clock,
    Database,
    Folder,
    Layers,
    MapPin,
    Package,
    Scale,
    Search,
    Settings,
    Truck,
    UserPlus,
    Users,
    Warehouse,
    Wrench,
    X,
    type LucideIcon,
} from "lucide-react";

import type { NavItem } from "@/types/navigation";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";

type ModuleVisualMeta = {
    icon: LucideIcon;
    description: string;
    highlights: string[];
    topBarClass: string;
    glowClass: string;
    iconBoxClass: string;
    hoverBorderClass: string;
    watermarkClass: string;
};

const MODULE_META_BY_KEY: Record<string, ModuleVisualMeta> = {
    "assets-and-equipment-management": {
        icon: Wrench,
        description:
            "Track machinery, tools, and operational equipment lifecycle records across all plant facilities.",
        highlights: ["Machinery", "Equipment Registry", "Maintenance"],
        topBarClass: "from-amber-400 via-orange-500 to-amber-500",
        glowClass: "from-amber-500/15 via-orange-500/5 to-transparent",
        iconBoxClass:
            "bg-gradient-to-br from-amber-500/20 to-orange-500/10 text-amber-600 dark:text-amber-400 ring-amber-500/25",
        hoverBorderClass: "hover:border-amber-500/40",
        watermarkClass: "text-amber-500/[0.06] dark:text-amber-400/[0.07]",
    },
    "branch-management": {
        icon: Building2,
        description:
            "Register and manage company branches, regional depots, and warehouse hubs with status controls.",
        highlights: ["Branches", "Warehouses", "Locations"],
        topBarClass: "from-blue-500 via-indigo-500 to-sky-500",
        glowClass: "from-blue-500/15 via-indigo-500/5 to-transparent",
        iconBoxClass:
            "bg-gradient-to-br from-blue-500/20 to-sky-500/10 text-blue-600 dark:text-blue-400 ring-blue-500/25",
        hoverBorderClass: "hover:border-blue-500/40",
        watermarkClass: "text-blue-500/[0.06] dark:text-blue-400/[0.07]",
    },
    clients: {
        icon: Users,
        description:
            "Maintain customer accounts, contact directories, billing details, and commercial profiles.",
        highlights: ["Customer Accounts", "Contacts", "Profiles"],
        topBarClass: "from-emerald-400 via-teal-500 to-emerald-500",
        glowClass: "from-emerald-500/15 via-teal-500/5 to-transparent",
        iconBoxClass:
            "bg-gradient-to-br from-emerald-500/20 to-teal-500/10 text-emerald-600 dark:text-emerald-400 ring-emerald-500/25",
        hoverBorderClass: "hover:border-emerald-500/40",
        watermarkClass: "text-emerald-500/[0.06] dark:text-emerald-400/[0.07]",
    },
    "client-directory": {
        icon: Users,
        description:
            "Maintain customer accounts, contact directories, billing details, and commercial profiles.",
        highlights: ["Customer Accounts", "Contacts", "Profiles"],
        topBarClass: "from-emerald-400 via-teal-500 to-emerald-500",
        glowClass: "from-emerald-500/15 via-teal-500/5 to-transparent",
        iconBoxClass:
            "bg-gradient-to-br from-emerald-500/20 to-teal-500/10 text-emerald-600 dark:text-emerald-400 ring-emerald-500/25",
        hoverBorderClass: "hover:border-emerald-500/40",
        watermarkClass: "text-emerald-500/[0.06] dark:text-emerald-400/[0.07]",
    },
    "item-management": {
        icon: Package,
        description:
            "Configure products, SKUs, brand classifications, and centralized master item specifications.",
        highlights: ["Products & SKUs", "Categories", "Specs"],
        topBarClass: "from-violet-500 via-purple-500 to-fuchsia-500",
        glowClass: "from-violet-500/15 via-purple-500/5 to-transparent",
        iconBoxClass:
            "bg-gradient-to-br from-violet-500/20 to-fuchsia-500/10 text-violet-600 dark:text-violet-400 ring-violet-500/25",
        hoverBorderClass: "hover:border-violet-500/40",
        watermarkClass: "text-violet-500/[0.06] dark:text-violet-400/[0.07]",
    },
    "logistics-profiles": {
        icon: Truck,
        description:
            "Define shipping carriers, delivery fleets, route parameters, and freight handling profiles.",
        highlights: ["Carriers", "Fleet Profiles", "Dispatch"],
        topBarClass: "from-cyan-400 via-sky-500 to-cyan-500",
        glowClass: "from-cyan-500/15 via-sky-500/5 to-transparent",
        iconBoxClass:
            "bg-gradient-to-br from-cyan-500/20 to-sky-500/10 text-cyan-600 dark:text-cyan-400 ring-cyan-500/25",
        hoverBorderClass: "hover:border-cyan-500/40",
        watermarkClass: "text-cyan-500/[0.06] dark:text-cyan-400/[0.07]",
    },
    "salesman-creation": {
        icon: UserPlus,
        description:
            "Onboard field sales representatives, manage territory assignments, and configure credentials.",
        highlights: ["Onboarding", "Territories", "Credentials"],
        topBarClass: "from-rose-400 via-pink-500 to-rose-500",
        glowClass: "from-rose-500/15 via-pink-500/5 to-transparent",
        iconBoxClass:
            "bg-gradient-to-br from-rose-500/20 to-pink-500/10 text-rose-600 dark:text-rose-400 ring-rose-500/25",
        hoverBorderClass: "hover:border-rose-500/40",
        watermarkClass: "text-rose-500/[0.06] dark:text-rose-400/[0.07]",
    },
    suppliers: {
        icon: Warehouse,
        description:
            "Manage vendor directories, supplier evaluations, contact records, and procurement catalogs.",
        highlights: ["Vendors", "Catalogs", "Evaluations"],
        topBarClass: "from-orange-400 via-amber-500 to-orange-500",
        glowClass: "from-orange-500/15 via-amber-500/5 to-transparent",
        iconBoxClass:
            "bg-gradient-to-br from-orange-500/20 to-amber-500/10 text-orange-600 dark:text-orange-400 ring-orange-500/25",
        hoverBorderClass: "hover:border-orange-500/40",
        watermarkClass: "text-orange-500/[0.06] dark:text-orange-400/[0.07]",
    },
    "suppliers-list": {
        icon: Warehouse,
        description:
            "Manage vendor directories, supplier evaluations, contact records, and procurement catalogs.",
        highlights: ["Vendors", "Catalogs", "Evaluations"],
        topBarClass: "from-orange-400 via-amber-500 to-orange-500",
        glowClass: "from-orange-500/15 via-amber-500/5 to-transparent",
        iconBoxClass:
            "bg-gradient-to-br from-orange-500/20 to-amber-500/10 text-orange-600 dark:text-orange-400 ring-orange-500/25",
        hoverBorderClass: "hover:border-orange-500/40",
        watermarkClass: "text-orange-500/[0.06] dark:text-orange-400/[0.07]",
    },
    "uom-conversions": {
        icon: Scale,
        description:
            "Standardize units of measure and configure multi-level conversion ratios for accurate stock.",
        highlights: ["Base Units", "Conversion Ratios", "Packaging"],
        topBarClass: "from-indigo-400 via-blue-500 to-indigo-500",
        glowClass: "from-indigo-500/15 via-blue-500/5 to-transparent",
        iconBoxClass:
            "bg-gradient-to-br from-indigo-500/20 to-blue-500/10 text-indigo-600 dark:text-indigo-400 ring-indigo-500/25",
        hoverBorderClass: "hover:border-indigo-500/40",
        watermarkClass: "text-indigo-500/[0.06] dark:text-indigo-400/[0.07]",
    },
    "lot-registry": {
        icon: MapPin,
        description:
            "Register and manage warehouse storage locations, bins, and racks for inventory placement.",
        highlights: ["Storage Bins", "Racks", "Warehouse Zones"],
        topBarClass: "from-teal-400 via-emerald-500 to-teal-500",
        glowClass: "from-teal-500/15 via-emerald-500/5 to-transparent",
        iconBoxClass:
            "bg-gradient-to-br from-teal-500/20 to-emerald-500/10 text-teal-600 dark:text-teal-400 ring-teal-500/25",
        hoverBorderClass: "hover:border-teal-500/40",
        watermarkClass: "text-teal-500/[0.06] dark:text-teal-400/[0.07]",
    },
    "raw-materials": {
        icon: Boxes,
        description:
            "Maintain the master catalog of raw materials, ingredients, and sourcing specifications.",
        highlights: ["Raw Materials", "Specs", "Sourcing"],
        topBarClass: "from-lime-500 via-green-500 to-emerald-500",
        glowClass: "from-lime-500/15 via-green-500/5 to-transparent",
        iconBoxClass:
            "bg-gradient-to-br from-lime-500/20 to-green-500/10 text-lime-700 dark:text-lime-400 ring-lime-500/25",
        hoverBorderClass: "hover:border-lime-500/40",
        watermarkClass: "text-lime-500/[0.06] dark:text-lime-400/[0.07]",
    },
    "work-stations": {
        icon: Settings,
        description:
            "Configure manufacturing work stations, production lines, machinery links, and hourly capacity.",
        highlights: ["Work Centers", "Production Lines", "Capacity"],
        topBarClass: "from-sky-500 via-cyan-500 to-teal-500",
        glowClass: "from-sky-500/15 via-cyan-500/5 to-transparent",
        iconBoxClass:
            "bg-gradient-to-br from-sky-500/20 to-cyan-500/10 text-sky-600 dark:text-sky-400 ring-sky-500/25",
        hoverBorderClass: "hover:border-sky-500/40",
        watermarkClass: "text-sky-500/[0.06] dark:text-sky-400/[0.07]",
    },
};

const DEFAULT_META: ModuleVisualMeta = {
    icon: Folder,
    description: "Manage master data records and configuration for this module.",
    highlights: ["Records", "Configuration"],
    topBarClass: "from-primary/80 via-primary to-primary/80",
    glowClass: "from-primary/15 via-primary/5 to-transparent",
    iconBoxClass: "bg-primary/10 text-primary ring-primary/25",
    hoverBorderClass: "hover:border-primary/40",
    watermarkClass: "text-primary/[0.06]",
};

function resolveModuleMeta(item: NavItem): ModuleVisualMeta {
    const slugKey = (item.slug || "").toLowerCase().trim();
    if (slugKey && MODULE_META_BY_KEY[slugKey]) {
        return MODULE_META_BY_KEY[slugKey];
    }

    const urlLastSegment = (item.url || "")
        .split("?")[0]
        .split("/")
        .filter(Boolean)
        .pop()
        ?.toLowerCase();

    if (urlLastSegment && MODULE_META_BY_KEY[urlLastSegment]) {
        return MODULE_META_BY_KEY[urlLastSegment];
    }

    const titleKey = item.title.toLowerCase();
    if (titleKey.includes("asset") || titleKey.includes("equipment")) {
        return MODULE_META_BY_KEY["assets-and-equipment-management"];
    }
    if (titleKey.includes("branch")) return MODULE_META_BY_KEY["branch-management"];
    if (titleKey.includes("client")) return MODULE_META_BY_KEY["clients"];
    if (titleKey.includes("item")) return MODULE_META_BY_KEY["item-management"];
    if (titleKey.includes("logistic")) return MODULE_META_BY_KEY["logistics-profiles"];
    if (titleKey.includes("salesman")) return MODULE_META_BY_KEY["salesman-creation"];
    if (titleKey.includes("supplier")) return MODULE_META_BY_KEY["suppliers"];
    if (titleKey.includes("uom") || titleKey.includes("conversion")) {
        return MODULE_META_BY_KEY["uom-conversions"];
    }
    if (titleKey.includes("lot")) return MODULE_META_BY_KEY["lot-registry"];
    if (titleKey.includes("raw material")) return MODULE_META_BY_KEY["raw-materials"];
    if (
        slugKey === "work-station" ||
        urlLastSegment === "work-station" ||
        titleKey.includes("work station") ||
        titleKey.includes("workstation")
    ) {
        return MODULE_META_BY_KEY["work-stations"];
    }

    return DEFAULT_META;
}

function flattenNavItems(items: NavItem[]): NavItem[] {
    const result: NavItem[] = [];
    for (const item of items) {
        if (item.items && item.items.length > 0 && (!item.url || item.url === "#")) {
            result.push(...flattenNavItems(item.items));
        } else {
            result.push(item);
        }
    }
    return result;
}

const gridVariants = {
    hidden: { opacity: 0 },
    show: {
        opacity: 1,
        transition: {
            staggerChildren: 0.045,
        },
    },
};

const cardVariants = {
    hidden: { opacity: 0, y: 12 },
    show: {
        opacity: 1,
        y: 0,
        transition: { duration: 0.28, ease: "easeOut" as const },
    },
};

export function MasterDataHub({ items }: { items: NavItem[] }) {
    const [query, setQuery] = React.useState("");
    const searchInputRef = React.useRef<HTMLInputElement>(null);

    const modules = React.useMemo(() => flattenNavItems(items), [items]);

    const activeCount = React.useMemo(
        () =>
            modules.filter(
                (item) => item.status !== "comingSoon" && item.url && item.url !== "#"
            ).length,
        [modules]
    );

    const filteredModules = React.useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return modules;

        return modules.filter((item) => {
            const meta = resolveModuleMeta(item);
            const hay = `${item.title} ${item.slug ?? ""} ${meta.description} ${meta.highlights.join(" ")}`.toLowerCase();
            return hay.includes(q);
        });
    }, [modules, query]);

    React.useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (
                e.key === "/" &&
                document.activeElement?.tagName !== "INPUT" &&
                document.activeElement?.tagName !== "TEXTAREA"
            ) {
                e.preventDefault();
                searchInputRef.current?.focus();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    return (
        <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 px-3 py-3 sm:gap-5 sm:px-6 sm:py-5 lg:px-8">
            {/* Hero Banner */}
            <div className="relative overflow-hidden rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-primary/10 via-transparent to-transparent"
                />
                <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div className="flex items-start gap-3.5 min-w-0">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary/20 to-primary/5 text-primary ring-1 ring-primary/20 shadow-xs sm:size-11">
                            <Database className="size-5" />
                        </div>
                        <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                                    Master Data
                                </h1>
                                <Badge
                                    variant="secondary"
                                    className="gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium"
                                >
                                    <span className="size-1.5 rounded-full bg-emerald-500" />
                                    {activeCount} Active
                                </Badge>
                            </div>
                            <p className="max-w-2xl text-xs text-muted-foreground sm:text-sm">
                                Centralized directory for core operational records, partner registries,
                                catalog items, and organizational configurations.
                            </p>
                        </div>
                    </div>

                    <div className="relative w-full md:w-72 lg:w-80 shrink-0">
                        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            ref={searchInputRef}
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Search modules, tags..."
                            className="h-9 rounded-xl bg-background/80 pl-9 pr-14 shadow-xs sm:h-10"
                            aria-label="Search Master Data modules"
                        />
                        {query ? (
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => setQuery("")}
                                className="absolute right-1.5 top-1/2 size-7 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                aria-label="Clear search"
                            >
                                <X className="size-3.5" />
                            </Button>
                        ) : (
                            <div className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 sm:flex">
                                <Kbd>/</Kbd>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Modules Card Grid */}
            {filteredModules.length === 0 ? (
                <Card className="border-dashed bg-card/60">
                    <CardHeader className="items-center py-14 text-center">
                        <div className="mb-2 flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                            <Layers className="size-5" />
                        </div>
                        <CardTitle className="text-base">
                            {query ? "No matching modules found" : "No modules available"}
                        </CardTitle>
                        <CardDescription className="max-w-sm">
                            {query
                                ? `No Master Data modules match "${query}". Try a different keyword.`
                                : "You currently do not have any Master Data modules assigned to your account."}
                        </CardDescription>
                        {query ? (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="mt-4"
                                onClick={() => setQuery("")}
                            >
                                Reset search
                            </Button>
                        ) : null}
                    </CardHeader>
                </Card>
            ) : (
                <motion.div
                    variants={gridVariants}
                    initial="hidden"
                    animate="show"
                    className="grid auto-rows-fr grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4"
                >
                    {filteredModules.map((item) => {
                        const meta = resolveModuleMeta(item);
                        const Icon = meta.icon;
                        const isComingSoon =
                            item.status === "comingSoon" || !item.url || item.url === "#";

                        const cardBody = (
                            <Card
                                className={cn(
                                    "group relative flex h-full flex-col justify-between gap-0 overflow-hidden rounded-2xl border bg-card py-0 shadow-xs transition-all duration-300",
                                    !isComingSoon &&
                                        cn(
                                            "cursor-pointer hover:-translate-y-1 hover:shadow-xl hover:shadow-black/[0.06] dark:hover:shadow-black/30",
                                            meta.hoverBorderClass
                                        ),
                                    isComingSoon && "cursor-not-allowed opacity-70"
                                )}
                            >
                                {/* Top Accent Strip */}
                                <div
                                    className={cn(
                                        "h-1.5 w-full shrink-0 bg-gradient-to-r opacity-85 transition-opacity duration-300 group-hover:opacity-100",
                                        meta.topBarClass
                                    )}
                                />

                                {/* Subtle Hover Corner Glow */}
                                <div
                                    aria-hidden="true"
                                    className={cn(
                                        "pointer-events-none absolute inset-0 bg-gradient-to-br opacity-0 transition-opacity duration-300",
                                        !isComingSoon && "group-hover:opacity-100",
                                        meta.glowClass
                                    )}
                                />

                                {/* Subtle Watermark Icon */}
                                <Icon
                                    aria-hidden="true"
                                    className={cn(
                                        "pointer-events-none absolute -bottom-4 -right-4 size-24 transition-transform duration-500 ease-out sm:size-28",
                                        !isComingSoon && "group-hover:scale-110 group-hover:-rotate-6",
                                        meta.watermarkClass
                                    )}
                                />

                                <div className="relative flex flex-1 flex-col">
                                    <CardHeader className="space-y-3 p-4 pb-2.5 sm:p-5 sm:pb-3">
                                        <div className="flex items-start justify-between gap-2">
                                            <div
                                                className={cn(
                                                    "flex size-10 shrink-0 items-center justify-center rounded-xl ring-1 shadow-xs transition-transform duration-300 sm:size-11",
                                                    !isComingSoon && "group-hover:scale-105",
                                                    meta.iconBoxClass
                                                )}
                                            >
                                                <Icon className="size-5" />
                                            </div>

                                            {isComingSoon ? (
                                                <Badge
                                                    variant="outline"
                                                    className="gap-1 rounded-full bg-background/80 px-2.5 py-0.5 text-[11px] font-medium shrink-0"
                                                >
                                                    <Clock className="size-3" />
                                                    Coming Soon
                                                </Badge>
                                            ) : null}
                                        </div>

                                        <div className="space-y-1">
                                            <CardTitle className="line-clamp-2 text-[15px] font-semibold leading-snug tracking-tight transition-colors group-hover:text-foreground sm:text-base">
                                                {item.title}
                                            </CardTitle>
                                            <CardDescription className="line-clamp-2 text-xs leading-relaxed">
                                                {meta.description}
                                            </CardDescription>
                                        </div>
                                    </CardHeader>

                                    <CardContent className="px-4 pb-4 pt-0 sm:px-5 sm:pb-5">
                                        <div className="flex flex-wrap gap-1.5">
                                            {meta.highlights.map((tag) => (
                                                <span
                                                    key={tag}
                                                    className="inline-flex items-center rounded-md border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors group-hover:bg-background/80"
                                                >
                                                    {tag}
                                                </span>
                                            ))}
                                        </div>
                                    </CardContent>
                                </div>
                            </Card>
                        );

                        if (isComingSoon) {
                            return (
                                <motion.div
                                    key={`${item.slug ?? item.title}-${item.url}`}
                                    variants={cardVariants}
                                    className="h-full"
                                >
                                    {cardBody}
                                </motion.div>
                            );
                        }

                        return (
                            <motion.div
                                key={`${item.slug ?? item.title}-${item.url}`}
                                variants={cardVariants}
                                className="h-full"
                            >
                                <Link
                                    href={item.url}
                                    className="block h-full rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    {cardBody}
                                </Link>
                            </motion.div>
                        );
                    })}
                </motion.div>
            )}
        </div>
    );
}
