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

    const showTop = canScroll && !atTop;
    const showBottom = canScroll && !atBottom;

    return (
        <div
            aria-label="Quick page navigation"
            className="pointer-events-none fixed bottom-5 right-5 z-40 flex flex-col items-center gap-2.5"
        >
            <div className="h-11 w-11">
                <AnimatePresence>
                    {showTop ? (
                        <motion.button
                            key="scroll-top"
                            type="button"
                            initial={{ opacity: 0, scale: 0.85, y: 6 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.85, y: 6 }}
                            transition={{ duration: 0.2, ease: "easeOut" }}
                            onClick={() => scrollToEdge("top")}
                            aria-label="Back to top"
                            title="Back to top"
                            className="pointer-events-auto inline-flex h-11 w-11 items-center justify-center rounded-full border border-border/80 bg-card/95 text-foreground shadow-lg backdrop-blur-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                        >
                            <ArrowUp className="h-4 w-4" aria-hidden="true" />
                        </motion.button>
                    ) : null}
                </AnimatePresence>
            </div>
            <div className="h-11 w-11">
                <AnimatePresence>
                    {showBottom ? (
                        <motion.button
                            key="scroll-bottom"
                            type="button"
                            initial={{ opacity: 0, scale: 0.85, y: -6 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.85, y: -6 }}
                            transition={{ duration: 0.2, ease: "easeOut" }}
                            onClick={() => scrollToEdge("bottom")}
                            aria-label="Jump to bottom"
                            title="Jump to bottom"
                            className="pointer-events-auto inline-flex h-11 w-11 items-center justify-center rounded-full border border-border/80 bg-card/95 text-foreground shadow-lg backdrop-blur-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                        >
                            <ArrowDown className="h-4 w-4" aria-hidden="true" />
                        </motion.button>
                    ) : null}
                </AnimatePresence>
            </div>
        </div>
    );
}
