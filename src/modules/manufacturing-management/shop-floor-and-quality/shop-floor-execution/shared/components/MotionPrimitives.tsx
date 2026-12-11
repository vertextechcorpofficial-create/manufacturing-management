"use client";

import React, { useEffect } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";

export function TerminalMotionRoot({ children }: { children: React.ReactNode }) {
    useEffect(() => {
        const inset = document.querySelector<HTMLElement>('[data-slot="sidebar-inset"]');
        if (!inset) return;

        const resetInsetScroll = () => {
            if (inset.scrollTop !== 0) inset.scrollTop = 0;
            if (inset.scrollLeft !== 0) inset.scrollLeft = 0;
        };

        resetInsetScroll();
        inset.addEventListener("scroll", resetInsetScroll, { passive: true });
        return () => {
            inset.removeEventListener("scroll", resetInsetScroll);
        };
    }, []);

    return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

export function MotionCollapsible({
    open,
    children,
    className = "",
}: {
    open: boolean;
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <AnimatePresence initial={false}>
            {open ? (
                <motion.div
                    key="collapsible-body"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className={`overflow-hidden ${className}`}
                >
                    {children}
                </motion.div>
            ) : null}
        </AnimatePresence>
    );
}

export function MotionTabPanel({
    tabKey,
    children,
    className = "",
}: {
    tabKey: string;
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <AnimatePresence mode="wait" initial={false}>
            <motion.div
                key={tabKey}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className={className}
            >
                {children}
            </motion.div>
        </AnimatePresence>
    );
}

export function MotionList({
    children,
    className = "",
}: {
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <motion.div
            initial="hidden"
            animate="visible"
            variants={{
                hidden: {},
                visible: { transition: { staggerChildren: 0.035 } },
            }}
            className={className}
        >
            {children}
        </motion.div>
    );
}

export function MotionListItem({
    children,
    className = "",
}: {
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <motion.div
            variants={{
                hidden: { opacity: 0, y: -6 },
                visible: { opacity: 1, y: 0, transition: { duration: 0.18, ease: [0.22, 1, 0.36, 1] } },
            }}
            className={className}
        >
            {children}
        </motion.div>
    );
}

export function MotionEmptyState({
    icon,
    title,
    description,
    action,
}: {
    icon?: React.ReactNode;
    title: string;
    description?: string;
    action?: React.ReactNode;
}) {
    return (
        <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.2 }}
            className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/20 px-6 py-12 text-center"
        >
            {icon ? <div className="mb-3 text-muted-foreground/70">{icon}</div> : null}
            <p className="text-sm font-semibold text-foreground">{title}</p>
            {description ? <p className="mt-1 max-w-md text-xs text-muted-foreground">{description}</p> : null}
            {action ? <div className="mt-4">{action}</div> : null}
        </motion.div>
    );
}
