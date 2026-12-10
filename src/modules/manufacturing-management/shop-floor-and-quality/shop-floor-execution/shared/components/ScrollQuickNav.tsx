"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, ArrowUp } from "lucide-react";

const SCROLL_CONTAINER_ID = "terminal-scroll-container";

export function ScrollQuickNav() {
    const [canScroll, setCanScroll] = useState(false);
    const [atTop, setAtTop] = useState(true);
    const [atBottom, setAtBottom] = useState(false);

    const getScrollTarget = useCallback((): HTMLElement | null => {
        if (typeof document === "undefined") return null;
        return document.getElementById(SCROLL_CONTAINER_ID);
    }, []);

    const updateScrollState = useCallback(() => {
        const el = getScrollTarget();
        if (el && el.scrollHeight > el.clientHeight + 220) {
            setCanScroll(true);
            setAtTop(el.scrollTop < 80);
            setAtBottom(el.scrollTop + el.clientHeight >= el.scrollHeight - 80);
            return;
        }
        if (typeof window !== "undefined") {
            const doc = document.documentElement;
            const scrollable = doc.scrollHeight > window.innerHeight + 220;
            setCanScroll(scrollable);
            setAtTop(window.scrollY < 80);
            setAtBottom(window.scrollY + window.innerHeight >= doc.scrollHeight - 80);
        }
    }, [getScrollTarget]);

    useEffect(() => {
        const el = getScrollTarget();
        const raf = requestAnimationFrame(updateScrollState);

        const onScroll = () => updateScrollState();
        const onResize = () => updateScrollState();

        el?.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onResize, { passive: true });

        const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateScrollState) : null;
        if (el && observer) {
            observer.observe(el);
            if (el.firstElementChild) observer.observe(el.firstElementChild);
        }

        return () => {
            cancelAnimationFrame(raf);
            el?.removeEventListener("scroll", onScroll);
            window.removeEventListener("scroll", onScroll);
            window.removeEventListener("resize", onResize);
            observer?.disconnect();
        };
    }, [getScrollTarget, updateScrollState]);

    const scrollToEdge = (edge: "top" | "bottom") => {
        const el = getScrollTarget();
        if (el && el.scrollHeight > el.clientHeight + 40) {
            el.scrollTo({
                top: edge === "top" ? 0 : el.scrollHeight,
                behavior: "smooth",
            });
            return;
        }
        window.scrollTo({
            top: edge === "top" ? 0 : document.documentElement.scrollHeight,
            behavior: "smooth",
        });
    };

    return (
        <AnimatePresence>
            {canScroll ? (
                <motion.div
                    initial={{ opacity: 0, y: 14, scale: 0.94 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 14, scale: 0.94 }}
                    transition={{ duration: 0.18 }}
                    aria-label="Quick page navigation"
                    className="fixed bottom-5 right-5 z-40 flex flex-col gap-1.5 rounded-2xl border border-border/80 bg-card/95 p-1.5 shadow-lg backdrop-blur-sm"
                >
                    <button
                        type="button"
                        onClick={() => scrollToEdge("top")}
                        disabled={atTop}
                        aria-label="Back to top"
                        title="Back to top"
                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
                    >
                        <ArrowUp className="h-4 w-4" aria-hidden="true" />
                        <span>Top</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => scrollToEdge("bottom")}
                        disabled={atBottom}
                        aria-label="Jump to bottom"
                        title="Jump to bottom"
                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
                    >
                        <ArrowDown className="h-4 w-4" aria-hidden="true" />
                        <span>Bottom</span>
                    </button>
                </motion.div>
            ) : null}
        </AnimatePresence>
    );
}
