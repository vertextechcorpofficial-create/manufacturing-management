"use client";

import React from "react";
import { motion } from "framer-motion";
import { Inbox } from "lucide-react";

export function TabPanelMotion({
    tabKey,
    children,
}: {
    tabKey: string;
    children: React.ReactNode;
}) {
    return (
        <motion.div
            key={tabKey}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
        >
            {children}
        </motion.div>
    );
}

export function ListRevealItem({
    index,
    children,
    className,
}: {
    index: number;
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, delay: Math.min(index * 0.025, 0.25), ease: "easeOut" }}
            className={className}
        >
            {children}
        </motion.div>
    );
}

export function AnimatedEmptyState({
    title,
    description,
    action,
}: {
    title: string;
    description: string;
    action?: React.ReactNode;
}) {
    return (
        <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 px-6 py-12 text-center"
        >
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Inbox className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-foreground">{title}</p>
            <p className="mt-1 max-w-md text-xs text-muted-foreground">{description}</p>
            {action ? <div className="mt-4">{action}</div> : null}
        </motion.div>
    );
}
