import type {
    LandedExpenseType,
    LandedExpenseTypeFormValues,
    LandedExpenseTypesPayload,
    LandedGLAccount,
} from "../types";

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
    const body = await response.json().catch(() => null) as { error?: unknown } | null;
    return body && typeof body.error === "string" && body.error.trim() ? body.error : fallback;
}

export async function fetchLandedExpenseTypes(): Promise<LandedExpenseTypesPayload> {
    const response = await fetch("/api/manufacturing/procurement-and-inbound/landed-expense-types", {
        cache: "no-store",
    });
    if (!response.ok) {
        throw new Error(await readErrorMessage(response, "Failed to load Landed Expense Types."));
    }
    const body = await response.json() as LandedExpenseTypesPayload;
    return {
        data: Array.isArray(body.data) ? body.data : [],
        needsSetup: Boolean(body.needsSetup),
    };
}

export async function fetchLandedGLAccounts(): Promise<LandedGLAccount[]> {
    const response = await fetch("/api/manufacturing/procurement-and-inbound/landed-expense-types?view=gl-accounts", {
        cache: "no-store",
    });
    if (!response.ok) {
        throw new Error(await readErrorMessage(response, "Failed to load clearing and accrual accounts."));
    }
    const body = await response.json().catch(() => ({})) as { data?: unknown };
    return Array.isArray(body.data) ? body.data as LandedGLAccount[] : [];
}

export async function createLandedExpenseType(values: LandedExpenseTypeFormValues): Promise<LandedExpenseType> {
    const response = await fetch("/api/manufacturing/procurement-and-inbound/landed-expense-types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            name: values.name,
            coaId: values.coaId ? Number(values.coaId) : null,
            description: values.description,
            isActive: values.isActive,
        }),
    });
    if (!response.ok) {
        throw new Error(await readErrorMessage(response, "Failed to create the Landed Expense Type."));
    }
    const body = await response.json() as { data?: LandedExpenseType };
    if (!body.data) throw new Error("The server did not return the created Landed Expense Type.");
    return body.data;
}

export async function updateLandedExpenseType(
    id: number,
    values: LandedExpenseTypeFormValues,
): Promise<LandedExpenseType> {
    const response = await fetch(`/api/manufacturing/procurement-and-inbound/landed-expense-types/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            name: values.name,
            coaId: values.coaId ? Number(values.coaId) : null,
            description: values.description,
            isActive: values.isActive,
        }),
    });
    if (!response.ok) {
        throw new Error(await readErrorMessage(response, "Failed to update the Landed Expense Type."));
    }
    const body = await response.json() as { data?: LandedExpenseType };
    if (!body.data) throw new Error("The server did not return the updated Landed Expense Type.");
    return body.data;
}

export async function runLandedExpenseTypeSetup(): Promise<{ fieldCreated: boolean; marked: number }> {
    const response = await fetch("/api/manufacturing/procurement-and-inbound/landed-expense-types/setup", {
        method: "POST",
    });
    if (!response.ok) {
        throw new Error(await readErrorMessage(response, "Failed to initialize Landed Expense Types."));
    }
    const body = await response.json() as { data?: { fieldCreated?: boolean; marked?: number } };
    return {
        fieldCreated: Boolean(body.data?.fieldCreated),
        marked: Number(body.data?.marked || 0),
    };
}
