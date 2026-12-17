"use client";

import React, { useEffect } from "react";
import { X } from "lucide-react";
import { mediaFileUrl } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.helpers";
import type { TicketMedia } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";

interface MediaLightboxProps {
    item: TicketMedia | null;
    onClose: () => void;
}

export function MediaLightbox({ item, onClose }: MediaLightboxProps) {
    useEffect(() => {
        if (!item) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [item, onClose]);

    if (!item) return null;
    const src = mediaFileUrl(item.directusFileId);

    return (
        <div
            className="fixed inset-0 z-[80] flex flex-col items-center justify-center bg-black/85 p-4"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <button
                type="button"
                onClick={onClose}
                aria-label="Close media viewer"
                className="absolute right-5 top-4 rounded-full bg-white/10 p-2 text-white transition hover:bg-white/20"
            >
                <X className="h-5 w-5" />
            </button>
            <div className="flex max-h-[80vh] max-w-4xl items-center justify-center">
                {item.mediaType === "video" ? (
                    <video
                        src={src}
                        controls
                        autoPlay
                        className="max-h-[75vh] max-w-full rounded-lg"
                    />
                ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={src}
                        alt={item.fileName}
                        className="max-h-[75vh] max-w-full rounded-lg object-contain"
                    />
                )}
            </div>
            <div className="mt-3 text-center text-sm text-white/80">{item.fileName}</div>
        </div>
    );
}
