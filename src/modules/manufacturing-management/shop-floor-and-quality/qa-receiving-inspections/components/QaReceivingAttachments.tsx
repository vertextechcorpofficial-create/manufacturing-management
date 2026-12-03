"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
    Paperclip,
    Upload,
    Trash2,
    FileText,
    Image as ImageIcon,
    Loader2,
    ExternalLink,
    AlertCircle,
    ChevronDown,
    ChevronUp,
    FileSpreadsheet,
    Camera,
    RefreshCw,
    X as CloseIcon
} from "lucide-react";
import type { QaReceivingAttachmentRecord } from "../types";
import {
    fetchQaReceivingAttachments,
    uploadQaReceivingAttachment,
    deleteQaReceivingAttachment
} from "../services/qa-api";
import { formatPhtTimestamp } from "@/modules/manufacturing-management/shared/pht-date";
import {
    QA_ATTACHMENT_ACCEPT,
    QA_ATTACHMENT_IMAGE_ACCEPT,
    QA_ATTACHMENT_MAX_FILES,
    validateQaAttachmentFile
} from "@/app/api/manufacturing/qa-receiving/_attachment-validation";
import {
    CAMERA_CHECKING_MESSAGE,
    CAMERA_GENERIC_FAILURE_MESSAGE,
    cameraCaptureErrorMessage,
    detectCameraAvailability,
    terminalCameraAvailability,
    type CameraAvailability
} from "../utils/camera-availability";

interface QaReceivingAttachmentsProps {
    purchaseOrderId: number;
    receivingHeaderId?: number | null;
    readOnly?: boolean;
    className?: string;
}

const MAX_ATTACHMENTS = QA_ATTACHMENT_MAX_FILES;

function formatFileSize(bytes: number | null | undefined): string {
    if (!bytes || bytes <= 0) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isImageMime(mime: string | null | undefined): boolean {
    if (!mime) return false;
    return mime.startsWith("image/");
}

function isSpreadsheetMime(mime: string | null | undefined, fileName: string): boolean {
    if (mime?.includes("spreadsheet") || mime?.includes("excel") || mime?.includes("csv")) return true;
    return /\.(xlsx?|csv)$/i.test(fileName);
}

export default function QaReceivingAttachments({
    purchaseOrderId,
    receivingHeaderId,
    readOnly = false,
    className
}: QaReceivingAttachmentsProps) {
    const [attachments, setAttachments] = useState<QaReceivingAttachmentRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [uploading, setUploading] = useState(false);
    const [deletingId, setDeletingId] = useState<number | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [isCollapsed, setIsCollapsed] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const photoInputRef = useRef<HTMLInputElement>(null);

    // Camera capture states
    const [cameraAvailability, setCameraAvailability] = useState<CameraAvailability | null>(null);
    const [cameraOpen, setCameraOpen] = useState(false);
    const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
    const [cameraStarting, setCameraStarting] = useState(false);
    const [cameraReady, setCameraReady] = useState(false);
    const [cameraError, setCameraError] = useState<string | null>(null);
    const [capturedPhoto, setCapturedPhoto] = useState<{ file: File; previewUrl: string } | null>(null);
    const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
    const videoRef = useRef<HTMLVideoElement>(null);
    const cameraStreamRef = useRef<MediaStream | null>(null);
    const capturedPreviewUrlRef = useRef<string | null>(null);

    const clearCapturedPhoto = useCallback(() => {
        if (capturedPreviewUrlRef.current) {
            URL.revokeObjectURL(capturedPreviewUrlRef.current);
            capturedPreviewUrlRef.current = null;
        }
        setCapturedPhoto(null);
    }, []);

    const stopCamera = useCallback(() => {
        cameraStreamRef.current?.getTracks().forEach(track => track.stop());
        cameraStreamRef.current = null;
        clearCapturedPhoto();
        setCameraStream(null);
        setCameraStarting(false);
        setCameraReady(false);
        setCameraError(null);
        setCameraOpen(false);
    }, [clearCapturedPhoto]);

    const attachStreamToVideo = useCallback((stream: MediaStream) => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        video.muted = true;
        const playPromise = video.play();
        if (playPromise !== undefined) {
            playPromise.then(() => {
                if (video.videoWidth > 0) setCameraReady(true);
            }).catch(() => {
                // Autoplay policy or video not ready; onLoadedMetadata will set cameraReady
            });
        }
    }, []);

    useEffect(() => {
        let cancelled = false;
        void detectCameraAvailability().then(result => {
            if (!cancelled) setCameraAvailability(result);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    const requestStream = async (preferredMode: "environment" | "user"): Promise<MediaStream> => {
        if (!navigator?.mediaDevices?.getUserMedia) {
            throw new Error("Camera API not supported in this browser.");
        }
        // Tier 1: Try requested facing mode
        try {
            return await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: preferredMode }, width: { ideal: 1920 }, height: { ideal: 1080 } },
                audio: false
            });
        } catch {
            // Tier 2: Try relaxed facing mode
            try {
                return await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: preferredMode },
                    audio: false
                });
            } catch {
                // Tier 3: Fall back to any available video stream (works on any webcam/laptop)
                return await navigator.mediaDevices.getUserMedia({
                    video: true,
                    audio: false
                });
            }
        }
    };

    const startCamera = async (targetFacing: "environment" | "user" = facingMode) => {
        if (readOnly || attachments.length >= MAX_ATTACHMENTS) return;
        if (!cameraAvailability?.available) return;

        setCameraError(null);
        setCameraReady(false);
        clearCapturedPhoto();

        // Stop any active stream first
        if (cameraStreamRef.current) {
            cameraStreamRef.current.getTracks().forEach(track => track.stop());
            cameraStreamRef.current = null;
            setCameraStream(null);
        }

        setCameraOpen(true);
        setCameraStarting(true);

        try {
            const stream = await requestStream(targetFacing);
            cameraStreamRef.current = stream;
            setCameraStream(stream);
            // In case video element is already mounted
            attachStreamToVideo(stream);
        } catch (err) {
            const terminal = terminalCameraAvailability(err);
            if (terminal) {
                // Camera cannot be used here: fall back to the image picker.
                setCameraAvailability(terminal);
                stopCamera();
                photoInputRef.current?.click();
            } else {
                // Keep the modal open so the failure is visible and retryable.
                setCameraError(cameraCaptureErrorMessage(err));
            }
        } finally {
            setCameraStarting(false);
        }
    };

    const handleTakePhoto = () => {
        if (cameraAvailability === null) return;
        if (cameraAvailability.available) {
            void startCamera();
            return;
        }
        photoInputRef.current?.click();
    };

    const toggleFacingMode = async () => {
        const nextMode = facingMode === "environment" ? "user" : "environment";
        setFacingMode(nextMode);
        await startCamera(nextMode);
    };

    useEffect(() => {
        if (cameraStream && cameraOpen) {
            attachStreamToVideo(cameraStream);
        }
    }, [cameraStream, cameraOpen, attachStreamToVideo]);

    useEffect(() => {
        return () => {
            cameraStreamRef.current?.getTracks().forEach(track => track.stop());
            if (capturedPreviewUrlRef.current) {
                URL.revokeObjectURL(capturedPreviewUrlRef.current);
                capturedPreviewUrlRef.current = null;
            }
        };
    }, []);

    const capturePhoto = () => {
        const video = videoRef.current;
        if (!video || (!cameraReady && video.videoWidth <= 0)) return;

        const width = video.videoWidth || 1280;
        const height = video.videoHeight || 720;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
            setCameraError("Failed to capture a snapshot from the camera.");
            return;
        }
        ctx.drawImage(video, 0, 0, width, height);

        canvas.toBlob(blob => {
            if (!blob) {
                setCameraError("Failed to capture a snapshot from the camera.");
                return;
            }
            const photoFile = new File([blob], `qa-inspection-photo-${Date.now()}.jpg`, { type: "image/jpeg" });
            const previewUrl = URL.createObjectURL(blob);
            capturedPreviewUrlRef.current = previewUrl;
            setCapturedPhoto({ file: photoFile, previewUrl });
            setCameraError(null);
        }, "image/jpeg", 0.90);
    };

    const retakePhoto = () => {
        clearCapturedPhoto();
        setCameraError(null);
    };

    const uploadSingleFile = async (file: File) => {
        if (!file) return;
        setErrorMessage(null);
        if (attachments.length >= MAX_ATTACHMENTS) {
            setErrorMessage(`Maximum limit of ${MAX_ATTACHMENTS} attachments per receipt.`);
            return;
        }
        const validation = validateQaAttachmentFile(file);
        if (!validation.ok) {
            setErrorMessage(validation.message);
            return;
        }
        setUploading(true);
        try {
            const record = await uploadQaReceivingAttachment({
                purchaseOrderId,
                receivingHeaderId: receivingHeaderId || null,
                file
            });
            setAttachments(prev => [record, ...prev]);
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : "Failed to upload photo.");
        } finally {
            setUploading(false);
        }
    };

    const attachCapturedPhoto = async () => {
        if (!capturedPhoto || uploading) return;
        const file = capturedPhoto.file;
        stopCamera();
        await uploadSingleFile(file);
    };

    const loadAttachments = useCallback(async () => {
        if (!purchaseOrderId || purchaseOrderId <= 0) return;
        setLoading(true);
        setErrorMessage(null);
        try {
            const data = await fetchQaReceivingAttachments({
                purchaseOrderId,
                receivingHeaderId: receivingHeaderId || null
            });
            setAttachments(data);
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : "Failed to load attachments.");
        } finally {
            setLoading(false);
        }
    }, [purchaseOrderId, receivingHeaderId]);

    useEffect(() => {
        loadAttachments();
    }, [loadAttachments]);

    const handleFileSelect = async (files: FileList | File[] | null) => {
        const selectedFiles = files ? Array.from(files) : [];
        if (selectedFiles.length === 0) return;
        setErrorMessage(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = "";
        }

        const currentCount = attachments.length;
        if (currentCount + selectedFiles.length > MAX_ATTACHMENTS) {
            setErrorMessage(`Maximum limit of ${MAX_ATTACHMENTS} attachments per receipt. You can only add ${Math.max(0, MAX_ATTACHMENTS - currentCount)} more.`);
            return;
        }

        // Reject the whole batch before uploading anything when a file is not allowed.
        for (const file of selectedFiles) {
            const validation = validateQaAttachmentFile(file);
            if (!validation.ok) {
                setErrorMessage(validation.message);
                return;
            }
        }

        setUploading(true);
        try {
            const newRecords: QaReceivingAttachmentRecord[] = [];
            for (const file of selectedFiles) {
                const record = await uploadQaReceivingAttachment({
                    purchaseOrderId,
                    receivingHeaderId: receivingHeaderId || null,
                    file
                });
                newRecords.push(record);
            }
            setAttachments(prev => [...newRecords, ...prev]);
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : "Failed to upload one or more files.");
        } finally {
            setUploading(false);
        }
    };

    const handleDelete = async (id: number) => {
        if (readOnly) return;
        setDeletingId(id);
        setErrorMessage(null);
        try {
            await deleteQaReceivingAttachment(id);
            setAttachments(prev => prev.filter(att => att.id !== id));
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : "Failed to delete attachment.");
        } finally {
            setDeletingId(null);
        }
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (readOnly || uploading) return;
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            void handleFileSelect(e.dataTransfer.files);
        }
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
    };

    const cameraUnavailable = cameraAvailability === null || !cameraAvailability.available;
    const cameraHint = cameraAvailability === null
        ? CAMERA_CHECKING_MESSAGE
        : cameraAvailability.available
            ? "Open the camera to capture an inspection photo"
            : cameraAvailability.message || CAMERA_GENERIC_FAILURE_MESSAGE;

    return (
        <div className={`${className ?? "mx-4 mt-4"} rounded-xl border border-border bg-card overflow-hidden shadow-xs`}>
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b bg-muted/20">
                <div className="flex items-center gap-2">
                    <Paperclip className="h-4 w-4 text-primary" />
                    <div>
                        <h4 className="text-xs font-bold text-foreground flex items-center gap-2">
                            Inspection & Delivery Attachments
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                                {attachments.length} / {MAX_ATTACHMENTS}
                            </span>
                        </h4>
                        <p className="text-[10px] text-muted-foreground">
                            {readOnly
                                ? "Supporting files attached to this receipt."
                                : "Upload photos of delivered cargo, supplier documents, or inspection evidence (up to 20 MB each)."}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    {!readOnly && (
                        <>
                            {/* Hidden file input for multi-file upload */}
                            <input
                                ref={fileInputRef}
                                type="file"
                                multiple
                                accept={QA_ATTACHMENT_ACCEPT}
                                disabled={readOnly || uploading || attachments.length >= MAX_ATTACHMENTS}
                                className="sr-only"
                                onChange={e => void handleFileSelect(e.target.files)}
                            />
                            {/* Hidden single-image input used when the camera is unavailable */}
                            <input
                                ref={photoInputRef}
                                type="file"
                                accept={QA_ATTACHMENT_IMAGE_ACCEPT}
                                disabled={readOnly || uploading || attachments.length >= MAX_ATTACHMENTS}
                                className="sr-only"
                                onChange={e => {
                                    const photo = e.target.files?.[0];
                                    e.target.value = "";
                                    if (photo) void uploadSingleFile(photo);
                                }}
                            />

                            <span className="inline-flex" title={cameraHint}>
                                <button
                                    type="button"
                                    onClick={handleTakePhoto}
                                    disabled={uploading || cameraStarting || cameraAvailability === null || attachments.length >= MAX_ATTACHMENTS}
                                    aria-label="Take Photo"
                                    aria-describedby={!isCollapsed && cameraAvailability && !cameraAvailability.available ? "qa-camera-unavailable-hint" : undefined}
                                    className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 border transition-all ${
                                        uploading || cameraStarting || cameraAvailability === null || attachments.length >= MAX_ATTACHMENTS
                                            ? "opacity-50 cursor-not-allowed bg-muted text-muted-foreground"
                                            : "bg-background text-foreground hover:bg-muted/80 shadow-xs cursor-pointer"
                                    }`}
                                >
                                    <Camera className="h-3.5 w-3.5 text-primary" />
                                    <span>{cameraAvailability === null ? "Checking..." : cameraStarting ? "Opening..." : "Take Photo"}</span>
                                </button>
                            </span>

                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                disabled={uploading || attachments.length >= MAX_ATTACHMENTS}
                                className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 border transition-all ${
                                    uploading || attachments.length >= MAX_ATTACHMENTS
                                        ? "opacity-50 cursor-not-allowed bg-muted text-muted-foreground"
                                        : "bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer shadow-xs"
                                }`}
                            >
                                {uploading ? (
                                    <>
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        <span>Uploading...</span>
                                    </>
                                ) : (
                                    <>
                                        <Upload className="h-3.5 w-3.5" />
                                        <span>Add Files</span>
                                    </>
                                )}
                            </button>
                        </>
                    )}

                    <button
                        type="button"
                        onClick={() => setIsCollapsed(!isCollapsed)}
                        className="h-8 w-8 rounded-lg border flex items-center justify-center text-muted-foreground hover:bg-muted transition-colors"
                        title={isCollapsed ? "Expand section" : "Collapse section"}
                    >
                        {isCollapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
                    </button>
                </div>
            </div>

            {!isCollapsed && (
                <div className="p-4 space-y-3">
                    {/* Camera availability notice */}
                    {!readOnly && cameraAvailability && !cameraAvailability.available && (
                        <div
                            id="qa-camera-unavailable-hint"
                            role="note"
                            className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs font-semibold text-amber-800"
                        >
                            <Camera className="h-4 w-4 shrink-0 text-amber-600" />
                            <span>{cameraHint}</span>
                        </div>
                    )}

                    {/* Error Notice */}
                    {errorMessage && (
                        <div className="flex items-center gap-2 p-2.5 rounded-lg border border-red-500/30 bg-red-500/10 text-red-700 text-xs font-semibold">
                            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                            <span>{errorMessage}</span>
                        </div>
                    )}

                    {/* Drag and Drop Box (only when editable) */}
                    {!readOnly && attachments.length < MAX_ATTACHMENTS && (
                        <div
                            onDrop={handleDrop}
                            onDragOver={handleDragOver}
                            className="border-2 border-dashed border-border/80 hover:border-primary/50 transition-colors rounded-xl p-4 text-center bg-muted/10 flex flex-col items-center justify-center gap-1 cursor-pointer"
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <Upload className="h-6 w-6 text-muted-foreground mb-0.5" />
                            <p className="text-xs font-semibold text-foreground">
                                Drag & drop files here, or <span className="text-primary hover:underline">browse</span>
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                                Supports images (PNG, JPG, JPEG, WEBP) and documents (PDF, DOC, DOCX, XLS, XLSX). Max 20 MB per file.
                            </p>
                        </div>
                    )}

                    {/* Content / List */}
                    {loading ? (
                        <div className="py-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin text-primary" />
                            <span>Loading attachments...</span>
                        </div>
                    ) : attachments.length === 0 ? (
                        <div className="py-6 text-center text-xs text-muted-foreground border border-dashed rounded-lg">
                            {readOnly ? "No inspection attachments uploaded." : "No files or photos attached to this receipt."}
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {attachments.map(attachment => {
                                const isImg = isImageMime(attachment.mime_type);
                                const isSheet = isSpreadsheetMime(attachment.mime_type, attachment.file_name);
                                const fileUrl = `/api/manufacturing/files?id=${encodeURIComponent(attachment.directus_file_id)}`;
                                const isDeleting = deletingId === attachment.id;

                                return (
                                    <div
                                        key={attachment.id}
                                        className="flex items-center justify-between gap-2.5 p-2.5 rounded-lg border bg-background hover:bg-muted/30 transition-all text-xs"
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <div className="h-9 w-9 rounded-md bg-muted/50 border flex items-center justify-center shrink-0">
                                                {isImg ? (
                                                    <ImageIcon className="h-4 w-4 text-emerald-600" />
                                                ) : isSheet ? (
                                                    <FileSpreadsheet className="h-4 w-4 text-blue-600" />
                                                ) : (
                                                    <FileText className="h-4 w-4 text-primary" />
                                                )}
                                            </div>

                                            <div className="min-w-0">
                                                <a
                                                    href={fileUrl}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="font-semibold text-foreground truncate block hover:underline hover:text-primary flex items-center gap-1"
                                                    title={attachment.file_name}
                                                >
                                                    <span className="truncate">{attachment.file_name}</span>
                                                    <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                                                </a>
                                                <div className="text-[10px] text-muted-foreground flex items-center gap-1.5 mt-0.5">
                                                    <span>{formatFileSize(attachment.file_size)}</span>
                                                    <span>·</span>
                                                    <span>{attachment.created_at ? formatPhtTimestamp(attachment.created_at) : "PHT"}</span>
                                                </div>
                                            </div>
                                        </div>

                                        {!readOnly && (
                                            <button
                                                type="button"
                                                onClick={() => void handleDelete(attachment.id)}
                                                disabled={isDeleting}
                                                className="h-7 w-7 rounded-md border text-red-600 hover:bg-red-500/10 flex items-center justify-center transition-colors shrink-0"
                                                title={`Delete ${attachment.file_name}`}
                                                aria-label={`Delete ${attachment.file_name}`}
                                            >
                                                {isDeleting ? (
                                                    <Loader2 className="h-3 w-3 animate-spin" />
                                                ) : (
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                )}
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* Live Camera Capture Modal */}
            {cameraOpen && (
                <div
                    className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-3 sm:p-6 backdrop-blur-xs"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Inspection camera"
                >
                    <div className="w-full max-w-3xl overflow-hidden rounded-2xl border border-primary/30 bg-black text-white shadow-2xl">
                        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                            <div className="flex items-center gap-2">
                                <Camera className="h-4 w-4 text-primary" />
                                <div>
                                    <h4 className="text-sm font-bold">Live Camera · Inspection Snapshot</h4>
                                    <p className="text-[10px] text-white/60">
                                        Capture a photo of the delivered cargo or inspection evidence.
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => void toggleFacingMode()}
                                    disabled={cameraStarting || cameraUnavailable || Boolean(capturedPhoto) || uploading}
                                    className="flex items-center gap-1 rounded border border-white/15 px-2 py-1 text-[11px] text-white/70 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                                    title="Switch camera (front / back)"
                                >
                                    <RefreshCw className={`h-3 w-3 ${cameraStarting ? "animate-spin" : ""}`} />
                                    <span>Flip</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={stopCamera}
                                    disabled={uploading}
                                    className="rounded p-1 text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-50"
                                    aria-label="Close camera"
                                >
                                    <CloseIcon className="h-4 w-4" />
                                </button>
                            </div>
                        </div>

                        <div className="space-y-3 p-4">
                            {cameraError && (
                                <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-300" role="alert">
                                    {cameraError}
                                </p>
                            )}

                            <div className="relative flex aspect-video max-h-[60vh] w-full items-center justify-center overflow-hidden rounded-xl bg-black">
                                <video
                                    ref={(el) => {
                                        videoRef.current = el;
                                        if (el && cameraStream && el.srcObject !== cameraStream) {
                                            attachStreamToVideo(cameraStream);
                                        }
                                    }}
                                    playsInline
                                    autoPlay
                                    muted
                                    onLoadedMetadata={() => setCameraReady(true)}
                                    onCanPlay={() => setCameraReady(true)}
                                    aria-label="Live camera preview"
                                    className={`h-full w-full object-contain ${capturedPhoto ? "invisible" : ""}`}
                                />
                                {capturedPhoto && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={capturedPhoto.previewUrl}
                                        alt="Captured inspection preview"
                                        className="absolute inset-0 h-full w-full object-contain"
                                    />
                                )}
                                {!cameraReady && !cameraError && !capturedPhoto && (
                                    <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-white/70">
                                        <Loader2 className="h-5 w-5 animate-spin text-primary" />
                                        <span>Initializing camera...</span>
                                    </div>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center justify-end gap-2">
                                {capturedPhoto ? (
                                    <>
                                        <button
                                            type="button"
                                            onClick={retakePhoto}
                                            disabled={uploading}
                                            className="flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold hover:bg-white/10 disabled:opacity-50"
                                        >
                                            <RefreshCw className="h-3.5 w-3.5" />
                                            <span>Retake</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => void attachCapturedPhoto()}
                                            disabled={uploading}
                                            className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 text-xs font-bold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                                        >
                                            {uploading
                                                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                : <Upload className="h-3.5 w-3.5" />}
                                            <span>{uploading ? "Uploading..." : "Attach Photo"}</span>
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <button
                                            type="button"
                                            onClick={stopCamera}
                                            className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold hover:bg-white/10"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="button"
                                            onClick={capturePhoto}
                                            disabled={!cameraReady || uploading}
                                            className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 text-xs font-bold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                                        >
                                            <Camera className="h-3.5 w-3.5" />
                                            <span>Capture Photo</span>
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
