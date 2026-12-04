"use client";

import * as React from "react";
import Link from "next/link";
import * as Icons from "lucide-react";
import Image from "next/image";
import {
    ArrowUpRight,
    Timer,
} from "lucide-react";
import { motion } from "framer-motion";

import { CommandPalette } from "@/components/main-dashboard/command-palette";
import { UserMenu } from "@/components/main-dashboard/user-menu";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { GlassCard } from "@/components/command-center/GlassCard";
import { AnimatedBackground } from "@/components/command-center/AnimatedBackground";
import { morphTopbarFromSnapshot } from "@/components/theme/ThemeTransitionOverlay";

export type Status = "active" | "comingSoon";

export type SubsystemCategory =
    | "Operations"
    | "Customer & Engagement"
    | "Corporate Services"
    | "Governance & Assurance"
    | "Monitoring & Oversight";

export type SubmoduleItem = {
    id: string;
    title: string;
    status?: Status;
};

export type SubsystemItem = {
    id: string;
    title: string;
    subtitle?: string;
    href?: string;
    status: Status;
    category: SubsystemCategory;
    iconName: string; // Passed as string from server
    icon: React.ComponentType<{ className?: string }>; // Resolved on client
    accentClass: string;
    tag?: string;
    submodules: SubmoduleItem[];
};

const CATEGORY_ORDER: SubsystemCategory[] = [
    "Operations",
    "Customer & Engagement",
    "Corporate Services",
    "Governance & Assurance",
    "Monitoring & Oversight",
];

const CATEGORY_META: Record<SubsystemCategory, { title: string; description: string }> =
{
    Operations: {
        title: "Operations",
        description: "Core execution systems (supply, production, delivery, projects).",
    },
    "Customer & Engagement": {
        title: "Customer & Engagement",
        description: "Customer lifecycle, communications, and engagement touchpoints.",
    },
    "Corporate Services": {
        title: "Corporate Services",
        description: "Back-office functions supporting the organization (Finance, HR).",
    },
    "Governance & Assurance": {
        title: "Governance & Assurance",
        description: "Risk, audit, and compliance governance workflows.",
    },
    "Monitoring & Oversight": {
        title: "Monitoring & Oversight",
        description: "Cross-cutting monitoring, KPIs, and program oversight.",
    },
};

const HEADER_OFFSET_EXPANDED = 140; // px
const HEADER_OFFSET_COMPACT = 100; // px

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;


function normalize(s: string) {
    return (s || "").toLowerCase().trim();
}

function filterSubsystems(items: SubsystemItem[], q: string): SubsystemItem[] {
    const query = normalize(q);
    if (!query) return items;

    return items.filter((x) => {
        const subHay = x.submodules.map((m) => `${m.title} ${m.status ?? ""}`).join(" ");
        const hay = [x.title, x.subtitle ?? "", x.tag ?? "", x.category, x.status, x.href ?? "", subHay].join(" ");
        return normalize(hay).includes(query);
    });
}

function groupByCategory(items: SubsystemItem[]) {
    const map = new Map<SubsystemCategory, SubsystemItem[]>();
    items.forEach((s) => {
        const list = map.get(s.category) ?? [];
        list.push(s);
        map.set(s.category, list);
    });

    return CATEGORY_ORDER.map((cat) => ({
        category: cat,
        items: (map.get(cat) ?? []).sort((a, b) => a.title.localeCompare(b.title)),
    })).filter((g) => g.items.length > 0);
}

function StatusBadge({ status }: { status: Status }) {
    if (status === "active") {
        return (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#339B00]/12 px-2.5 py-0.5 text-[11px] font-bold text-[#2A7D00] ring-1 ring-[#339B00]/25 dark:text-[#65C438]">
                <Icons.CheckCircle2 className="h-3.5 w-3.5" />
                Active
            </span>
        );
    }
    return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[#37532A]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#37532A]/75 ring-1 ring-[#37532A]/15 dark:bg-white/10 dark:text-white/75 dark:ring-white/15">
            <Timer className="h-3.5 w-3.5" />
            Coming Soon
        </span>
    );
}

function HoverLift({
    children,
    disabled,
    className,
}: {
    children: React.ReactNode;
    disabled?: boolean;
    className?: string;
}) {
    return (
        <div
            className={cn(
                "transition-all duration-200 ease-out",
                !disabled &&
                "hover:-translate-y-[3px] hover:shadow-[0_18px_60px_-30px_rgba(0,0,0,0.35)] active:translate-y-0 active:scale-[0.99]",
                disabled && "opacity-95",
                className
            )}
        >
            {children}
        </div>
    );
}




const containerVars = {
    hidden: { opacity: 0 },
    show: {
        opacity: 1,
        transition: {
            staggerChildren: 0.05,
        },
    },
};

const itemVars = {
    hidden: { opacity: 0, y: 10 },
    show: { opacity: 1, y: 0, transition: { duration: 0.3 } },
};

export type DashboardRegistryItem = Omit<SubsystemItem, "icon">;

export default function MainDashboardClient({
    initialSubsystems,
    userFullName,
    userEmail
}: {
    initialSubsystems: DashboardRegistryItem[];
    userFullName: string;
    userEmail: string;
}) {
    const q = ""; // State setter removed as search is managed by CommandPalette component logic
    const [isCompactHeader, setIsCompactHeader] = React.useState(false);
    const shellRef = React.useRef<HTMLDivElement>(null);

    React.useEffect(() => {
        const onScroll = () => setIsCompactHeader(window.scrollY > 36);
        onScroll();
        window.addEventListener("scroll", onScroll, { passive: true });

        return () => window.removeEventListener("scroll", onScroll);
    }, []);

    useIsomorphicLayoutEffect(() => {
        return morphTopbarFromSnapshot(shellRef.current, 16);
    }, []);

    const trackAccess = (id: string) => {
        // Access tracking disabled
        console.log("Access tracking disabled for:", id);
    };

    const resolvedSubsystems = React.useMemo(() => {
        return initialSubsystems.map((s): SubsystemItem => {
            const IconComponent = Icons[s.iconName as keyof typeof Icons] as React.ComponentType<{ className?: string }> || Icons.Activity;
            return {
                ...s,
                icon: IconComponent
            };
        });
    }, [initialSubsystems]);

    const filtered = React.useMemo(() => filterSubsystems(resolvedSubsystems, q), [resolvedSubsystems, q]);
    const grouped = React.useMemo(() => groupByCategory(filtered), [filtered]);

    const totalActiveVisible = React.useMemo(
        () => resolvedSubsystems.filter((s) => s.status === "active").length,
        [resolvedSubsystems]
    );

    const headerOffset = isCompactHeader ? HEADER_OFFSET_COMPACT : HEADER_OFFSET_EXPANDED;

    return (
        <div className="relative min-h-screen flex flex-col overflow-x-hidden">
            <AnimatedBackground />


            {/* MODERN FLOATING HEADER */}
            <header className={cn(
                "fixed inset-x-0 top-0 z-50 pointer-events-none transition-[padding] duration-300 px-4 sm:px-8",
                isCompactHeader ? "pt-4" : "pt-6"
            )}>
                <div
                    ref={shellRef}
                    data-topbar-shell
                    data-topbar-radius={isCompactHeader ? "20" : "16"}
                    className={cn(
                        "pointer-events-auto mx-auto w-full max-w-[1400px] overflow-hidden border transition-[padding,border-radius,background-color,border-color,box-shadow] duration-300 ease-out",
                        "bg-[#FFFBF5]/85 dark:bg-[#0C110B]/80 backdrop-blur-2xl",
                        "border-[#E58902]/20 dark:border-white/10",
                        "shadow-[0_10px_34px_-12px_rgba(55,83,42,0.14)] dark:shadow-[0_16px_48px_0_rgba(0,0,0,0.45)]",
                        isCompactHeader ? "rounded-[20px] py-2.5 px-4" : "rounded-2xl py-4 px-6"
                    )}
                >
                    <div className="flex items-center justify-between gap-4">
                        {/* Logo & Brand Header */}
                        <div className="flex items-center gap-6 min-w-0">
                            <div className="flex items-center gap-3 shrink-0">
                                <div
                                    className={cn(
                                        "relative flex items-center justify-center rounded-full bg-white dark:bg-[#141C12] border border-[#E58902]/30 ring-2 ring-[#339B00]/10 shadow-xs transition-all duration-300 overflow-hidden",
                                        isCompactHeader ? "h-9 w-9" : "h-11 w-11"
                                    )}
                                >
                                    <Image
                                        src="/icon.png"
                                        alt="Mama Pina's Logo"
                                        fill
                                        sizes="44px"
                                        className="object-contain p-1"
                                        priority
                                    />
                                </div>
                                <div className="flex flex-col leading-none">
                                    <span className={cn(
                                        "font-black tracking-tighter uppercase italic leading-none text-[#37532A] dark:text-[#FFFBF5] transition-all duration-300",
                                        isCompactHeader ? "text-base" : "text-xl sm:text-2xl"
                                    )}>
                                        Mama <span className="text-[#E58902] dark:text-[#FFA628]">Pina&apos;s</span>
                                    </span>
                                    {!isCompactHeader && (
                                        <motion.span
                                            initial={{ opacity: 0, y: 3 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            transition={{ duration: 0.35, delay: 0.16 }}
                                            className="mt-1 text-[9px] font-bold tracking-[0.22em] uppercase text-[#339B00] dark:text-[#65C438]"
                                        >
                                            Manufacturing Hub
                                        </motion.span>
                                    )}
                                </div>
                            </div>

                            {/* Workspace Status Summary */}
                            <motion.div
                                initial={{ opacity: 0, x: -10, filter: "blur(4px)" }}
                                animate={
                                    isCompactHeader
                                        ? { opacity: 0, x: -6, scale: 0.96, filter: "blur(4px)" }
                                        : { opacity: 1, x: 0, scale: 1, filter: "blur(0px)" }
                                }
                                transition={{ duration: 0.45, delay: isCompactHeader ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
                                className={cn(
                                    "hidden md:flex items-center gap-2 border-l border-[#E58902]/20 dark:border-white/10 pl-6 h-8 shrink-0",
                                    isCompactHeader && "pointer-events-none"
                                )}
                            >
                                <div className="flex flex-col gap-0.5">
                                    <div className="flex items-center gap-1.5">
                                        <div className="h-1.5 w-1.5 rounded-full bg-[#339B00] animate-pulse" />
                                        <span className="text-[10px] font-black tracking-widest uppercase text-[#37532A]/70 dark:text-white/55">
                                            {resolvedSubsystems.length} {resolvedSubsystems.length === 1 ? "Module" : "Modules"} Available
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        <div className="h-1.5 w-1.5 rounded-full bg-[#E58902]" />
                                        <span className="text-[10px] font-black tracking-widest uppercase text-[#37532A]/70 dark:text-white/55">
                                            {totalActiveVisible} Active Now
                                        </span>
                                    </div>
                                </div>
                            </motion.div>
                        </div>

                        {/* Interactive Controls */}
                        <motion.div
                            initial={{ opacity: 0, x: 14, filter: "blur(4px)" }}
                            animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
                            transition={{ duration: 0.45, delay: 0.18, ease: [0.22, 1, 0.36, 1] }}
                            className="flex items-center gap-3 shrink-0"
                        >
                            <div className="flex items-center pr-3 border-r border-[#E58902]/20 dark:border-white/10 mr-1">
                                <CommandPalette subsystems={resolvedSubsystems} />
                            </div>
                            <UserMenu fullName={userFullName} email={userEmail} />
                        </motion.div>
                    </div>
                </div>
            </header>

            {/* CONTENT (push down for fixed header) */}
            <main
                className="mx-auto w-full max-w-[1400px] px-4 pb-12 sm:px-8 sm:pb-16 flex-1"
                style={{ paddingTop: headerOffset }}
            >
                <motion.div
                    variants={containerVars}
                    initial="hidden"
                    animate="show"
                    className="space-y-10"
                >
                    {filtered.length === 0 ? (
                            <Card className="border border-[#E58902]/20 bg-white/75 dark:bg-[#141C12]/75 p-8 backdrop-blur">
                                <div className="text-sm text-[#37532A]/75 dark:text-white/65">
                                    {q.trim()
                                        ? `No visible modules match "${q.trim()}" for your account.`
                                        : "You do not have access to any modules yet. Please contact your Administrator."}
                                </div>
                            </Card>
                        ) : (
                            grouped.map((group) => {
                                const meta = CATEGORY_META[group.category];
                                return (
                                    <motion.div key={group.category} variants={itemVars}>
                                        <div className="mb-4 px-1">
                                            <div className="flex flex-wrap items-center gap-2.5">
                                                <div className="text-xl md:text-2xl font-black tracking-tighter uppercase italic text-[#37532A] dark:text-[#FFFBF5]">{meta.title}</div>
                                                <span className="inline-flex items-center rounded-full bg-[#E58902]/10 px-2.5 py-0.5 text-[10px] font-black text-[#C97600] dark:text-[#FFA628] ring-1 ring-[#E58902]/25 tracking-widest uppercase">
                                                    {group.items.length} {group.items.length === 1 ? "Module" : "Modules"}
                                                </span>
                                            </div>
                                            <div className="mt-1 text-xs font-bold tracking-widest text-[#37532A]/60 dark:text-white/45 uppercase leading-none">{meta.description}</div>
                                        </div>

                                        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                                            {group.items.map((s) => (
                                                <SubsystemTile
                                                    key={s.id}
                                                    subsystem={s}
                                                    onAccess={() => trackAccess(s.id)}
                                                />
                                            ))}
                                        </div>
                                    </motion.div>
                                );
                            })
                        )}
                </motion.div>
            </main>

        </div>
    );
}

function SubsystemTile({ subsystem, onAccess, className }: { subsystem: SubsystemItem; onAccess?: () => void; className?: string }) {
    const isComing = subsystem.status === "comingSoon";
    const Icon = subsystem.icon;

    let accent: "emerald" | "amber" | "rose" = "amber";
    const subId = subsystem.id.toUpperCase();

    if (subId === "FIN" || subId === "CRM" || subId === "IC" || subId === "SFM") accent = "emerald";
    else if (subId === "ARF" || subId === "SM") accent = "rose";
    else if (subId === "MM" || subId === "SCM" || subId === "HRM" || subId === "BI") accent = "amber";
    else if (subsystem.category === "Customer & Engagement") accent = "emerald";
    else if (subsystem.category === "Governance & Assurance") accent = "rose";
    else accent = "amber";

    const content = (
        <GlassCard
            accent={accent}
            className={cn(
                "h-full p-5 flex flex-col justify-between !shadow-none",
                "bg-white/75 dark:bg-[#141C12]/75 border-[#E58902]/15 dark:border-white/10 hover:border-[#E58902]/40",
                isComing && "cursor-not-allowed opacity-70",
                className
            )}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-10px" }}
        >
            <div className="relative flex flex-col h-full gap-3">
                {/* Top Row: Icon/Tag + Meta */}
                <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                        <div
                            className={cn(
                                "flex shrink-0 items-center justify-center rounded-xl bg-[#FFFBF5] dark:bg-white/5 border border-[#E58902]/20 dark:border-white/10 shadow-xs backdrop-blur",
                                "h-10 w-10"
                            )}
                        >
                            <Icon className={cn(
                                "h-4 w-4",
                                accent === "amber" ? "text-[#C97600] dark:text-[#FFA628]" :
                                    accent === "emerald" ? "text-[#2B7A0B] dark:text-[#65C438]" :
                                        "text-rose-600 dark:text-rose-400"
                            )} />
                        </div>

                        {subsystem.tag ? (
                            <span className="shrink-0 inline-flex items-center rounded-lg bg-[#E58902]/10 px-2 py-0.5 text-[9px] font-black tracking-[0.2em] uppercase text-[#37532A] ring-1 ring-[#E58902]/20 dark:bg-[#E58902]/15 dark:text-[#FFA628] dark:ring-[#E58902]/25">
                                {subsystem.tag}
                            </span>
                        ) : null}
                    </div>

                    <div className="flex flex-col items-end gap-1.5 text-[#37532A]/45 dark:text-white/40 shrink-0">
                        <div className="flex items-center gap-2">
                            {isComing ? (
                                <Timer className="h-4 w-4 opacity-60" />
                            ) : (
                                <ArrowUpRight className="h-4 w-4 opacity-70 group-hover:text-[#E58902] transition-colors" />
                            )}
                        </div>
                        <StatusBadge status={subsystem.status} />
                    </div>
                </div>

                {/* Middle Row: Title (Full Width) */}
                <div className="min-w-0">
                    <h3 className={cn(
                        "font-black uppercase italic tracking-tighter leading-[0.9] break-words text-xl mb-1",
                        "drop-shadow-[0_1px_2px_rgba(55,83,42,0.12)] dark:drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)]",
                        accent === "amber" ? "text-[#C97600] dark:text-[#FFA628]" :
                            accent === "emerald" ? "text-[#2B7A0B] dark:text-[#65C438]" :
                                "text-rose-700 dark:text-rose-400"
                    )}>
                        {subsystem.title}
                    </h3>

                    {subsystem.subtitle ? (
                        <p className="text-[10px] font-bold tracking-tight text-[#37532A]/65 dark:text-white/50 italic leading-snug line-clamp-1">
                            {subsystem.subtitle}
                        </p>
                    ) : null}
                </div>

                {/* Bottom Row: Category + Submodules */}
                <div className="mt-auto pt-3 flex flex-col gap-3 border-t border-[#E58902]/12 dark:border-white/10">
                    <div className="flex flex-wrap gap-1.5">
                        {subsystem.submodules.slice(0, 4).map((m) => (
                            <Badge
                                key={m.id}
                                variant="outline"
                                className={cn(
                                    "h-5 px-2 text-[9px] font-black tracking-widest uppercase bg-[#FFFBF5]/80 dark:bg-black/20 border-[#37532A]/15 dark:border-white/10 text-[#37532A] dark:text-white/80",
                                    m.status === "comingSoon" && "opacity-60"
                                )}
                            >
                                {m.title}
                            </Badge>
                        ))}
                        {subsystem.submodules.length > 4 && (
                            <span className="text-[9px] font-black text-[#C97600] dark:text-[#FFA628]">+{subsystem.submodules.length - 4} MORE</span>
                        )}
                    </div>

                    <div className="text-[10px] font-black uppercase tracking-widest text-[#37532A]/55 dark:text-white/45">
                        {subsystem.category}
                    </div>
                </div>
            </div>
        </GlassCard>
    );

    if (isComing || !subsystem.href) return <HoverLift disabled className={className}>{content}</HoverLift>;

    return (
        <HoverLift className={className}>
            <Link
                href={subsystem.href}
                onClick={onAccess}
                className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E58902] rounded-[2rem] h-full"
                aria-label={`Open ${subsystem.title}`}
            >
                {content}
            </Link>
        </HoverLift>
    );
}
