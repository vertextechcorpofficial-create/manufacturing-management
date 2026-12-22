"use client";

import React from "react";
import { motion } from "framer-motion";
import { Inbox } from "lucide-react";

export function ListRevealContainer({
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
            transition={{ duration: 0.18, delay: Math.min(index * 0.02, 0.2), ease: "easeOut" }}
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
            initial={{ opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 px-6 py-12 text-center"
        >
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Inbox className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-foreground">{title}</p>
            <p className="mt-1 max-w-md text-xs text-muted-foreground">{description}</p>
            {action ? <div className="mt-4">{action}</div> : null}
        </motion.div>
    );
}

export function ModalContentReveal({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
        >
            {children}
        </motion.div>
    );
}
