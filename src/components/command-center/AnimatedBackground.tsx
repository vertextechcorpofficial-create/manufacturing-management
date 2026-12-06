"use client"

import * as React from "react"
import { motion } from "framer-motion"
import { cn } from "@/lib/utils"

export function AnimatedBackground({ className }: { className?: string }) {
    return (
        <div className={cn("fixed inset-0 -z-10 overflow-hidden pointer-events-none", className)}>
            {/* Base Layer */}
            <div className="absolute inset-0 bg-[#FFFBF5] dark:bg-[#0C110B] transition-colors duration-1000" />
            <div className="absolute inset-0 bg-[#E58902]/[0.03] dark:bg-transparent" />
            <div className="absolute inset-0 bg-[#339B00]/[0.02] dark:bg-transparent" />
            
            {/* Animated Mesh Blobs - Mama Pina's Warm Amber & Leaf Green Palette */}
            <div className="absolute inset-0 z-0">
                {/* Soft Forest Anchor Blob */}
                <motion.div
                    animate={{ x: [0, 80, 0], y: [0, 40, 0], opacity: [0.03, 0.06, 0.03] }}
                    transition={{ duration: 20, repeat: Infinity, ease: "easeInOut" }}
                    className="absolute top-1/3 left-1/3 w-[40%] h-[40%] bg-[#37532A]/12 dark:bg-[#37532A]/20 blur-[160px] rounded-full"
                />

                {/* Marigold Amber Blob */}
                <motion.div
                    animate={{ x: [0, 150, -80, 0], y: [0, -80, 150, 0], scale: [1, 1.3, 0.8, 1] }}
                    transition={{ duration: 15, repeat: Infinity, ease: "linear" }}
                    className="absolute top-[-10%] left-[-10%] w-[60%] h-[60%] bg-[#E58902]/16 dark:bg-[#E58902]/22 blur-[130px] rounded-full"
                />

                {/* Fresh Leaf Green Blob */}
                <motion.div
                    animate={{ x: [0, -150, 80, 0], y: [0, 150, -80, 0], scale: [1, 0.8, 1.3, 1] }}
                    transition={{ duration: 18, repeat: Infinity, ease: "linear" }}
                    className="absolute bottom-[-10%] right-[-10%] w-[70%] h-[70%] bg-[#339B00]/12 dark:bg-[#339B00]/18 blur-[140px] rounded-full"
                />

                {/* Golden Honey Blob */}
                <motion.div
                    animate={{ x: [-100, 100, -100], y: [50, -50, 50], opacity: [0.06, 0.14, 0.06] }}
                    transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
                    className="absolute top-[10%] right-[10%] w-[50%] h-[50%] bg-[#FFA628]/20 dark:bg-[#FFA628]/14 blur-[140px] rounded-full"
                />

                {/* Deep Amber Accent Blob */}
                <motion.div
                    animate={{ x: [80, -80, 80], y: [-40, 40, -40], opacity: [0.04, 0.1, 0.04] }}
                    transition={{ duration: 14, repeat: Infinity, ease: "easeInOut" }}
                    className="absolute bottom-[20%] left-[5%] w-[45%] h-[45%] bg-[#E58902]/12 dark:bg-[#339B00]/14 blur-[120px] rounded-full"
                />
            </div>

            {/* Subtle Geometric Grid Layer */}
            <svg className="absolute inset-0 w-full h-full opacity-[0.3] dark:opacity-[0.45]" xmlns="http://www.w3.org/2000/svg">
                <defs>
                    <pattern id="technical-grid" width="100" height="100" patternUnits="userSpaceOnUse">
                        <path d="M 100 0 L 0 0 0 100" fill="none" stroke="currentColor" strokeWidth="1" className="text-[#37532A]/12 dark:text-[#E58902]/12" />
                        <circle cx="0" cy="0" r="1.5" className="fill-[#E58902]/30 dark:fill-[#FFA628]/25" />
                    </pattern>
                    <linearGradient id="mesh-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#E58902" stopOpacity="0.45" />
                        <stop offset="50%" stopColor="#FFA628" stopOpacity="0.35" />
                        <stop offset="100%" stopColor="#339B00" stopOpacity="0.4" />
                    </linearGradient>
                </defs>
                <rect width="100%" height="100%" fill="url(#technical-grid)" />
                
                {/* Subtle Geometric Rings */}
                <motion.circle 
                    cx="85%" cy="15%" r="120" 
                    fill="none" stroke="currentColor" strokeWidth="0.8" strokeDasharray="4 8"
                    className="text-[#E58902]/20 dark:text-[#FFA628]/15"
                    animate={{ rotate: 360 }}
                    transition={{ duration: 60, repeat: Infinity, ease: "linear" }}
                />
                <motion.circle 
                    cx="15%" cy="85%" r="180" 
                    fill="none" stroke="currentColor" strokeWidth="0.8" strokeDasharray="20 40"
                    className="text-[#339B00]/15 dark:text-[#65C438]/12"
                    animate={{ rotate: -360 }}
                    transition={{ duration: 80, repeat: Infinity, ease: "linear" }}
                />

                {/* Subtle Sweeping Accent Line */}
                <motion.line
                    x1="0" y1="0" x2="100%" y2="0"
                    stroke="url(#mesh-grad)"
                    strokeWidth="1.5"
                    strokeDasharray="200, 1000"
                    animate={{ y: ["0%", "100%", "0%"] }}
                    transition={{ duration: 10, repeat: Infinity, ease: "linear" }}
                />
            </svg>

            {/* Floating Warm Glass Shards (Depth) */}
            <div className="absolute inset-0">
                {[...Array(5)].map((_, i) => (
                    <motion.div
                        key={i}
                        animate={{
                            y: [0, -40, 0],
                            x: [0, 20, 0],
                            opacity: [0.025, 0.06, 0.025],
                            rotate: [0, 10, 0]
                        }}
                        transition={{
                            duration: 10 + i * 2,
                            repeat: Infinity,
                            delay: i * 3,
                            ease: "easeInOut"
                        }}
                        className="absolute w-32 h-64 bg-white/30 dark:bg-white/5 backdrop-blur-md rounded-2xl border border-[#E58902]/15 dark:border-white/5"
                        style={{
                            top: `${20 + i * 15}%`,
                            left: `${10 + (i * 20) % 80}%`,
                            transform: `rotate(${i * 45}deg)`
                        }}
                    />
                ))}
            </div>

            {/* Grain/Texture Overlay */}
            <div
                className="absolute inset-0 opacity-[0.04] dark:opacity-[0.07] pointer-events-none mix-blend-overlay"
                style={{
                    backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`
                }}
            />
        </div>
    )
}
