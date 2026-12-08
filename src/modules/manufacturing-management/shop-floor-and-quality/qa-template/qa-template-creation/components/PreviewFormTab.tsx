"use client";

import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Download, FileSpreadsheet, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { ComplianceReport } from "../../shared/compliance";
import { QAInspectionTypeOption, QAStandardOption, QATemplateFormState, UnitOption } from "../../shared/types";
import { buildControlledFormHtml, buildTemplateExcelBuffer, PRINT_FORM_CSS } from "../utils/form-export";

interface PreviewFormTabProps {
    form: QATemplateFormState;
    inspectionType?: QAInspectionTypeOption;
    standardsCatalog: QAStandardOption[];
    units: UnitOption[];
    compliance: ComplianceReport;
    productTypeName: string;
    productName: string;
    previewLotSize: number;
}

function buildFileBaseName(form: QATemplateFormState): string {
    const raw = form.document_no?.trim() || form.template_name.trim() || "qa-template";
    const safe = raw.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "qa-template";
    const rev = (form.revision || "1").replace(/[^a-zA-Z0-9]+/g, "");
    return `${safe}_Rev${rev}`;
}

function triggerFileDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const PreviewFormTab: React.FC<PreviewFormTabProps> = ({
    form,
    inspectionType,
    standardsCatalog,
    units,
    compliance,
    productTypeName,
    productName,
    previewLotSize,
}) => {
    const [exportingExcel, setExportingExcel] = useState(false);

    const formHtml = useMemo(
        () =>
            buildControlledFormHtml(form, {
                inspectionType,
                standardsCatalog,
                units,
                productTypeName,
                productName,
                previewLotSize,
            }),
        [form, inspectionType, standardsCatalog, units, productTypeName, productName, previewLotSize]
    );

    const handleExportWord = () => {
        const filename = `${buildFileBaseName(form)}.doc`;
        const wordHtml = [
            "<!DOCTYPE html>",
            '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">',
            `<head><meta charset="utf-8"><title>${form.document_no || form.template_name || "QA Template"}</title>`,
            `<style>@page{size:A4;margin:12mm}body{margin:0;background:#fff}${PRINT_FORM_CSS}</style></head>`,
            `<body>${formHtml}</body></html>`,
        ].join("");

        try {
            const blob = new Blob(["\uFEFF", wordHtml], { type: "application/msword;charset=utf-8" });
            triggerFileDownload(blob, filename);
            toast.success(`Exported ${filename}`);
        } catch {
            toast.error("Failed to export Word document.");
        }
    };

    const handleExportExcel = async () => {
        const filename = `${buildFileBaseName(form)}.xlsx`;
        setExportingExcel(true);
        try {
            const buffer = await buildTemplateExcelBuffer(form, {
                inspectionType,
                standardsCatalog,
                units,
                compliance,
                productTypeName,
                productName,
                previewLotSize,
            });
            const blob = new Blob([buffer], {
                type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            });
            triggerFileDownload(blob, filename);
            toast.success(`Exported ${filename}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export Excel workbook.");
        } finally {
            setExportingExcel(false);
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
                    Live controlled-document layout reflecting your active standards, units, numeric limits, sampling plan, and checklist lines.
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
                        onClick={handleExportWord}
                        className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                    >
                        <Download className="h-3.5 w-3.5" />
                        Export Word
                    </button>
                    <button
                        type="button"
                        disabled={exportingExcel}
                        onClick={handleExportExcel}
                        className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                    >
                        {exportingExcel ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                        )}
                        Export Excel (.xlsx)
                    </button>
                </div>
            </div>

            <div className="rounded-xl border bg-white text-neutral-900 shadow-sm overflow-x-auto p-5 sm:p-8">
                <div dangerouslySetInnerHTML={{ __html: formHtml }} />
            </div>
        </motion.div>
    );
};
