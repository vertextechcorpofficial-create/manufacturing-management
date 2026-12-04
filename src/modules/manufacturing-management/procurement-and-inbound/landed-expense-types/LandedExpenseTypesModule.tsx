"use client";

import React from "react";
import { AlertCircle, CheckCircle2, Loader2, Pencil, Plus, Power, RefreshCw, Tags } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
    createLandedExpenseType,
    fetchLandedExpenseTypes,
    fetchLandedGLAccounts,
    runLandedExpenseTypeSetup,
    updateLandedExpenseType,
} from "./services/api";
import type { LandedExpenseType, LandedExpenseTypeFormValues, LandedGLAccount } from "./types";

const EMPTY_FORM: LandedExpenseTypeFormValues = {
    name: "",
    coaId: "",
    description: "",
    isActive: true,
};

function accountLabel(account: LandedExpenseType["chartOfAccount"]): string {
    if (!account) return "Unmapped — not selectable";
    return `${account.glCode ? `[${account.glCode}] ` : ""}${account.accountTitle} | ${account.accountTypeName}`;
}

function formatDate(value: string | null): string {
    if (!value) return "N/A";
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

export default function LandedExpenseTypesModule() {
    const [types, setTypes] = React.useState<LandedExpenseType[]>([]);
    const [accounts, setAccounts] = React.useState<LandedGLAccount[]>([]);
    const [loading, setLoading] = React.useState(true);
    const [saving, setSaving] = React.useState(false);
    const [settingUp, setSettingUp] = React.useState(false);
    const [needsSetup, setNeedsSetup] = React.useState(false);
    const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
    const [formOpen, setFormOpen] = React.useState(false);
    const [editing, setEditing] = React.useState<LandedExpenseType | null>(null);
    const [form, setForm] = React.useState<LandedExpenseTypeFormValues>(EMPTY_FORM);

    const load = React.useCallback(async () => {
        setLoading(true);
        setErrorMessage(null);
        try {
            const [typePayload, accountPayload] = await Promise.all([
                fetchLandedExpenseTypes(),
                fetchLandedGLAccounts(),
            ]);
            setTypes(typePayload.data);
            setNeedsSetup(Boolean(typePayload.needsSetup));
            setAccounts(accountPayload);
        } catch (error) {
            setErrorMessage(error instanceof Error ? error.message : "Failed to load Landed Expense Types.");
        } finally {
            setLoading(false);
        }
    }, []);

    React.useEffect(() => {
        void load();
    }, [load]);

    const openCreate = () => {
        setEditing(null);
        setForm(EMPTY_FORM);
        setFormOpen(true);
    };

    const openEdit = (type: LandedExpenseType) => {
        setEditing(type);
        setForm({
            name: type.name,
            coaId: type.coaId ? String(type.coaId) : "",
            description: type.description || "",
            isActive: type.isActive,
        });
        setFormOpen(true);
    };

    const closeForm = () => {
        setFormOpen(false);
        setEditing(null);
        setForm(EMPTY_FORM);
    };

    const submit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!form.name.trim()) {
            toast.error("Landed Expense Type name is required.");
            return;
        }
        if (form.isActive && !form.coaId) {
            toast.error("Select a clearing or accrual GL account before activating this type.");
            return;
        }

        setSaving(true);
        try {
            if (editing) {
                await updateLandedExpenseType(editing.id, form);
                toast.success("Landed Expense Type updated.");
            } else {
                await createLandedExpenseType(form);
                toast.success("Landed Expense Type registered.");
            }
            closeForm();
            await load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Failed to save the Landed Expense Type.");
        } finally {
            setSaving(false);
        }
    };

    const toggleActive = async (type: LandedExpenseType) => {
        try {
            await updateLandedExpenseType(type.id, {
                name: type.name,
                coaId: type.coaId ? String(type.coaId) : "",
                description: type.description || "",
                isActive: !type.isActive,
            });
            toast.success(`${type.name} ${type.isActive ? "deactivated" : "activated"}.`);
            await load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Failed to update the Landed Expense Type.");
        }
    };

    const runSetup = async () => {
        setSettingUp(true);
        try {
            const result = await runLandedExpenseTypeSetup();
            toast.success(
                result.fieldCreated
                    ? `Landed Expense Types initialized; ${result.marked} existing type(s) marked.`
                    : `${result.marked} existing type(s) marked as landed.`,
            );
            await load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Failed to initialize Landed Expense Types.");
        } finally {
            setSettingUp(false);
        }
    };

    const accountOptions = React.useMemo(() => accounts.map(account => ({
        value: String(account.coaId),
        label: `${account.glCode ? `[${account.glCode}] ` : ""}${account.accountTitle} | ${account.accountTypeName}`,
    })), [accounts]);

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
                <div>
                    <h2 className="flex items-center gap-2 text-lg font-bold">
                        <Tags className="h-5 w-5 text-primary" />
                        Landed Expense Types
                    </h2>
                    <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
                        Register the expense types that may be capitalized into inventory. Each active type must map to a
                        Current Asset or Current Liability clearing/accrual account. Only these types appear in Purchase
                        Amount → Landed Expenses.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading || saving}>
                        <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                        Refresh
                    </Button>
                    <Button type="button" size="sm" onClick={openCreate} disabled={needsSetup || saving}>
                        <Plus className="mr-1.5 h-4 w-4" />
                        Register Landed Type
                    </Button>
                </div>
            </div>

            {errorMessage && (
                <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs font-semibold text-red-700" role="alert">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{errorMessage}</span>
                </div>
            )}

            {needsSetup && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4" role="status">
                    <div className="flex items-start gap-3">
                        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                        <div className="space-y-2">
                            <p className="text-sm font-bold text-amber-800">Landed Expense Types are not initialized in this environment.</p>
                            <p className="text-xs text-amber-700">
                                Run the one-time setup to add the landed classification field and mark the existing landed expense types. You can then map each type to its clearing or accrual account.
                            </p>
                            <Button type="button" size="sm" onClick={() => void runSetup()} disabled={settingUp}>
                                {settingUp ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-4 w-4" />}
                                Initialize Landed Expense Types
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {formOpen && (
                <form onSubmit={submit} className="space-y-4 rounded-xl border border-primary/25 bg-card p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-3 border-b pb-3">
                        <div>
                            <h3 className="text-sm font-bold">{editing ? "Edit Landed Expense Type" : "Register Landed Expense Type"}</h3>
                            <p className="mt-1 text-[11px] text-muted-foreground">
                                Clearing/accrual accounts only; P&amp;L, revenue, and equity accounts are excluded.
                            </p>
                        </div>
                        <Button type="button" variant="ghost" size="sm" onClick={closeForm} disabled={saving}>Cancel</Button>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="landed-expense-name">Landed Expense Type Name *</Label>
                            <Input
                                id="landed-expense-name"
                                value={form.name}
                                onChange={event => setForm(previous => ({ ...previous, name: event.target.value }))}
                                placeholder="e.g. Freight-In, Customs Duties, Brokerage Fees"
                                maxLength={150}
                                autoFocus
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="landed-expense-coa">Clearing / Accrual GL Account *</Label>
                            <SearchableSelect
                                options={accountOptions}
                                value={form.coaId}
                                onValueChange={value => setForm(previous => ({ ...previous, coaId: value }))}
                                placeholder={loading ? "Loading eligible accounts..." : "Search GL code or account..."}
                                disabled={loading || saving}
                                className="h-10 text-sm"
                            />
                            <p className="text-[11px] text-muted-foreground">
                                {accounts.length} eligible Current Asset / Current Liability account(s).
                            </p>
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="landed-expense-description">Description / Allocation Notes</Label>
                        <textarea
                            id="landed-expense-description"
                            value={form.description}
                            onChange={event => setForm(previous => ({ ...previous, description: event.target.value }))}
                            placeholder="Describe when this landed expense should be used."
                            maxLength={255}
                            rows={3}
                            className="flex min-h-[80px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring"
                        />
                    </div>

                    <label className="flex items-center gap-2 text-sm font-medium">
                        <input
                            type="checkbox"
                            checked={form.isActive}
                            onChange={event => setForm(previous => ({ ...previous, isActive: event.target.checked }))}
                            className="h-4 w-4 rounded border"
                        />
                        Available for new landed-cost transactions
                    </label>

                    <div className="flex justify-end gap-2 border-t pt-3">
                        <Button type="button" variant="outline" onClick={closeForm} disabled={saving}>Cancel</Button>
                        <Button type="submit" disabled={saving}>
                            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                            {editing ? "Save Changes" : "Register Type"}
                        </Button>
                    </div>
                </form>
            )}

            {loading ? (
                <div className="flex items-center justify-center gap-2 rounded-xl border p-10 text-xs text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                    Loading Landed Expense Types...
                </div>
            ) : types.length === 0 && !needsSetup ? (
                <div className="rounded-xl border border-dashed p-10 text-center">
                    <p className="text-sm font-semibold text-foreground">No Landed Expense Types registered yet.</p>
                    <p className="mt-1 text-xs text-muted-foreground">Register a type and map it to a clearing/accrual account to make it available in Purchase Amount.</p>
                </div>
            ) : (
                <div className="overflow-hidden rounded-xl border bg-card">
                    <table className="w-full text-left text-xs">
                        <thead className="border-b bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                            <tr>
                                <th className="p-3">Landed Expense Type</th>
                                <th className="p-3">Clearing / Accrual Account</th>
                                <th className="p-3">Status</th>
                                <th className="p-3">Updated</th>
                                <th className="p-3 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {types.map(type => (
                                <tr key={type.id} className="hover:bg-muted/20">
                                    <td className="p-3 align-top">
                                        <p className="font-bold text-foreground">{type.name}</p>
                                        {type.description && <p className="mt-0.5 max-w-sm text-[11px] text-muted-foreground">{type.description}</p>}
                                    </td>
                                    <td className="p-3 align-top">
                                        <span className={type.chartOfAccount ? "text-foreground" : "font-semibold text-amber-700"}>
                                            {accountLabel(type.chartOfAccount)}
                                        </span>
                                    </td>
                                    <td className="p-3 align-top">
                                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${type.isActive
                                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700"
                                            : "border-muted-foreground/30 bg-muted text-muted-foreground"}`}>
                                            {type.isActive ? "Active" : "Inactive"}
                                        </span>
                                    </td>
                                    <td className="p-3 align-top text-[11px] text-muted-foreground">{formatDate(type.updatedAt || type.createdAt)}</td>
                                    <td className="p-3 align-top">
                                        <div className="flex justify-end gap-1.5">
                                            <Button type="button" variant="outline" size="sm" onClick={() => openEdit(type)}>
                                                <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
                                            </Button>
                                            <Button type="button" variant="ghost" size="sm" onClick={() => void toggleActive(type)}>
                                                <Power className="mr-1 h-3.5 w-3.5" /> {type.isActive ? "Deactivate" : "Activate"}
                                            </Button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
