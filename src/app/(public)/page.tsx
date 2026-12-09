"use client"

import * as React from "react"
import Link from "next/link"
import { motion, useScroll, useTransform } from "framer-motion"
import Image from "next/image"
import {
    Shield,
    Cpu,
    Binary
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { MissionStatsGrid } from "@/components/command-center/MissionStatsGrid"
import { GlassCard } from "@/components/command-center/GlassCard"

import { SUBSYSTEMS } from "@/modules/cms/constants/subsystems"

import { HorizontalScrollContainer, HorizontalPanel } from "@/components/command-center/HorizontalScrollContainer"
import { CommandSidebar } from "@/components/command-center/CommandSidebar"

// Specialized Visualizers
import { WorkforcePulse } from "@/components/command-center/visualizers/WorkforcePulse"
import { LiquidityMeter } from "@/components/command-center/visualizers/LiquidityMeter"
import { AssetLifecycle } from "@/components/command-center/visualizers/AssetLifecycle"
import { InventoryTreadmill } from "@/components/command-center/visualizers/InventoryTreadmill"
import { ReceivablesAging } from "@/components/command-center/visualizers/ReceivablesAging"
// import { RiskRadar } from "@/components/command-center/visualizers/RiskRadar"
import { MatrixAuditLog } from "@/components/command-center/visualizers/MatrixAuditLog"

// Previous Visualizers (Now repurposed)
import { ConnectionNode } from "@/components/command-center/ConnectionNode"
import { AnalyticsWorkbench } from "@/components/command-center/AnalyticsWorkbench"
import { GlobalHealthViz } from "@/components/command-center/GlobalHealthViz"

// Interactive Modal
import { ModuleDetailModal, type ModuleDetailModalProps } from "@/components/command-center/ModuleDetailModal"

export default function LandingPage() {
    const { scrollY } = useScroll()

    // Modal State
    const [isModalOpen, setIsModalOpen] = React.useState(false)
    interface ModuleData {
        description: string;
        stats: { label: string; value: string; trend?: string }[];
    }

    const [activeModule, setActiveModule] = React.useState<{
        name: string;
        accent: "cyan" | "indigo" | "rose" | "emerald" | "amber" | "violet";
        data: ModuleData;
    } | null>(null)

    const openModule = (name: string, accent: ModuleDetailModalProps["accent"], data: ModuleData) => {
        setActiveModule({ name, accent, data })
        setIsModalOpen(true)
    }

    const [activePanel, setActivePanel] = React.useState(0)
    const isNavigating = React.useRef(false)

    // Force scroll to top on refresh
    React.useEffect(() => {
        if ('scrollRestoration' in history) {
            history.scrollRestoration = 'manual';
        }
        window.scrollTo(0, 0);
        if (window.lenis) {
            // @ts-expect-error - lenis is dynamically injected
            window.lenis.scrollTo(0, { immediate: true });
        }
    }, []);

    // Sidebar Navigation Logic
    const scrollToPanel = (index: number) => {
        isNavigating.current = true;

        if (index === 0) {
            setActivePanel(0);
            if (window.lenis) {
                // @ts-expect-error - lenis is dynamically injected
                window.lenis.scrollTo(0, {
                    duration: 1.2,
                    onComplete: () => {
                        isNavigating.current = false;
                    }
                });
            } else {
                window.scrollTo({ top: 0, behavior: 'smooth' });
                setTimeout(() => { isNavigating.current = false; }, 1200);
            }
        } else {
            // Set the state, and the HorizontalScrollContainer will detect the prop change
            // and trigger its internal goToSection() which has the mathematically exact ScrollTrigger targets.
            setActivePanel(index);

            // Release lock after transition duration
            setTimeout(() => {
                isNavigating.current = false;
            }, 1500);
        }
    }

    // Update active panel based on scroll (Hero to Horizontal transition)
    React.useEffect(() => {
        const handleScroll = () => {
            if (isNavigating.current) return;

            const y = window.scrollY;
            const vh = window.innerHeight;

            // Only handle the "Hero vs Content" logic here.
            // Content panels (1-6) are handled by HorizontalScrollContainer callback.
            if (y < vh * 0.5) {
                if (activePanel !== 0) setActivePanel(0);
            } else if (activePanel === 0 && y >= vh * 0.5) {
                setActivePanel(1);
            }
        };

        window.addEventListener('scroll', handleScroll);
        return () => window.removeEventListener('scroll', handleScroll);
    }, [activePanel]);

    // Hero Scroll Parallax
    const opacity = useTransform(scrollY, [0, 400], [1, 0])
    const scale = useTransform(scrollY, [0, 400], [1, 0.9])
    const y = useTransform(scrollY, [0, 400], [0, 100])
    const bgY = useTransform(scrollY, [0, 1000], [0, 300])

    const MODULE_DATA = React.useMemo(() => {
        const data: Record<string, ModuleData> = {}
        SUBSYSTEMS.forEach(sub => {
            data[sub.id] = {
                description: sub.description,
                stats: sub.stats
            }
        })
        return data
    }, [])

    return (
        <div className="relative min-h-screen bg-[#FFFBF5] dark:bg-[#0C110B] text-[#37532A] dark:text-[#FFFBF5] font-sans selection:bg-[#E58902]/25 overflow-hidden">

            <ModuleDetailModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                moduleName={activeModule?.name || ""}
                accent={activeModule?.accent || "amber"}
                data={activeModule?.data || { description: "", stats: [] }}
            />

            <CommandSidebar 
                activePanel={activePanel}
                onPanelSelect={scrollToPanel}
                subsystems={SUBSYSTEMS}
            />

            {/* 1. HERO UNIT */}
            <section id="hero" className="relative h-screen flex flex-col items-center justify-center overflow-hidden bg-[#FFFBF5] dark:bg-[#0C110B]">
                {/* Warm Mama Pina's Fluid Ambient Glows */}
                <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
                    <div className="absolute -top-[15%] -left-[10%] w-[60%] h-[60%] bg-[#E58902]/20 dark:bg-[#E58902]/18 blur-[130px] rounded-full" />
                    <div className="absolute -bottom-[15%] -right-[10%] w-[65%] h-[65%] bg-[#339B00]/16 dark:bg-[#339B00]/16 blur-[140px] rounded-full" />
                    <div className="absolute top-[20%] right-[12%] w-[40%] h-[40%] bg-[#FFA628]/25 dark:bg-[#FFA628]/12 blur-[110px] rounded-full" />
                </div>

                {/* Subtle Desaturated Architecture Texture + Warm Cream Wash */}
                <motion.div style={{ y: bgY }} className="absolute inset-0 z-0 block dark:hidden">
                    <Image src="/images/hero_dashboard_light.png" alt="Backdrop" fill sizes="100vw" priority unoptimized quality={100} className="object-cover opacity-25 sepia-[0.35] saturate-[0.75] antialiased [image-rendering:high-quality] [transform:translateZ(0)]" />
                    <div className="absolute inset-0 bg-gradient-to-b from-[#FFFBF5]/65 via-[#FFFBF5]/35 to-[#FFFBF5]" />
                </motion.div>
                <motion.div style={{ y: bgY }} className="absolute inset-0 z-0 hidden dark:block opacity-20 grayscale-[0.7] sepia-[0.25] contrast-125">
                    <Image src="/images/hero_dashboard.png" alt="Backdrop" fill sizes="100vw" priority unoptimized quality={100} className="object-cover antialiased [image-rendering:high-quality] [transform:translateZ(0)]" />
                    <div className="absolute inset-0 bg-gradient-to-b from-[#0C110B]/85 via-[#0C110B]/35 to-[#0C110B]" />
                </motion.div>

                <motion.div
                    style={{ opacity, scale, y }}
                    initial={{ opacity: 0, y: 30 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.8, ease: "easeOut" }}
                    className="container mx-auto px-6 relative z-10 text-center will-change-transform will-change-opacity pt-20"
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 1 }}
                        className="inline-flex items-center gap-3 px-5 py-2.5 rounded-full bg-[#E58902]/12 border border-[#E58902]/25 text-[#C97600] dark:text-[#FFA628] text-xs font-black uppercase tracking-[0.2em] mb-10 backdrop-blur-xl shadow-xs"
                    >
                        <span className="w-2 h-2 rounded-full bg-[#339B00] animate-ping" />
                        Mama Pina&apos;s · Manufacturing Management Platform
                    </motion.div>

                    <motion.h1
                        initial={{ opacity: 0, y: 40 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 1, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="text-5xl sm:text-6xl md:text-[7rem] font-black tracking-tighter mb-6 leading-[0.88] uppercase italic text-[#37532A] dark:text-[#FFFBF5]"
                    >
                        Mama Pina&apos;s: <br />
                        <span className="text-[#E58902] dark:text-[#FFA628] drop-shadow-[0_4px_20px_rgba(229,137,2,0.28)] pr-4 break-words">Manufacturing</span>
                    </motion.h1>

                    <motion.p
                        initial={{ opacity: 0, y: 40 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 1, delay: 0.4, ease: [0.22, 1, 0.36, 1] }}
                        className="text-lg md:text-2xl text-[#37532A]/75 dark:text-white/55 mb-16 max-w-3xl mx-auto leading-relaxed font-medium"
                    >
                        Integrated manufacturing and business operations on one unified workspace. <br />
                        Production · Inventory · Sales · Finance · Quality · Audit — all in real time.
                    </motion.p>

                    <motion.div
                        initial={{ opacity: 0, y: 40 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 1, delay: 0.6, ease: [0.22, 1, 0.36, 1] }}
                        className="max-w-6xl mx-auto"
                    >
                        <MissionStatsGrid />
                    </motion.div>
                </motion.div>
            </section>

            {/* GSAP HORIZONTAL SCROLL TRIGGER */}
            <HorizontalScrollContainer activePanel={activePanel} onIndexChange={setActivePanel}>

                {/* 2. HRM — Human Resource Management (AMBER) */}
                <HorizontalPanel className="px-6 md:px-12 lg:px-24 overflow-hidden">
                    {/* Background Aura */}
                    <div className="absolute inset-0 z-0 pointer-events-none">
                        <div className="absolute top-1/4 left-1/4 w-[50%] h-[50%] bg-[#E58902]/15 blur-[130px] rounded-full animate-orb-pulse" />
                        <div className="absolute bottom-1/4 right-1/4 w-[40%] h-[40%] bg-[#339B00]/10 blur-[120px] rounded-full" />
                    </div>

                {/* Watermark Typography */}
                <div className="absolute inset-0 z-0 flex items-center justify-center pointer-events-none select-none overflow-hidden">
                    <motion.h3
                        initial={{ opacity: 0, scale: 0.8 }}
                        whileInView={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 1.5 }}
                        className="text-[10rem] md:text-[14rem] font-black uppercase tracking-tighter italic text-[#37532A]/[0.04] dark:text-white/[0.02] whitespace-nowrap rotate-90 translate-x-[15%]"
                    >
                        HUMAN_RESOURCE
                    </motion.h3>
                </div>

                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, margin: "-10%" }}
                    transition={{ duration: 0.6, delay: 0.2 }}
                    className="w-full max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center relative z-10 pt-20 lg:pt-32 px-4 md:px-0"
                >
                    <div className="lg:col-span-7 order-2 lg:order-1 w-full relative">
                        <GlassCard className="p-6 lg:p-8 cursor-pointer relative z-10 bg-white/75 dark:bg-[#141C12]/75 border-[#E58902]/15" accent="amber" onClick={() => openModule("HRM", "amber", MODULE_DATA.HRM)}>
                            <WorkforcePulse />
                        </GlassCard>
                    </div>
                    <div className="lg:col-span-5 space-y-6 order-1 lg:order-2 text-left lg:text-right">
                        <div className="space-y-6">
                            <h2 className="text-4xl md:text-[4rem] font-black uppercase tracking-tighter italic leading-[0.9] text-[#37532A] dark:text-[#FFFBF5]">
                                Human <br className="hidden md:block" /><span className="text-[#E58902] dark:text-[#FFA628] drop-shadow-[0_0_10px_rgba(229,137,2,0.2)] md:pr-4">Resource</span>
                            </h2>
                            <p className="text-lg font-medium text-[#37532A]/70 dark:text-white/50 leading-relaxed max-w-md ml-auto italic">
                                The core engine for managing workforce operations across every production shift—from onboarding and scheduling to attendance and daily operations.
                            </p>

                            <div className="grid grid-cols-2 gap-3 text-[10px] font-black uppercase tracking-widest text-right text-[#37532A] dark:text-[#FFFBF5]">
                                <span className="px-3 py-1.5 rounded-lg bg-[#E58902]/10 border border-[#E58902]/20">Employee Admin</span>
                                <span className="px-3 py-1.5 rounded-lg bg-[#E58902]/10 border border-[#E58902]/20">Workforce Hub</span>
                                <span className="px-3 py-1.5 rounded-lg bg-[#E58902]/10 border border-[#E58902]/20">Roles & Access</span>
                                <span className="px-3 py-1.5 rounded-lg bg-[#E58902]/10 border border-[#E58902]/20">Team Reports</span>
                            </div>
                        </div>

                        <div className="pt-8 border-t border-[#E58902]/15">
                            <p className="text-xs font-black uppercase tracking-[0.2em] text-[#339B00] dark:text-[#65C438] mb-2">WORKFORCE ↔ PAYROLL SYNC</p>
                            <p className="text-[10px] font-medium text-[#37532A]/60 dark:text-white/40 uppercase max-w-[280px] ml-auto">
                                Attendance and shift scheduling data feed directly into payroll, ensuring accurate payouts every cycle.
                            </p>
                        </div>

                        <Button
                            onClick={() => openModule("HRM", "amber", MODULE_DATA.HRM)}
                            className="rounded-full bg-[#E58902]/12 border border-[#E58902]/45 text-[#C97600] dark:text-[#FFA628] font-black uppercase tracking-widest text-[10px] px-10 h-12 hover:bg-[#E58902] hover:text-white transition-all shadow-[0_0_30px_rgba(229,137,2,0.12)]"
                        >
                            View Module Details
                        </Button>
                    </div>
                </motion.div>
            </HorizontalPanel>

            {/* 3. FINANCIAL MANAGEMENT (LEAF GREEN) */}
            <HorizontalPanel className="px-6 md:px-12 lg:px-24 overflow-hidden">
                {/* Background Aura */}
                <div className="absolute inset-0 z-0 pointer-events-none">
                    <div className="absolute top-1/3 right-1/4 w-[50%] h-[50%] bg-[#339B00]/14 blur-[130px] rounded-full animate-orb-pulse" />
                    <div className="absolute bottom-1/4 left-1/4 w-[40%] h-[40%] bg-[#E58902]/10 blur-[120px] rounded-full" />
                </div>

                {/* Watermark Typography */}
                <div className="absolute inset-0 z-0 flex items-center justify-center lg:items-start lg:pt-32 pointer-events-none select-none overflow-hidden">
                    <motion.h3
                        initial={{ opacity: 0, y: -100 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        transition={{ duration: 1.5 }}
                        className="text-[10rem] md:text-[15rem] font-black uppercase tracking-tighter italic text-[#37532A]/[0.04] dark:text-white/[0.02] whitespace-nowrap"
                    >
                        FINANCIAL_MANAGEMENT
                    </motion.h3>
                </div>

                <motion.div
                    initial={{ opacity: 0, scale: 0.99 }}
                    whileInView={{ opacity: 1, scale: 1 }}
                    viewport={{ once: true, margin: "-10%" }}
                    transition={{ duration: 0.6, delay: 0.2 }}
                    className="w-full max-w-7xl mx-auto space-y-8 lg:space-y-12 relative z-10 pt-20 lg:pt-32 px-4 md:px-0"
                >
                    <div className="flex flex-col lg:flex-row items-end justify-between gap-6 border-b border-[#339B00]/15 pb-6 lg:pb-8">
                        <h2 className="text-4xl md:text-[4.5rem] font-black uppercase tracking-tighter italic leading-[0.8] text-[#37532A] dark:text-[#FFFBF5] w-full lg:w-auto">
                            Financial <br className="hidden md:block" /><span className="text-[#2B7A0B] dark:text-[#65C438] text-4xl sm:text-5xl md:text-[5.5rem] drop-shadow-[0_0_10px_rgba(51,155,0,0.2)] md:pr-6 break-words">MANAGEMENT</span>
                        </h2>
                        <div className="space-y-4 text-left lg:text-right w-full lg:w-auto">
                            <p className="max-w-md text-[#37532A]/70 dark:text-white/50 text-lg md:text-xl font-medium italic leading-relaxed">
                                A high-precision financial workspace managing company cash flow, production costing, and asset lifecycles with clear statements.
                            </p>
                            <div className="flex flex-wrap justify-end gap-2">
                                {["Treasury", "General Ledger", "Asset Lifecycle", "Accounts Payable", "Costing Engine"].map(t => (
                                    <span key={t} className="text-[9px] font-black px-2.5 py-1 rounded bg-[#339B00]/10 text-[#2B7A0B] dark:text-[#65C438] border border-[#339B00]/20 uppercase tracking-tighter">
                                        {t}
                                    </span>
                                ))}
                            </div>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
                        <div className="lg:col-span-5 h-full">
                            <GlassCard className="p-6 lg:p-8 cursor-pointer relative z-10 h-full bg-white/75 dark:bg-[#141C12]/75 border-[#339B00]/15" accent="emerald" onClick={() => openModule("FIN", "emerald", MODULE_DATA.FIN)}>
                                <LiquidityMeter />
                            </GlassCard>
                        </div>
                        <div className="lg:col-span-7 h-full">
                            <GlassCard className="p-6 lg:p-8 cursor-pointer relative z-10 h-full bg-white/75 dark:bg-[#141C12]/75 border-[#339B00]/15" accent="emerald" onClick={() => openModule("FIN", "emerald", MODULE_DATA.FIN)}>
                                <AssetLifecycle />
                            </GlassCard>
                        </div>
                    </div>
                </motion.div>
            </HorizontalPanel>

            {/* 4. SUPPLY CHAIN MANAGEMENT (AMBER) */}
            <HorizontalPanel className="px-6 md:px-12 lg:px-24 overflow-hidden bg-[#E58902]/[0.03] dark:bg-[#141C12]/30">
                {/* Background Warm Wash */}
                <div className="absolute inset-x-0 bottom-0 top-1/4 z-0 pointer-events-none">
                    <div className="absolute top-1/4 left-1/3 w-[55%] h-[55%] bg-[#E58902]/16 blur-[120px] rounded-full animate-orb-pulse" />
                </div>

                {/* Watermark Typography */}
                <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 z-0 flex items-center justify-center pointer-events-none select-none overflow-hidden">
                    <motion.h3
                        initial={{ opacity: 0, y: 50 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        transition={{ duration: 1.5 }}
                        className="text-[10rem] sm:text-[15rem] md:text-[25rem] font-black uppercase tracking-tighter italic text-[#37532A]/[0.04] dark:text-white/[0.02] whitespace-nowrap"
                    >
                        SUPPLY_CHAIN
                    </motion.h3>
                </div>

                <motion.div
                    initial={{ opacity: 0, x: -20 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true, margin: "-10%" }}
                    transition={{ duration: 0.6, delay: 0.2 }}
                    className="w-full max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-16 relative z-10 pt-20 lg:pt-32 px-4 md:px-0"
                >
                    <div className="space-y-8 order-2 lg:order-1">
                        <div className="space-y-4">
                            <h2 className="text-4xl md:text-[4.5rem] font-black uppercase tracking-tighter italic leading-[0.9] text-[#37532A] dark:text-[#FFFBF5]">
                                Supply <br /><span className="text-[#E58902] dark:text-[#FFA628] drop-shadow-[0_0_10px_rgba(229,137,2,0.2)] md:pr-4">Chain</span>
                            </h2>
                            <p className="text-xl font-medium text-[#37532A]/70 dark:text-white/50 leading-relaxed italic max-w-md">
                                End-to-end visibility for raw materials, packaging, and finished goods—from purchase order creation through FEFO/FIFO batch control and dispatch.
                            </p>
                            <div className="grid grid-cols-2 gap-4 max-w-xs">
                                <div className="p-4 rounded-xl border border-[#E58902]/20 bg-[#E58902]/8">
                                    <h5 className="text-[9px] font-black text-[#C97600] dark:text-[#FFA628] uppercase mb-1">Logistics Traceability</h5>
                                    <p className="text-[10px] leading-tight text-[#37532A]/70 dark:text-white/50">Monitoring route dispatch and delivery status in real time.</p>
                                </div>
                                <div className="p-4 rounded-xl border border-[#E58902]/20 bg-[#E58902]/8">
                                    <h5 className="text-[9px] font-black text-[#C97600] dark:text-[#FFA628] uppercase mb-1">Inventory Control</h5>
                                    <p className="text-[10px] leading-tight text-[#37532A]/70 dark:text-white/50">Physical counts and batch tracking to prevent stock-outs.</p>
                                </div>
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="p-6 rounded-2xl bg-[#E58902]/8 border border-[#E58902]/20 backdrop-blur-md group hover:bg-[#E58902]/12 transition-colors">
                                <span className="block text-[10px] font-black uppercase tracking-widest text-[#37532A]/65 dark:text-[#FFA628]/70 mb-1">Active Fleet</span>
                                <span className="text-2xl lg:text-3xl font-black italic text-[#C97600] dark:text-[#FFA628] tracking-tighter font-mono">14/15</span>
                            </div>
                            <div className="p-6 rounded-2xl bg-[#E58902]/8 border border-[#E58902]/20 backdrop-blur-md group hover:bg-[#E58902]/12 transition-colors">
                                <span className="block text-[10px] font-black uppercase tracking-widest text-[#37532A]/65 dark:text-[#FFA628]/70 mb-1">Turnover Index</span>
                                <span className="text-2xl lg:text-3xl font-black italic text-[#C97600] dark:text-[#FFA628] tracking-tighter font-mono">14.2X</span>
                            </div>
                        </div>
                        <GlassCard className="p-6 lg:p-8 cursor-pointer relative z-10 bg-white/75 dark:bg-[#141C12]/75 border-[#E58902]/20" accent="amber" onClick={() => openModule("SCM", "amber", MODULE_DATA.SCM)}>
                            <InventoryTreadmill />
                        </GlassCard>
                    </div>
                    <div className="lg:pt-20 order-1 lg:order-2 pb-8 lg:pb-0">
                        <div className="relative">
                            <div className="absolute -inset-10 bg-[#E58902]/12 blur-[100px] rounded-full" />
                            <GlobalHealthViz />
                        </div>
                    </div>
                </motion.div>
            </HorizontalPanel>

            {/* 5. CUSTOMER RELATIONSHIP (LEAF GREEN) */}
            <HorizontalPanel className="px-6 md:px-12 lg:px-24 overflow-hidden">
                {/* Background Aura */}
                <div className="absolute inset-0 z-0 pointer-events-none">
                    <div className="absolute top-1/3 left-1/4 w-[50%] h-[50%] bg-[#339B00]/14 blur-[140px] rounded-full animate-orb-pulse" />
                    <div className="absolute bottom-1/4 right-1/4 w-[40%] h-[40%] bg-[#FFA628]/14 blur-[120px] rounded-full" />
                </div>

                {/* Watermark Typography */}
                <div className="absolute inset-0 z-0 flex items-center justify-center lg:items-start lg:pt-32 pointer-events-none select-none overflow-hidden">
                    <motion.h3
                        initial={{ opacity: 0, scale: 1.2 }}
                        whileInView={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 1.5 }}
                        className="text-[10rem] md:text-[15rem] font-black uppercase tracking-tighter italic text-[#37532A]/[0.04] dark:text-white/[0.02] whitespace-nowrap"
                    >
                        SALES_AND_CLIENTS
                    </motion.h3>
                </div>

                <motion.div
                    initial={{ opacity: 0, y: 50 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, margin: "-10%" }}
                    transition={{ duration: 0.6, delay: 0.2 }}
                    className="w-full max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-16 items-center relative z-10 pt-20 lg:pt-32 px-4 md:px-0"
                >
                    <div className="lg:col-span-6 space-y-8 order-2 lg:order-1">
                        <div className="space-y-4">
                            <h2 className="text-4xl md:text-[4.5rem] font-black uppercase tracking-tighter italic leading-[0.9] text-[#37532A] dark:text-[#FFFBF5]">
                                Customer <br className="hidden md:block" /><span className="text-[#2B7A0B] dark:text-[#65C438] drop-shadow-[0_0_10px_rgba(51,155,0,0.2)] md:pr-6 break-words">RELATIONSHIP</span>
                            </h2>
                            <p className="font-medium text-[#37532A]/70 dark:text-white/50 text-xl leading-relaxed max-w-md italic">
                                Directing sales orders, fulfillment, and client billing—tracking every order smoothly from quotation to delivery and collection.
                            </p>

                            <div className="flex items-center gap-6 pt-4 border-t border-[#339B00]/15 scale-90 origin-left">
                                <div className="flex flex-col">
                                    <span className="text-3xl font-black text-[#2B7A0B] dark:text-[#65C438] font-mono italic">360°</span>
                                    <span className="text-[9px] font-black uppercase tracking-widest text-[#37532A]/60 dark:text-white/45">Client Hub</span>
                                </div>
                                <div className="flex flex-col border-l border-[#339B00]/15 pl-6">
                                    <span className="text-3xl font-black text-[#E58902] dark:text-[#FFA628] font-mono italic">100%</span>
                                    <span className="text-[9px] font-black uppercase tracking-widest text-[#37532A]/60 dark:text-white/45">Billing Visibility</span>
                                </div>
                            </div>
                        </div>
                        <Button
                            onClick={() => openModule("CRM", "emerald", MODULE_DATA.CRM)}
                            className="rounded-full bg-[#339B00]/12 border border-[#339B00]/40 text-[#2B7A0B] dark:text-[#65C438] font-black uppercase tracking-widest text-[10px] px-12 h-14 hover:bg-[#339B00] hover:text-white transition-all shadow-[0_0_35px_rgba(51,155,0,0.15)]"
                        >
                            View Sales Insights
                        </Button>
                    </div>
                    <div className="lg:col-span-6 flex items-center justify-center order-1 lg:order-2 pb-8 lg:pb-0">
                        <div className="relative w-full max-w-md lg:max-w-lg aspect-square">
                            <div className="absolute inset-0 bg-[#339B00]/18 blur-[150px] rounded-full animate-pulse" />
                            <ConnectionNode />
                            <div className="absolute -bottom-8 -right-4 lg:-bottom-10 lg:-right-10 w-48 lg:w-64">
                                <GlassCard className="p-4 lg:p-6 relative z-10 bg-white/80 dark:bg-[#141C12]/80 border-[#339B00]/20" accent="emerald" onClick={() => openModule("CRM", "emerald", MODULE_DATA.CRM)}>
                                    <ReceivablesAging />
                                </GlassCard>
                            </div>
                        </div>
                    </div>
                </motion.div>
            </HorizontalPanel>

            {/* 6. BUSINESS INTELLIGENCE (AMBER & FOREST) */}
            <HorizontalPanel className="px-6 md:px-12 lg:px-24 overflow-hidden relative">
                {/* Background Aura */}
                <div className="absolute inset-0 z-0 pointer-events-none">
                    <div className="absolute top-1/4 left-1/3 w-[55%] h-[55%] bg-[#FFA628]/16 blur-[130px] rounded-full animate-orb-pulse" />
                    <div className="absolute bottom-1/4 right-1/4 w-[45%] h-[45%] bg-[#339B00]/12 blur-[120px] rounded-full" />
                </div>

                {/* Watermark Typography */}
                <div className="absolute inset-0 z-0 flex items-center justify-center pointer-events-none select-none overflow-hidden">
                    <motion.h3
                        initial={{ opacity: 0, rotate: -5 }}
                        whileInView={{ opacity: 1, rotate: 0 }}
                        transition={{ duration: 1.5 }}
                        className="text-[6rem] sm:text-[10rem] md:text-[18rem] font-black uppercase tracking-tighter italic text-[#37532A]/[0.04] dark:text-white/[0.02] whitespace-nowrap"
                    >
                        BUSINESS_INTELLIGENCE
                    </motion.h3>
                </div>

                <motion.div
                    initial={{ opacity: 0, scale: 1.02 }}
                    whileInView={{ opacity: 1, scale: 1 }}
                    viewport={{ once: true, margin: "-10%" }}
                    transition={{ duration: 0.6, delay: 0.2 }}
                    className="w-full max-w-7xl mx-auto space-y-12 lg:space-y-16 relative z-10 pt-20 lg:pt-32 px-4 md:px-0"
                >
                    <div className="flex flex-col items-center text-center space-y-6">
                        <div className="p-3 lg:p-4 rounded-2xl bg-[#E58902]/12 border border-[#E58902]/25 backdrop-blur-xl animate-bounce-slow">
                            <Cpu className="w-8 h-8 lg:w-10 lg:h-10 text-[#E58902] dark:text-[#FFA628]" />
                        </div>
                        <h2 className="text-3xl sm:text-4xl md:text-5xl lg:text-7xl font-black uppercase tracking-tighter italic leading-none text-[#37532A] dark:text-[#FFFBF5]">
                            Operations <br className="hidden md:block" /><span className="text-[#E58902] dark:text-[#FFA628] drop-shadow-[0_0_10px_rgba(229,137,2,0.2)] md:pr-6">Intelligence</span>
                        </h2>
                        <p className="max-w-md lg:max-w-xl text-[#37532A]/70 dark:text-white/50 text-lg lg:text-2xl font-medium italic leading-relaxed">
                            Real-time analytics connecting production output, stock levels, sales trends, and financial performance.
                        </p>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-12 items-stretch">
                        <div className="flex flex-col gap-12 justify-center">
                            <div className="p-10 rounded-2xl bg-white/75 dark:bg-[#141C12]/75 border border-[#E58902]/20 backdrop-blur-3xl shadow-xl hover:bg-[#E58902]/10 transition-colors cursor-pointer group">
                                <h4 className="text-[10px] font-black uppercase tracking-widest mb-6 text-[#37532A]/60 dark:text-white/50 group-hover:text-[#E58902] transition-colors">Forecast Accuracy</h4>
                                <p className="text-4xl font-black italic tracking-tighter text-[#C97600] dark:text-[#FFA628] font-mono">94.8% <span className="text-xs uppercase font-medium tracking-normal text-[#2B7A0B] dark:text-[#65C438] block mt-2">Production Optimized</span></p>
                            </div>
                        </div>
                        <div className="lg:col-span-2 relative">
                            <GlassCard className="p-4 lg:p-10 relative z-20 h-full flex items-center justify-center bg-white/75 dark:bg-[#141C12]/75 border-[#E58902]/20 w-full overflow-hidden" accent="amber" onClick={() => openModule("BI", "amber", MODULE_DATA.BI)}>
                                <div className="w-full scale-100 xl:scale-110 overflow-hidden px-2"><AnalyticsWorkbench /></div>
                            </GlassCard>
                            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[140%] aspect-square bg-[#E58902]/8 blur-[120px] rounded-full z-0 pointer-events-none" />
                        </div>
                    </div>
                </motion.div>
            </HorizontalPanel>

            {/* 7. AUDIT RESULTS & FINDINGS (ROSE) */}
            <HorizontalPanel className="px-6 md:px-12 lg:px-24 overflow-hidden relative">
                {/* Background Aura */}
                <div className="absolute inset-0 z-0 pointer-events-none">
                    <div className="absolute top-1/3 right-1/3 w-[50%] h-[50%] bg-rose-500/10 blur-[140px] rounded-full animate-orb-pulse" />
                </div>

                {/* Watermark Typography */}
                <div className="absolute inset-0 z-0 flex items-center justify-center pointer-events-none select-none overflow-hidden">
                    <motion.h3
                        initial={{ opacity: 0, skewX: -10 }}
                        whileInView={{ opacity: 1, skewX: 0 }}
                        transition={{ duration: 1.5 }}
                        className="text-[10rem] sm:text-[15rem] md:text-[25rem] font-black uppercase tracking-tighter italic text-[#37532A]/[0.04] dark:text-white/[0.02] whitespace-nowrap"
                    >
                        QUALITY_AND_AUDIT
                    </motion.h3>
                </div>

                <motion.div
                    initial={{ opacity: 0, x: 20 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true, margin: "-10%" }}
                    transition={{ duration: 0.6, delay: 0.2 }}
                    className="w-full max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-16 items-center relative z-10 pt-20 lg:pt-32 px-4 md:px-0"
                >
                    <div className="lg:col-span-12 mb-4 lg:mb-8 border-b border-rose-500/20 pb-4 lg:pb-8 flex flex-col lg:flex-row items-center lg:items-end justify-between text-center lg:text-left gap-6">
                        <div className="flex flex-col lg:flex-row items-center gap-6">
                            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20">
                                <Shield className="w-10 h-10 lg:w-12 lg:h-12 text-rose-500" />
                            </div>
                            <h2 className="text-4xl md:text-[4.5rem] font-black uppercase tracking-tighter italic leading-[0.85] text-[#37532A] dark:text-[#FFFBF5]">
                                Governance <br className="hidden md:block" /><span className="text-rose-600 dark:text-rose-400 drop-shadow-[0_0_10px_rgba(244,63,94,0.2)] md:pr-6">Assurance</span>
                            </h2>
                        </div>
                        <p className="max-w-md lg:text-right text-[#37532A]/70 dark:text-white/50 text-lg lg:text-xl italic font-medium">
                            Built-in oversight ensuring quality compliance and accountability through permanent, tamper-proof activity records.
                        </p>
                    </div>

                    <div className="lg:col-span-5 space-y-8">
                        <div className="grid grid-cols-1 gap-4">
                            {[
                                { t: "Audit Tracking", d: "Management of internal and external quality audits, including scope and scheduling." },
                                { t: "Findings Repository", d: "Recording, tracking, and resolving compliance findings with structured corrective actions." },
                                { t: "Activity History", d: "Real-time logs of key operational actions for full accountability and review." }
                            ].map((item, i) => (
                                <div key={i} className="p-4 rounded-xl bg-white/75 dark:bg-rose-500/5 border border-rose-500/15">
                                    <h5 className="text-[10px] font-black text-rose-600 dark:text-rose-400 uppercase italic mb-1 tracking-widest">{item.t}</h5>
                                    <p className="text-xs text-[#37532A]/70 dark:text-white/50">{item.d}</p>
                                </div>
                            ))}
                        </div>
                        <Button
                            onClick={() => openModule("ARF", "rose", MODULE_DATA.ARF)}
                            className="rounded-full bg-rose-500 text-white font-black uppercase tracking-widest text-[10px] px-10 h-12 lg:px-12 lg:h-14 hover:bg-rose-600 transition-all shadow-[0_10px_40px_-10px_rgba(244,63,94,0.5)] active:scale-95 w-full lg:w-auto mt-4"
                        >
                            View Audit Details
                        </Button>
                    </div>
                    <div className="lg:col-span-7">
                        <GlassCard className="p-4 lg:p-6 cursor-pointer relative z-10 border-rose-500/30 overflow-hidden bg-white/75 dark:bg-[#141C12]/75" accent="rose" onClick={() => openModule("ARF", "rose", MODULE_DATA.ARF)}>
                            <MatrixAuditLog />
                        </GlassCard>
                    </div>
                </motion.div>
            </HorizontalPanel>

            {/* 8. PLATFORM FOUNDATION (MAMA PINA'S CORE) */}
            <HorizontalPanel className="px-6 md:px-12 lg:px-24 overflow-hidden relative">
                {/* Warm Center Pulse */}
                <div className="absolute inset-0 z-0 bg-[radial-gradient(circle_at_center,rgba(229,137,2,0.1),transparent_65%)]" />

                <motion.div
                    initial={{ opacity: 0, scale: 1.06 }}
                    whileInView={{ opacity: 1, scale: 1 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.9 }}
                    className="w-full max-w-7xl mx-auto flex flex-col items-center justify-center space-y-16 relative z-10 pt-24 lg:pt-32"
                >
                    <div className="text-center space-y-6">
                        <Binary className="w-16 h-16 text-[#E58902] dark:text-[#FFA628] mx-auto mb-4" />
                        <h2 className="text-4xl sm:text-5xl md:text-[6rem] font-black uppercase tracking-tighter italic leading-none text-[#37532A] dark:text-[#FFFBF5]">
                            BUILT FOR <span className="text-[#E58902] dark:text-[#FFA628]">PRECISION</span>
                        </h2>
                        <p className="text-xl md:text-2xl font-mono text-[#339B00] dark:text-[#65C438] uppercase tracking-widest">
                            Fast Operations · Reliable Data · Full Traceability
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 w-full">
                        {[
                            { t: "FEFO & FIFO Control", d: "Automatic expiration-first handling for ingredients and finished goods, plus FIFO for packaging." },
                            { t: "Unified Workspace", d: "Production, warehousing, sales, and accounting stay synchronized in real time." },
                            { t: "Smart Analytics", d: "Instant visibility into batch yields, downtime, quality trends, and fulfillment." },
                            { t: "Reliable Records", d: "Immutable audit trails and structured approvals protect every operational transaction." }
                        ].map((eng, i) => (
                            <GlassCard key={i} className="p-8 group bg-white/75 dark:bg-[#141C12]/75 border-[#E58902]/15 hover:border-[#E58902]/40 transition-all" accent={i % 2 === 0 ? "amber" : "emerald"}>
                                <h4 className="text-lg font-black italic font-mono text-[#37532A] dark:text-[#FFFBF5] mb-4 group-hover:text-[#E58902] dark:group-hover:text-[#FFA628] transition-colors uppercase leading-tight">
                                    {eng.t}
                                </h4>
                                <p className="text-sm text-[#37532A]/70 dark:text-white/50 font-medium leading-relaxed">
                                    {eng.d}
                                </p>
                            </GlassCard>
                        ))}
                    </div>

                    <div className="p-8 rounded-3xl bg-white/80 dark:bg-[#141C12]/80 border border-[#E58902]/20 dark:border-white/10 backdrop-blur-3xl w-full max-w-2xl text-center shadow-sm">
                        <span className="block text-xs font-black uppercase tracking-[0.4em] text-[#339B00] dark:text-[#65C438] mb-4">Mama Pina&apos;s Standard</span>
                        <p className="text-[#37532A]/80 dark:text-white/65 italic text-lg leading-relaxed font-medium">
                            Designed for every team member—from the production floor to management—to keep daily
                            manufacturing smooth, accurate, and dependable.
                        </p>
                    </div>
                </motion.div>
            </HorizontalPanel>

        </HorizontalScrollContainer>

            {/* CTA SECTION */}
            <section className="relative py-32 px-6 border-t border-[#E58902]/15 dark:border-white/10 bg-[#FFFBF5] dark:bg-[#0C110B] overflow-hidden">
                <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-[#E58902]/12 blur-[150px] pointer-events-none" />
                <div className="absolute bottom-0 left-0 w-[420px] h-[420px] bg-[#339B00]/10 blur-[140px] pointer-events-none" />
                <div className="max-w-7xl mx-auto flex flex-col items-center text-center space-y-12 relative z-10">
                    <div className="relative h-24 w-24 rounded-full bg-white dark:bg-[#141C12] border-2 border-[#E58902]/35 ring-4 ring-[#339B00]/15 shadow-[0_12px_36px_-8px_rgba(229,137,2,0.35)] overflow-hidden hover:scale-105 transition-transform">
                        <Image src="/icon.png" alt="Mama Pina's Logo" fill sizes="96px" className="object-contain p-2" />
                    </div>
                    <div className="space-y-6">
                        <h3 className="text-4xl md:text-6xl font-black uppercase tracking-tighter italic text-[#37532A] dark:text-[#FFFBF5]">
                            Ready to Get <span className="text-[#E58902] dark:text-[#FFA628]">Started?</span>
                        </h3>
                        <p className="max-w-xl mx-auto text-[#37532A]/75 dark:text-white/55 text-xl font-medium">
                            Sign in to Mama Pina&apos;s Manufacturing workspace. <br />
                            Production · Inventory · Sales · Finance · Quality — all in one place.
                        </p>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-6">
                        <Button asChild className="rounded-full h-14 px-10 bg-[#E58902] hover:bg-[#C97600] text-white font-black uppercase tracking-widest text-sm shadow-[0_10px_30px_-5px_rgba(229,137,2,0.5)]">
                            <Link href="/login">Sign In to Workspace</Link>
                        </Button>
                        <Button asChild variant="outline" className="rounded-full h-14 px-10 border-[#37532A]/20 dark:border-white/15 hover:bg-[#E58902]/10 hover:border-[#E58902]/40 font-black uppercase tracking-widest text-sm text-[#37532A] dark:text-[#FFFBF5] transition-colors">
                            <Link href="/about">About Mama Pina&apos;s</Link>
                        </Button>
                    </div>
                </div>
            </section>
        </div>
    )
}

