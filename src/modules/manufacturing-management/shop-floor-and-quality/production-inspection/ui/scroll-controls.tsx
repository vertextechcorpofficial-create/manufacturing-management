"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, ArrowUp } from "lucide-react";

interface ScrollControlsProps {
    anchorRef: React.RefObject<HTMLDivElement | null>;
}

export const ScrollControls: React.FC<ScrollControlsProps> = ({ anchorRef }) => {
    const [showTop, setShowTop] = useState(false);
    const [showBottom, setShowBottom] = useState(false);

    const resolveScroller = useCallback((): HTMLElement | null => {
        return (anchorRef.current?.closest("main") as HTMLElement | null) ?? null;
    }, [anchorRef]);

    useEffect(() => {
        const scroller = resolveScroller();

        const update = () => {
            if (scroller) {
                const { scrollTop, scrollHeight, clientHeight } = scroller;
                const scrollable = scrollHeight - clientHeight > 320;
                setShowTop(scrollable && scrollTop > 220);
                setShowBottom(scrollable && scrollHeight - (scrollTop + clientHeight) > 220);
            } else {
                const scrollTop = window.scrollY;
                const scrollHeight = document.documentElement.scrollHeight;
                const clientHeight = window.innerHeight;
                const scrollable = scrollHeight - clientHeight > 320;
                setShowTop(scrollable && scrollTop > 220);
                setShowBottom(scrollable && scrollHeight - (scrollTop + clientHeight) > 220);
            }
        };

        update();
        const observer = new ResizeObserver(update);
        if (anchorRef.current) observer.observe(anchorRef.current);
        if (scroller) {
            scroller.addEventListener("scroll", update, { passive: true });
            window.addEventListener("resize", update, { passive: true });
            return () => {
                observer.disconnect();
                scroller.removeEventListener("scroll", update);
                window.removeEventListener("resize", update);
            };
        }
        window.addEventListener("scroll", update, { passive: true });
        window.addEventListener("resize", update, { passive: true });
        return () => {
            observer.disconnect();
            window.removeEventListener("scroll", update);
            window.removeEventListener("resize", update);
        };
    }, [anchorRef, resolveScroller]);

    const scrollToTop = () => {
        const scroller = resolveScroller();
        if (scroller) {
            scroller.scrollTo({ top: 0, behavior: "smooth" });
        } else {
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    };

    const scrollToBottom = () => {
        const scroller = resolveScroller();
        if (scroller) {
            scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" });
        } else {
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });
        }
    };

    const visible = showTop || showBottom;

    return (
        <AnimatePresence>
            {visible && (
                <motion.div
                    initial={{ opacity: 0, y: 14, scale: 0.94 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 14, scale: 0.94 }}
                    transition={{ duration: 0.18 }}
                    className="fixed bottom-5 right-5 z-40 flex items-center gap-1.5 rounded-full border bg-card/95 p-1.5 shadow-lg backdrop-blur-xs"
                >
                    {showTop && (
                        <button
                            type="button"
                            onClick={scrollToTop}
                            aria-label="Back to top"
                            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted transition cursor-pointer"
                        >
                            <ArrowUp className="h-3.5 w-3.5" />
                            Top
                        </button>
                    )}
                    {showBottom && (
                        <button
                            type="button"
                            onClick={scrollToBottom}
                            aria-label="Jump to bottom"
                            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted transition cursor-pointer"
                        >
                            <ArrowDown className="h-3.5 w-3.5" />
                            Bottom
                        </button>
                    )}
                </motion.div>
            )}
        </AnimatePresence>
    );
};
