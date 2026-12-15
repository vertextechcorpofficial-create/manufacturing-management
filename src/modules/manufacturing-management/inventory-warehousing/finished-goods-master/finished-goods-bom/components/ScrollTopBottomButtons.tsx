"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowUp, ArrowDown } from "lucide-react";

interface ScrollTopBottomButtonsProps {
    /** Ref to an element inside the scrollable container (e.g., module root div). */
    containerRef: React.RefObject<HTMLElement | null>;
    /** Minimum distance in px from top/bottom before showing the corresponding button. */
    threshold?: number;
}

function findScrollableAncestor(el: HTMLElement | null): HTMLElement | null {
    let curr = el?.parentElement ?? null;
    while (curr) {
        const style = window.getComputedStyle(curr);
        const overflowY = style.overflowY;
        if ((overflowY === "auto" || overflowY === "scroll") && curr.scrollHeight >= curr.clientHeight) {
            return curr;
        }
        curr = curr.parentElement;
    }
    return null;
}

/**
 * Floating icon-only Go-to-Top / Go-to-Bottom buttons that appear dynamically
 * based on the current scroll position of the nearest scrollable page container.
 */
export const ScrollTopBottomButtons: React.FC<ScrollTopBottomButtonsProps> = ({
    containerRef,
    threshold = 120,
}) => {
    const [canScrollUp, setCanScrollUp] = useState(false);
    const [canScrollDown, setCanScrollDown] = useState(false);
    const scrollHostRef = useRef<HTMLElement | null>(null);

    const updateVisibility = useCallback(() => {
        const host = scrollHostRef.current ?? findScrollableAncestor(containerRef.current);
        scrollHostRef.current = host;

        if (host) {
            const { scrollTop, clientHeight, scrollHeight } = host;
            const hasOverflow = scrollHeight - clientHeight > threshold;
            setCanScrollUp(hasOverflow && scrollTop > threshold);
            setCanScrollDown(hasOverflow && scrollTop + clientHeight < scrollHeight - threshold);
            return;
        }

        const doc = document.documentElement;
        const scrollTop = window.scrollY || doc.scrollTop || 0;
        const clientHeight = window.innerHeight || doc.clientHeight;
        const scrollHeight = doc.scrollHeight;
        const hasOverflow = scrollHeight - clientHeight > threshold;
        setCanScrollUp(hasOverflow && scrollTop > threshold);
        setCanScrollDown(hasOverflow && scrollTop + clientHeight < scrollHeight - threshold);
    }, [containerRef, threshold]);

    useEffect(() => {
        const host = findScrollableAncestor(containerRef.current);
        scrollHostRef.current = host;

        const rafId = window.requestAnimationFrame(updateVisibility);
        const scrollTarget: EventTarget = host ?? window;
        scrollTarget.addEventListener("scroll", updateVisibility, { passive: true });
        window.addEventListener("resize", updateVisibility, { passive: true });

        let resizeObserver: ResizeObserver | null = null;
        if (typeof ResizeObserver !== "undefined" && containerRef.current) {
            resizeObserver = new ResizeObserver(updateVisibility);
            resizeObserver.observe(containerRef.current);
            if (host) resizeObserver.observe(host);
        }

        return () => {
            window.cancelAnimationFrame(rafId);
            scrollTarget.removeEventListener("scroll", updateVisibility);
            window.removeEventListener("resize", updateVisibility);
            resizeObserver?.disconnect();
        };
    }, [containerRef, updateVisibility]);

    const scrollToEdge = (direction: "top" | "bottom") => {
        const host = scrollHostRef.current ?? findScrollableAncestor(containerRef.current);
        if (host) {
            host.scrollTo({
                top: direction === "top" ? 0 : host.scrollHeight,
                behavior: "smooth",
            });
            return;
        }
        window.scrollTo({
            top: direction === "top" ? 0 : document.documentElement.scrollHeight,
            behavior: "smooth",
        });
    };

    if (!canScrollUp && !canScrollDown) {
        return null;
    }

    return (
        <div
            className="fixed bottom-6 right-6 z-40 flex flex-col gap-2"
            role="region"
            aria-label="Page scroll navigation"
        >
            <AnimatePresence>
                {canScrollUp && (
                    <motion.button
                        key="scroll-to-top"
                        type="button"
                        initial={{ opacity: 0, scale: 0.85, y: 6 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.85, y: 6 }}
                        transition={{ duration: 0.16 }}
                        onClick={() => scrollToEdge("top")}
                        title="Go to top"
                        aria-label="Go to top"
                        className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card/95 text-foreground shadow-lg backdrop-blur-xs hover:bg-primary hover:text-primary-foreground hover:border-primary transition-colors cursor-pointer"
                    >
                        <ArrowUp className="h-4 w-4" />
                    </motion.button>
                )}
                {canScrollDown && (
                    <motion.button
                        key="scroll-to-bottom"
                        type="button"
                        initial={{ opacity: 0, scale: 0.85, y: -6 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.85, y: -6 }}
                        transition={{ duration: 0.16 }}
                        onClick={() => scrollToEdge("bottom")}
                        title="Go to bottom"
                        aria-label="Go to bottom"
                        className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card/95 text-foreground shadow-lg backdrop-blur-xs hover:bg-primary hover:text-primary-foreground hover:border-primary transition-colors cursor-pointer"
                    >
                        <ArrowDown className="h-4 w-4" />
                    </motion.button>
                )}
            </AnimatePresence>
        </div>
    );
};
