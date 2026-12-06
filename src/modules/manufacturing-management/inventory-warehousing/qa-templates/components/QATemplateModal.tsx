"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Trash2, Shield, AlertCircle, Save, X, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { QATemplate, QAParameter, Unit } from "../types";

interface QATemplateModalProps {
    isOpen: boolean;
    template: QATemplate | null;
    units: Unit[];
    onClose: () => void;
    onCreate: (template: Omit<QATemplate, "template_id">) => Promise<QATemplate | undefined>;
    onUpdate: (templateId: number, template: Partial<QATemplate>) => Promise<QATemplate | undefined>;
}

const QATemplateModalBody: React.FC<{
    template: QATemplate | null;
    units: Unit[];
    onClose: () => void;
    onCreate: (template: Omit<QATemplate, "template_id">) => Promise<QATemplate | undefined>;
    onUpdate: (templateId: number, template: Partial<QATemplate>) => Promise<QATemplate | undefined>;
}> = ({ template, units, onClose, onCreate, onUpdate }) => {
    const isCreating = template === null;
    const [templateName, setTemplateName] = useState(template?.template_name || "");
    const [description, setDescription] = useState(template?.description || "");
    const [isActive, setIsActive] = useState(template ? template.is_active !== false : true);
    const [parameters, setParameters] = useState<QAParameter[]>(
        template?.parameters ? template.parameters.map(p => ({ ...p })) : []
    );
    const [saving, setSaving] = useState(false);

    const handleAddParam = () => {
        const newParam: QAParameter = {
            parameter_id: -Math.floor(Math.random() * 1000000) - 1,
            template_id: template?.template_id || 0,
            test_name: "",
            test_type: "Text",
            min_value: null,
            max_value: null,
            target_value: null,
            uom_id: null,
            is_critical: false
        };
        setParameters(prev => [...prev, newParam]);
    };

    const handleDeleteParam = (paramId: number) => {
        setParameters(prev => prev.filter(p => p.parameter_id !== paramId));
    };

    const handleUpdateParam = (paramId: number, field: keyof QAParameter, value: unknown) => {
        setParameters(prev => prev.map(p => {
            if (p.parameter_id !== paramId) return p;
            const updated = { ...p, [field]: value };
            if (field === "test_type") {
                if (value !== "Numeric") {
                    updated.min_value = null;
                    updated.max_value = null;
                }
                if (value === "Numeric") {
                    updated.target_value = null;
                }
            }
            return updated;
        }));
    };

    const handleSave = async () => {
        if (!templateName.trim()) {
            toast.error("Template name is required.");
            return;
        }
        const hasBlankParam = parameters.some(p => !p.test_name.trim());
        if (hasBlankParam) {
            toast.error("Each inspection parameter must have a name.");
            return;
        }

        setSaving(true);
        try {
            const payload = {
                template_name: templateName.trim(),
                description: description.trim() || null,
                is_active: isActive,
                parameters: parameters.map(p => ({
                    parameter_id: p.parameter_id < 0 ? undefined : p.parameter_id,
                    test_name: p.test_name.trim(),
                    test_type: p.test_type,
                    min_value: p.min_value,
                    max_value: p.max_value,
                    target_value: p.target_value,
                    uom_id: p.uom_id || null,
                    is_critical: Boolean(p.is_critical)
                })) as unknown as QAParameter[]
            };

            const result = isCreating
                ? await onCreate(payload)
                : await onUpdate(template.template_id, payload);

            if (result) {
                onClose();
            }
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="flex flex-col max-h-[88vh]">
            {/* Sticky Header */}
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b shrink-0">
                <div>
                    <h2 className="text-base font-bold">
                        {isCreating ? "Create QA Inspection Template" : "Edit QA Inspection Template"}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                        Configure target thresholds, tolerance limits, and critical inspection checks.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted transition cursor-pointer"
                    aria-label="Close modal"
                >
                    <X className="h-4 w-4" />
                </button>
            </div>

            {/* Scrollable Form Content */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="md:col-span-2 space-y-1.5">
                        <label className="text-xs font-semibold text-muted-foreground">Template Name *</label>
                        <input
                            type="text"
                            value={templateName}
                            onChange={(e) => setTemplateName(e.target.value)}
                            placeholder="e.g. Blanching & Cooling QA Checklist"
                            className="w-full h-9 px-3 rounded-lg border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                    </div>
                    <div className="space-y-1.5 flex flex-col justify-end">
                        <label className="text-xs font-semibold text-muted-foreground">Status</label>
                        <label className="h-9 inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                            <input
                                type="checkbox"
                                checked={isActive}
                                onChange={(e) => setIsActive(e.target.checked)}
                                className="h-4 w-4 rounded border text-primary"
                            />
                            Active &amp; Available for Routings
                        </label>
                    </div>
                    <div className="md:col-span-3 space-y-1.5">
                        <label className="text-xs font-semibold text-muted-foreground">Description</label>
                        <textarea
                            rows={2}
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder="Describe what inspections this checklist covers..."
                            className="w-full p-2.5 rounded-lg border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 resize-none"
                        />
                    </div>
                </div>

                {/* Parameters Table */}
                <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <Shield className="h-3.5 w-3.5" /> Quality Checklist Parameters ({parameters.length})
                        </h3>
                        <Button
                            type="button"
                            onClick={handleAddParam}
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                            <Plus className="h-3.5 w-3.5" /> Add Check Parameter
                        </Button>
                    </div>

                    {parameters.length === 0 ? (
                        <div className="text-center py-8 border border-dashed rounded-lg bg-muted/10">
                            <AlertCircle className="h-7 w-7 text-muted-foreground opacity-40 mx-auto mb-2" />
                            <p className="text-xs text-muted-foreground">
                                No inspection parameters added yet. Click &ldquo;Add Check Parameter&rdquo; above.
                            </p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto rounded-lg border">
                            <table className="w-full border-collapse text-left text-xs">
                                <thead>
                                    <tr className="bg-muted/30 border-b text-muted-foreground font-semibold">
                                        <th className="p-2.5 w-[26%]">Test Parameter</th>
                                        <th className="p-2.5 w-[15%]">Type</th>
                                        <th className="p-2.5 w-[26%]">Limits / Target Value</th>
                                        <th className="p-2.5 w-[15%]">Unit (UOM)</th>
                                        <th className="p-2.5 w-[10%] text-center">Critical?</th>
                                        <th className="p-2.5 w-[8%] text-center">Remove</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {parameters.map((p) => (
                                        <tr key={p.parameter_id} className="hover:bg-muted/10">
                                            <td className="p-2">
                                                <input
                                                    type="text"
                                                    value={p.test_name}
                                                    onChange={(e) => handleUpdateParam(p.parameter_id, "test_name", e.target.value)}
                                                    placeholder="e.g. Water Temperature"
                                                    className="w-full h-8 px-2 rounded border bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                                                />
                                            </td>
                                            <td className="p-2">
                                                <select
                                                    value={p.test_type}
                                                    onChange={(e) => handleUpdateParam(p.parameter_id, "test_type", e.target.value)}
                                                    className="w-full h-8 px-1.5 rounded border bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                                                >
                                                    <option value="Numeric">Numeric</option>
                                                    <option value="Pass/Fail">Pass/Fail</option>
                                                    <option value="Text">Text</option>
                                                </select>
                                            </td>
                                            <td className="p-2">
                                                {p.test_type === "Numeric" ? (
                                                    <div className="flex items-center gap-1.5">
                                                        <input
                                                            type="number"
                                                            value={p.min_value !== null && p.min_value !== undefined ? p.min_value : ""}
                                                            onFocus={(e) => e.target.select()}
                                                            onChange={(e) => handleUpdateParam(p.parameter_id, "min_value", e.target.value !== "" ? parseFloat(e.target.value) : null)}
                                                            placeholder="Min"
                                                            className="w-full h-8 px-1.5 rounded border bg-background text-xs text-center tabular-nums"
                                                        />
                                                        <span className="text-muted-foreground">-</span>
                                                        <input
                                                            type="number"
                                                            value={p.max_value !== null && p.max_value !== undefined ? p.max_value : ""}
                                                            onFocus={(e) => e.target.select()}
                                                            onChange={(e) => handleUpdateParam(p.parameter_id, "max_value", e.target.value !== "" ? parseFloat(e.target.value) : null)}
                                                            placeholder="Max"
                                                            className="w-full h-8 px-1.5 rounded border bg-background text-xs text-center tabular-nums"
                                                        />
                                                    </div>
                                                ) : (
                                                    <input
                                                        type="text"
                                                        value={p.target_value !== null && p.target_value !== undefined ? p.target_value : ""}
                                                        onChange={(e) => handleUpdateParam(p.parameter_id, "target_value", e.target.value)}
                                                        placeholder={p.test_type === "Pass/Fail" ? "e.g. Pass" : "Target specification"}
                                                        className="w-full h-8 px-2 rounded border bg-background text-xs"
                                                    />
                                                )}
                                            </td>
                                            <td className="p-2">
                                                <select
                                                    value={p.uom_id || ""}
                                                    onChange={(e) => handleUpdateParam(p.parameter_id, "uom_id", e.target.value ? parseInt(e.target.value, 10) : null)}
                                                    className="w-full h-8 px-1.5 rounded border bg-background text-xs"
                                                >
                                                    <option value="">No unit</option>
                                                    {units.map(u => (
                                                        <option key={u.unit_id} value={u.unit_id}>{u.unit_shortcut}</option>
                                                    ))}
                                                </select>
                                            </td>
                                            <td className="p-2 text-center">
                                                <input
                                                    type="checkbox"
                                                    checked={Boolean(p.is_critical)}
                                                    onChange={(e) => handleUpdateParam(p.parameter_id, "is_critical", e.target.checked)}
                                                    className="h-4 w-4 rounded border text-primary cursor-pointer"
                                                />
                                            </td>
                                            <td className="p-2 text-center">
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteParam(p.parameter_id)}
                                                    className="inline-flex items-center justify-center h-7 w-7 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition cursor-pointer"
                                                    aria-label="Remove parameter"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>

            {/* Sticky Footer */}
            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t bg-muted/20 shrink-0">
                <button
                    type="button"
                    disabled={saving}
                    onClick={onClose}
                    className="rounded-lg border bg-background px-3.5 py-1.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                >
                    Cancel
                </button>
                <button
                    type="button"
                    disabled={saving}
                    onClick={handleSave}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    {isCreating ? "Create Template" : "Save Changes"}
                </button>
            </div>
        </div>
    );
};

export const QATemplateModal: React.FC<QATemplateModalProps> = ({
    isOpen,
    template,
    units,
    onClose,
    onCreate,
    onUpdate
}) => {
    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.97, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.97, y: 10 }}
                        className="w-full max-w-4xl rounded-xl border bg-card shadow-2xl overflow-hidden"
                    >
                        <QATemplateModalBody
                            key={template ? `edit-${template.template_id}` : "create-new"}
                            template={template}
                            units={units}
                            onClose={onClose}
                            onCreate={onCreate}
                            onUpdate={onUpdate}
                        />
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
