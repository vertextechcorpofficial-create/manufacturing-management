"use client";

import React from "react";
import { Camera, FileVideo, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isEvidenceVideo } from "../labels";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const MAX_TOTAL_BYTES = 100 * 1024 * 1024;
const ALLOWED_MIME = new Set([
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "video/mp4",
    "video/webm",
    "video/quicktime",
]);

interface EvidenceCaptureInputProps {
    files: File[];
    onChange: (files: File[]) => void;
    multiple?: boolean;
    maxFiles?: number;
    label?: string;
    helperText?: string;
    required?: boolean;
    hasError?: boolean;
    disabled?: boolean;
}

export function EvidenceCaptureInput({
    files,
    onChange,
    multiple = true,
    maxFiles = 10,
    label = "Photos or Videos",
    helperText = "Images (PNG, JPG, WEBP up to 5 MB) or videos (MP4, WEBM, MOV up to 100 MB).",
    required = false,
    hasError = false,
    disabled = false,
}: EvidenceCaptureInputProps) {
    const handleFileList = (incoming: FileList | null) => {
        if (!incoming || incoming.length === 0) return;
        const selected = Array.from(incoming);
        const valid: File[] = [];

        for (const file of selected) {
            const typeLower = file.type.toLowerCase();
            const isVideo = isEvidenceVideo(file.type, file.name);
            if (typeLower && !ALLOWED_MIME.has(typeLower) && !isVideo) {
                toast.error(`"${file.name}" is not a supported image or video file.`);
                continue;
            }
            const limit = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
            if (file.size > limit) {
                toast.error(`"${file.name}" exceeds the ${isVideo ? "100 MB video" : "5 MB image"} limit.`);
                continue;
            }
            valid.push(file);
        }

        if (valid.length === 0) return;
        const combined = multiple ? [...files, ...valid].slice(0, maxFiles) : [valid[0]];
        const totalBytes = combined.reduce((sum, f) => sum + f.size, 0);
        if (totalBytes > MAX_TOTAL_BYTES) {
            toast.error("Total attachment size cannot exceed 100 MB.");
            return;
        }
        onChange(combined);
    };

    const removeAt = (index: number) => {
        onChange(files.filter((_, i) => i !== index));
    };

    return (
        <div
            className={cn(
                "space-y-3 rounded-xl border p-3.5 transition-colors",
                hasError
                    ? "border-destructive bg-destructive/[0.03] ring-2 ring-destructive/20"
                    : "border-border/80 bg-muted/20"
            )}
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <p className="text-sm font-semibold text-foreground">
                        {label} {required ? <span className="text-destructive">*</span> : null}
                    </p>
                    <p className="text-xs text-muted-foreground">{helperText}</p>
                </div>
                <span className="rounded-full bg-background px-2.5 py-0.5 text-xs font-semibold text-muted-foreground border border-border">
                    {files.length} / {multiple ? maxFiles : 1} attached
                </span>
            </div>

            <div className="flex flex-wrap gap-2">
                <label
                    className={cn(
                        "relative inline-flex h-8 cursor-pointer items-center gap-1.5 overflow-hidden rounded-md border border-input bg-background px-3 text-xs font-semibold text-foreground shadow-2xs transition hover:bg-muted focus-within:ring-2 focus-within:ring-ring",
                        disabled && "pointer-events-none opacity-50"
                    )}
                >
                    <Camera className="h-4 w-4 text-primary" aria-hidden="true" />
                    <span>Take Photo</span>
                    <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        disabled={disabled}
                        onChange={(e) => {
                            handleFileList(e.target.files);
                            e.target.value = "";
                        }}
                        className="sr-only"
                    />
                </label>

                <label
                    className={cn(
                        "relative inline-flex h-8 cursor-pointer items-center gap-1.5 overflow-hidden rounded-md border border-input bg-background px-3 text-xs font-semibold text-foreground shadow-2xs transition hover:bg-muted focus-within:ring-2 focus-within:ring-ring",
                        disabled && "pointer-events-none opacity-50"
                    )}
                >
                    <FileVideo className="h-4 w-4 text-primary" aria-hidden="true" />
                    <span>Record Video</span>
                    <input
                        type="file"
                        accept="video/*"
                        capture="environment"
                        disabled={disabled}
                        onChange={(e) => {
                            handleFileList(e.target.files);
                            e.target.value = "";
                        }}
                        className="sr-only"
                    />
                </label>

                <label
                    className={cn(
                        "relative inline-flex h-8 cursor-pointer items-center gap-1.5 overflow-hidden rounded-md border border-input bg-background px-3 text-xs font-semibold text-foreground shadow-2xs transition hover:bg-muted focus-within:ring-2 focus-within:ring-ring",
                        disabled && "pointer-events-none opacity-50"
                    )}
                >
                    <Upload className="h-4 w-4 text-primary" aria-hidden="true" />
                    <span>Choose File{multiple ? "s" : ""}</span>
                    <input
                        type="file"
                        multiple={multiple}
                        accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime"
                        disabled={disabled}
                        onChange={(e) => {
                            handleFileList(e.target.files);
                            e.target.value = "";
                        }}
                        className="sr-only"
                    />
                </label>
            </div>

            {files.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {files.map((file, idx) => (
                        <div
                            key={`${file.name}-${file.size}-${idx}`}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs"
                        >
                            <div className="min-w-0 flex-1">
                                <p className="truncate font-semibold text-foreground">{file.name}</p>
                                <p className="text-[11px] text-muted-foreground">
                                    {(file.size / (1024 * 1024)).toFixed(2)} MB
                                </p>
                            </div>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={disabled}
                                onClick={() => removeAt(idx)}
                                aria-label={`Remove ${file.name}`}
                                className="min-h-10 min-w-10 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </Button>
                        </div>
                    ))}
                </div>
            ) : null}
        </div>
    );
}
