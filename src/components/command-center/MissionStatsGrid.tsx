"use client"

import * as React from "react"
// import { motion } from "framer-motion"
import { GlassCard } from "./GlassCard"
import { Sparkline } from "./Sparkline"
import { Factory, ShieldCheck, Target, Truck } from "lucide-react"

const STATS = [
    {
        label: "Batch Traceability",
        value: "100%",
        change: "+2.4%",
        icon: Factory,
        accent: "amber" as const,
        data: [78, 82, 85, 88, 91, 93, 96, 98, 99, 100]
    },
    {
        label: "Quality Compliance",
        value: "99.8%",
        change: "+0.3%",
        icon: ShieldCheck,
        accent: "emerald" as const,
        data: [90, 92, 91, 95, 94, 98, 97, 99, 99, 100]
    },
    {
        label: "Inventory Accuracy",
        value: "97.4%",
        change: "+1.2%",
        icon: Target,
        accent: "amber" as const,
        data: [80, 82, 85, 83, 88, 90, 91, 94, 96, 97]
    },
    {
        label: "On-Time Fulfillment",
        value: "98.6%",
        change: "+1.8%",
        icon: Truck,
        accent: "emerald" as const,
        data: [84, 86, 88, 89, 92, 94, 95, 96, 98, 99]
    }
]

export function MissionStatsGrid() {
    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {STATS.map((stat, i) => (
                <GlassCard 
                    key={stat.label} 
                    accent={stat.accent} 
                    className="p-5 bg-white/75 dark:bg-[#141C12]/75 border-[#E58902]/15 dark:border-white/10"
                    transition={{ delay: i * 0.1, duration: 0.5, ease: "easeOut" }}
                >
                    <div className="space-y-4">
                        <div className="flex items-start justify-between">
                            <div className="p-2 rounded-xl bg-[#E58902]/10 dark:bg-white/5 border border-[#E58902]/20 dark:border-white/10">
                                <stat.icon className={stat.accent === "amber" ? "w-5 h-5 text-[#C97600] dark:text-[#FFA628]" : "w-5 h-5 text-[#2B7A0B] dark:text-[#65C438]"} />
                            </div>
                            <div className="text-right">
                                <p className="text-[10px] font-mono font-bold text-[#37532A]/65 dark:text-white/45 uppercase tracking-widest">{stat.label}</p>
                                <p className="text-2xl font-mono font-black text-[#37532A] dark:text-[#FFFBF5] tracking-tighter">{stat.value}</p>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <Sparkline data={stat.data} accent={stat.accent} />
                            <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-tighter">
                                <span className="font-bold text-[#2B7A0B] dark:text-[#65C438]">
                                    {stat.change} vs last month
                                </span>
                                <span className="text-[#37532A]/45 dark:text-white/30">Live Status</span>
                            </div>
                        </div>
                    </div>
                </GlassCard>
            ))}
        </div>
    )
}
