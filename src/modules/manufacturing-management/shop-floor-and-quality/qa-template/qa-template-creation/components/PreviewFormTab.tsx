"use client";

import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Copy, FileSpreadsheet, Printer, X } from "lucide-react";
import { toast } from "sonner";
import { QAInspectionTypeOption, QAStandardOption, QATemplateFormState } from "../../shared/types";
import { buildControlledFormHtml, buildTemplateCsv, PRINT_FORM_CSS } from "../utils/form-export";

interface PreviewFormTabProps {
    form: QATemplateFormState;
    inspectionType?: QAInspectionTypeOption;
    standardsCatalog: QAStandardOption[];
    productTypeName: string;
    productName: string;
    previewLotSize: number;
}

export const PreviewFormTab: React.FC<PreviewFormTabProps> = ({
    form,
    inspectionType,
    standardsCatalog,
    productTypeName,
    productName,
    previewLotSize,
}) => {
    const [fallbackCopyText, setFallbackCopyText] = useState<string | null>(null);

    const formHtml = useMemo(
        () =>
            buildControlledFormHtml(form, {
                inspectionType,
                standardsCatalog,
                productTypeName,
                productName,
                previewLotSize,
            }),
        [form, inspectionType, standardsCatalog, productTypeName, productName, previewLotSize]
    );

    const handleCopyWord = async () => {
        const htmlDoc = `<style>${PRINT_FORM_CSS}</style>${formHtml}`;
        try {
            const temp = document.createElement("div");
            temp.innerHTML = formHtml;
            const plain = temp.innerText || temp.textContent || "";
            if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
                await navigator.clipboard.write([
                    new ClipboardItem({
                        "text/html": new Blob([htmlDoc], { type: "text/html" }),
                        "text/plain": new Blob([plain], { type: "text/plain" }),
                    }),
                ]);
            } else {
                await navigator.clipboard.writeText(htmlDoc);
            }
            toast.success("Copied controlled form for Word / Docs.");
        } catch {
            setFallbackCopyText(htmlDoc);
        }
    };

    const handleCopyCsv = async () => {
        const csv = buildTemplateCsv(form, previewLotSize);
        try {
            await navigator.clipboard.writeText(csv);
            toast.success("Copied template checklist as CSV.");
        } catch {
            setFallbackCopyText(csv);
        }
    };

    const handlePrint = () => {
        const printWin = window.open("", "_blank", "width=1024,height=768");
        if (!printWin) {
            toast.error("Pop-up blocked. Allow pop-ups to print the controlled form.");
            return;
        }
        printWin.document.open();
        printWin.document.write(
            `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${
                form.document_no || form.template_name || "QA Template"
            }</title><style>body{margin:20px;background:#fff}${PRINT_FORM_CSS}@media print{body{margin:0}}</style></head><body>${formHtml}</body></html>`
        );
        printWin.document.close();
        printWin.focus();
        setTimeout(() => printWin.print(), 250);
    };

    return (
        <motion.div
            key="tab-preview"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            className="space-y-4"
        >
            <style>{PRINT_FORM_CSS}</style>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3.5 shadow-2xs">
                <p className="text-xs text-muted-foreground">
                    Live controlled-document layout reflecting your active standards, record blocks, sampling plan, and checklist lines.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={handlePrint}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 transition cursor-pointer"
                    >
                        <Printer className="h-3.5 w-3.5" />
                        Print / Save PDF
                    </button>
                    <button
                        type="button"
                        onClick={handleCopyWord}
                        className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                    >
                        <Copy className="h-3.5 w-3.5" />
                        Copy for Word / Docs
                    </button>
                    <button
                        type="button"
                        onClick={handleCopyCsv}
                        className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                    >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        Copy as CSV
                    </button>
                </div>
            </div>

            <div className="rounded-xl border bg-white text-neutral-900 shadow-sm overflow-x-auto p-5 sm:p-8">
                <div dangerouslySetInnerHTML={{ __html: formHtml }} />
            </div>

            <AnimatePresence>
                {fallbackCopyText !== null && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
                    >
                        <motion.div
                            initial={{ opacity: 0, scale: 0.96, y: 8 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.96, y: 8 }}
                            className="w-full max-w-2xl rounded-xl border bg-card p-5 shadow-2xl space-y-3"
                        >
                            <div className="flex items-center justify-between">
                                <h3 className="text-sm font-bold">Copy Output Manually</h3>
                                <button
                                    type="button"
                                    onClick={() => setFallbackCopyText(null)}
                                    className="rounded-md p-1 text-muted-foreground hover:bg-muted cursor-pointer"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>
                            <p className="text-xs text-muted-foreground">
                                Your browser blocked automatic clipboard access. Select all and copy the text below.
                            </p>
                            <textarea
                                readOnly
                                rows={12}
                                value={fallbackCopyText}
                                onFocus={(e) => e.target.select()}
                                className="w-full rounded-lg border bg-background p-3 font-mono text-xs"
                            />
                            <div className="flex justify-end">
                                <button
                                    type="button"
                                    onClick={() => setFallbackCopyText(null)}
                                    className="rounded-lg border bg-background px-3.5 py-1.5 text-xs font-medium hover:bg-muted cursor-pointer"
                                >
                                    Close
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </motion.div>
    );
};
