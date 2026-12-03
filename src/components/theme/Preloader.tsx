"use client"

import React, { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { usePathname } from 'next/navigation'
import Image from 'next/image'

export function Preloader() {
    const [isLoading, setIsLoading] = useState(() => {
        if (typeof window === "undefined") return true
        try {
            if (sessionStorage.getItem("skip_preloader_once") === "1") {
                sessionStorage.removeItem("skip_preloader_once")
                return false
            }
        } catch {
            // Ignore storage errors if disabled
        }
        return true
    })
    const pathname = usePathname()

    const [prevPathname, setPrevPathname] = useState(pathname)

    if (pathname !== prevPathname) {
        setPrevPathname(pathname)
        setIsLoading(true)
    }

    useEffect(() => {
        if (!isLoading) return
        const timer = setTimeout(() => {
            setIsLoading(false)
        }, 2400) // Loader stays up to let resources load and bar fill
        return () => clearTimeout(timer)
    }, [pathname, isLoading])

    return (
        <AnimatePresence>
            {isLoading && (
                <motion.div
                    key="preloader"
                    initial={{ opacity: 1 }}
                    exit={{ opacity: 0, scale: 1.1, filter: "blur(10px)" }}
                    transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
                    className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#FFFBF5] dark:bg-[#0C110B] overflow-hidden"
                >
                    {/* Background Warm Amber & Leaf Green Glow */}
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[780px] h-[780px] bg-[#E58902]/12 dark:bg-[#E58902]/15 blur-[150px] rounded-full pointer-events-none" />
                    <div className="absolute top-[56%] left-[54%] -translate-x-1/2 -translate-y-1/2 w-[520px] h-[520px] bg-[#339B00]/10 dark:bg-[#339B00]/12 blur-[140px] rounded-full pointer-events-none" />

                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 1, ease: "easeOut" }}
                        className="relative z-10 flex flex-col items-center"
                    >
                        {/* Mama Pina's Logo Wrapper */}
                        <div className="relative w-32 h-32 md:w-40 md:h-40 mb-7 rounded-full overflow-hidden p-3 bg-white/85 dark:bg-[#141C12]/85 border-2 border-[#E58902]/25 dark:border-[#E58902]/35 shadow-[0_20px_50px_-15px_rgba(229,137,2,0.3)] backdrop-blur-xl ring-4 ring-[#339B00]/10">
                            <Image
                                src="/icon.png"
                                alt="Mama Pina's Logo"
                                fill
                                sizes="160px"
                                className="object-contain p-2.5 drop-shadow-[0_6px_14px_rgba(55,83,42,0.2)]"
                                priority
                            />
                            {/* Sweeping Golden Flare */}
                            <motion.div
                                animate={{ x: ["-150%", "250%"] }}
                                transition={{ duration: 2, repeat: Infinity, ease: "easeInOut", repeatDelay: 0.5 }}
                                className="absolute inset-0 z-20 w-1/3 bg-gradient-to-r from-transparent via-[#FFA628]/25 dark:via-[#FFA628]/15 to-transparent skew-x-[-20deg]"
                            />
                        </div>

                        {/* Title Text */}
                        <motion.div
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.3, duration: 0.8 }}
                            className="text-center"
                        >
                            <h1 className="text-2xl md:text-3xl font-black uppercase tracking-tighter italic text-[#37532A] dark:text-[#FFFBF5]">
                                Mama <span className="text-[#E58902]">Pina&apos;s</span>
                            </h1>
                            <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.35em] text-[#339B00] dark:text-[#65C438]">
                                Manufacturing
                            </p>
                        </motion.div>

                        {/* Progress Bar Container */}
                        <div className="mt-9 relative w-64 h-1.5 bg-[#37532A]/10 dark:bg-white/10 rounded-full overflow-hidden border border-[#E58902]/15 dark:border-white/10">
                            <motion.div
                                initial={{ width: "0%" }}
                                animate={{ width: "100%" }}
                                transition={{ duration: 2.2, ease: [0.22, 1, 0.36, 1] }}
                                className="absolute left-0 top-0 h-full bg-linear-to-r from-[#E58902] via-[#FFA628] to-[#339B00] shadow-[0_0_12px_rgba(229,137,2,0.45)]"
                            />
                        </div>

                        {/* Status Label */}
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ delay: 0.5 }}
                            className="mt-4 flex gap-1.5 text-[10px] font-mono text-[#37532A]/65 dark:text-[#FFFBF5]/45 uppercase tracking-widest font-bold"
                        >
                            <span>Preparing your workspace</span>
                            <motion.span
                                animate={{ opacity: [1, 0, 1] }}
                                transition={{ duration: 1, repeat: Infinity }}
                            >
                                ...
                            </motion.span>
                        </motion.div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    )
}
