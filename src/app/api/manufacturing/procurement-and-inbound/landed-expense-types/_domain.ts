import { DIRECTUS_URL, headers as directusHeaders } from "@/app/api/manufacturing/services/core-api.service";
import { nowUtcSql } from "@/lib/datetime";

const LANDED_ACCOUNT_TYPES = new Set(["current assets", "current liabilities"]);

const INACTIVE_ACCOUNT_STATUSES = new Set([
    "inactive",
    "disabled",
    "archived",
    "deleted",
    "rejected",
]);

const TRUE_VALUES = new Set<unknown>([true, 1, "1", "true", "yes"]);
const FALSE_VALUES = new Set<unknown>([false, 0, "0", "false", "no"]);

export const LANDED_EXPENSE_TYPE_BACKFILL_NAMES = [
    "Shipping Lines THC Fee",
    "Storage Fee",
    "Storage Fees",
    "Custom SOP",
    "Processing Fee",
    "Documentation",
    "Local Trucking",
    "Customs Handling Charges",
    "Customs OT",
    "Xray Charges",
    "InsuranceInFreight",
    "Brokerage Fee",
    "Wharfage Due",
    "Arrastre Charge",
    "Freight / Logistics",
    "QA Testing Fees",
    "Bad Order Write-offs",
] as const;

export type DirectusRecord = Record<string, unknown>;

export type LandedExpenseTypeRecord = DirectusRecord & {
    id?: number | string | null;
    overhead_name?: string | null;
    normalized_name?: string | null;
    coa_id?: unknown;
    description?: string | null;
    is_active?: boolean | number | string | null;
    is_landed?: boolean | number | string | null;
    created_by?: unknown;
    created_at?: string | null;
    updated_by?: unknown;
    updated_at?: string | null;
};

export type ChartOfAccountRecord = DirectusRecord & {
    coa_id?: number | string | null;
    gl_code?: string | null;
    account_title?: string | null;
    account_type?: unknown;
    status?: unknown;
    is_active?: unknown;
};

export type AccountTypeRecord = DirectusRecord & {
    id?: number | string | null;
    account_name?: string | null;
};

export type LandedExpenseChartAccount = {
    coaId: number;
    glCode: string | null;
    accountTitle: string;
    accountTypeName: string;
};

export type LandedExpenseType = {
    id: number;
    name: string;
    normalizedName: string;
    coaId: number | null;
    chartOfAccount: LandedExpenseChartAccount | null;
    description: string | null;
    isActive: boolean;
    createdBy: number | null;
    createdAt: string | null;
    updatedBy: number | null;
    updatedAt: string | null;
};

export type LandedExpenseTypeOption = {
    id: number;
    label: string;
    coaId: number;
};

export type LandedExpenseTypeInput = {
    name?: unknown;
    coaId?: unknown;
    description?: unknown;
    isActive?: unknown;
};

export class LandedExpenseTypeError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
        readonly details?: Record<string, unknown>,
    ) {
        super(message);
        this.name = "LandedExpenseTypeError";
    }
}

function isRecord(value: unknown): value is DirectusRecord {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function asPositiveId(value: unknown): number | null {
    const candidate = isRecord(value)
        ? value.id ?? value.coa_id ?? value.user_id
        : value;
    const parsed = typeof candidate === "number" ? candidate : Number(candidate);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function relationId(value: unknown): number | null {
    return asPositiveId(value);
}

export function parseBoolean(value: unknown, fallback: boolean): boolean {
    if (TRUE_VALUES.has(value)) return true;
    if (FALSE_VALUES.has(value)) return false;
    return fallback;
}

export function normalizeLandedExpenseTypeName(value: unknown): string {
    return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

export function landedExpenseTypeNameKey(value: unknown): string {
    return normalizeLandedExpenseTypeName(value).toLocaleLowerCase();
}

export function isLandedExpenseTypeActive(value: unknown): boolean {
    if (value === undefined || value === null || value === "") return true;
    return parseBoolean(value, true);
}

function isLanded(value: unknown): boolean {
    return parseBoolean(value, false);
}

function recordValue(value: unknown, keys: string[]): unknown {
    if (!isRecord(value)) return undefined;
    for (const key of keys) {
        if (value[key] !== undefined && value[key] !== null) return value[key];
    }
    return undefined;
}

function normalizeAccountStatus(value: unknown): string {
    return String(value ?? "").trim().toLocaleLowerCase();
}

function resolveAccountTypeName(value: unknown, accountTypes: Map<number, string>): string {
    if (isRecord(value)) {
        const name = recordValue(value, ["account_name", "name", "title"]);
        if (typeof name === "string") return name.trim();
    }
    const accountTypeId = asPositiveId(value);
    return accountTypeId ? accountTypes.get(accountTypeId) || "" : "";
}

function isEligibleAccountStatus(row: ChartOfAccountRecord): boolean {
    if (row.is_active !== undefined && row.is_active !== null) {
        return parseBoolean(row.is_active, false);
    }
    const status = normalizeAccountStatus(row.status);
    return !status || !INACTIVE_ACCOUNT_STATUSES.has(status);
}

async function directusJson<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!DIRECTUS_URL) {
        throw new LandedExpenseTypeError(500, "DIRECTUS_URL_MISSING", "Manufacturing Directus is not configured.");
    }

    const response = await fetch(`${DIRECTUS_URL}${path.startsWith("/") ? path : `/${path}`}`, {
        ...init,
        cache: "no-store",
        headers: { ...directusHeaders, ...(init.headers || {}) },
    });
    const body = await response.json().catch(() => null) as unknown;
    if (!response.ok) {
        const detail = isRecord(body) && typeof body.errors === "object"
            ? JSON.stringify(body.errors)
            : isRecord(body) && typeof body.error === "string"
                ? body.error
                : "";
        throw new LandedExpenseTypeError(
            response.status >= 400 && response.status < 600 ? response.status : 502,
            "DIRECTUS_REQUEST_FAILED",
            `Landed expense type request failed with HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : "."}`,
        );
    }
    return body as T;
}

function unwrapData<T>(body: unknown): T {
    if (isRecord(body) && body.data !== undefined) return body.data as T;
    return body as T;
}

export async function hasLandedExpenseTypeField(): Promise<boolean> {
    const body = await directusJson<{ data?: Array<{ field?: string }> }>("/fields/overhead_types");
    const fields = unwrapData<Array<{ field?: string }>>(body);
    return Array.isArray(fields) && fields.some(field => field.field === "is_landed");
}

export async function ensureLandedExpenseTypeField(): Promise<boolean> {
    if (await hasLandedExpenseTypeField()) return false;

    await directusJson("/fields/overhead_types", {
        method: "POST",
        body: JSON.stringify({
            field: "is_landed",
            type: "boolean",
            meta: {
                interface: "boolean",
                options: { label: "Landed Expense Type" },
                width: "half",
                readonly: false,
                hidden: false,
            },
            schema: {
                default_value: false,
                is_nullable: false,
            },
        }),
    });
    return true;
}

export async function backfillLandedExpenseTypes(): Promise<{ marked: number; names: string[] }> {
    const body = await directusJson<{ data?: LandedExpenseTypeRecord[] }>(
        "/items/overhead_types?fields=id,overhead_name,is_landed&limit=-1&sort=id",
    );
    const rows = unwrapData<LandedExpenseTypeRecord[]>(body);
    const wanted = new Set(LANDED_EXPENSE_TYPE_BACKFILL_NAMES.map(name => landedExpenseTypeNameKey(name)));
    const marked: string[] = [];

    for (const row of Array.isArray(rows) ? rows : []) {
        const id = asPositiveId(row.id);
        const name = normalizeLandedExpenseTypeName(row.overhead_name);
        if (!id || !name || !wanted.has(landedExpenseTypeNameKey(name)) || isLanded(row.is_landed)) continue;

        await directusJson(`/items/overhead_types/${encodeURIComponent(String(id))}`, {
            method: "PATCH",
            body: JSON.stringify({ is_landed: true }),
        });
        marked.push(name);
    }

    return { marked: marked.length, names: marked };
}

export async function loadLandedExpenseTypeRecords(): Promise<LandedExpenseTypeRecord[]> {
    if (!(await hasLandedExpenseTypeField())) {
        throw new LandedExpenseTypeError(
            409,
            "LANDED_EXPENSE_TYPE_SETUP_REQUIRED",
            "Landed Expense Types are not initialized in this environment. Run the setup first.",
        );
    }
    const body = await directusJson<{ data?: LandedExpenseTypeRecord[] }>(
        "/items/overhead_types?filter[is_landed][_eq]=true&fields=*,coa_id.*&limit=-1&sort=overhead_name,id",
    );
    const rows = unwrapData<LandedExpenseTypeRecord[]>(body);
    return Array.isArray(rows) ? rows : [];
}

async function loadChartOfAccountRows(): Promise<ChartOfAccountRecord[]> {
    const body = await directusJson<{ data?: ChartOfAccountRecord[] }>(
        "/items/chart_of_accounts?fields=coa_id,gl_code,account_title,account_type,status&limit=-1&sort=gl_code,coa_id",
    );
    const rows = unwrapData<ChartOfAccountRecord[]>(body);
    return Array.isArray(rows) ? rows : [];
}

async function loadAccountTypeRows(): Promise<AccountTypeRecord[]> {
    const body = await directusJson<{ data?: AccountTypeRecord[] }>(
        "/items/account_types?fields=id,account_name&limit=-1&sort=account_name,id",
    );
    const rows = unwrapData<AccountTypeRecord[]>(body);
    return Array.isArray(rows) ? rows : [];
}

export async function getEligibleLandedAccounts(): Promise<LandedExpenseChartAccount[]> {
    const [accountRows, typeRows] = await Promise.all([loadChartOfAccountRows(), loadAccountTypeRows()]);
    const accountTypes = new Map(
        typeRows
            .map(row => [asPositiveId(row.id), String(row.account_name || "").trim()] as const)
            .filter(([id, name]) => id !== null && name.length > 0),
    ) as Map<number, string>;

    return accountRows
        .map(row => {
            const coaId = asPositiveId(row.coa_id);
            const accountTypeName = resolveAccountTypeName(row.account_type, accountTypes);
            if (!coaId || !isEligibleAccountStatus(row) || !LANDED_ACCOUNT_TYPES.has(accountTypeName.toLocaleLowerCase())) {
                return null;
            }
            return {
                coaId,
                glCode: typeof row.gl_code === "string" && row.gl_code.trim() ? row.gl_code.trim() : null,
                accountTitle: String(row.account_title || "").trim() || `Account #${coaId}`,
                accountTypeName,
            } satisfies LandedExpenseChartAccount;
        })
        .filter((row): row is LandedExpenseChartAccount => row !== null);
}

function landedExpenseTypeFromRecord(
    record: LandedExpenseTypeRecord,
    accountMap?: Map<number, LandedExpenseChartAccount>,
): LandedExpenseType {
    const id = asPositiveId(record.id);
    if (!id) {
        throw new LandedExpenseTypeError(502, "INVALID_LANDED_EXPENSE_TYPE_RECORD", "Directus returned a landed expense type without a valid ID.");
    }

    const coaId = relationId(record.coa_id);
    const coaRecord = isRecord(record.coa_id) ? record.coa_id : null;
    const accountTypeRecord = coaRecord && isRecord(coaRecord.account_type) ? coaRecord.account_type : null;
    const relationCoa = coaRecord && coaId
        ? {
            coaId,
            glCode: typeof coaRecord.gl_code === "string" ? coaRecord.gl_code : null,
            accountTitle: String(coaRecord.account_title || coaRecord.account_name || `Account #${coaId}`),
            accountTypeName: String(accountTypeRecord?.account_name || ""),
        }
        : null;
    const coa = relationCoa || (coaId ? accountMap?.get(coaId) || {
        coaId,
        glCode: null,
        accountTitle: `Account #${coaId}`,
        accountTypeName: "Unavailable or inactive",
    } : null);

    return {
        id,
        name: normalizeLandedExpenseTypeName(record.overhead_name),
        normalizedName: landedExpenseTypeNameKey(record.overhead_name),
        coaId,
        chartOfAccount: coa,
        description: typeof record.description === "string" && record.description.trim() ? record.description.trim() : null,
        isActive: isLandedExpenseTypeActive(record.is_active),
        createdBy: relationId(record.created_by),
        createdAt: typeof record.created_at === "string" ? record.created_at : null,
        updatedBy: relationId(record.updated_by),
        updatedAt: typeof record.updated_at === "string" ? record.updated_at : null,
    };
}

export async function listLandedExpenseTypes(options: { includeInactive?: boolean } = {}): Promise<LandedExpenseType[]> {
    const rows = await loadLandedExpenseTypeRecords();
    const accountMap = new Map((await getEligibleLandedAccounts()).map(account => [account.coaId, account]));

    return rows
        .map(row => landedExpenseTypeFromRecord(row, accountMap))
        .filter(row => options.includeInactive || row.isActive);
}

export async function getLandedExpenseTypeOptions(): Promise<LandedExpenseTypeOption[]> {
    let types: LandedExpenseType[];
    try {
        types = await listLandedExpenseTypes({ includeInactive: false });
    } catch (error) {
        if (error instanceof LandedExpenseTypeError && error.code === "LANDED_EXPENSE_TYPE_SETUP_REQUIRED") {
            return [];
        }
        throw error;
    }

    const accounts = await getEligibleLandedAccounts();
    const eligibleAccountIds = new Set(accounts.map(account => account.coaId));

    return types
        .map(type => type.coaId && eligibleAccountIds.has(type.coaId)
            ? { id: type.id, label: type.name, coaId: type.coaId }
            : null)
        .filter((option): option is LandedExpenseTypeOption => option !== null && option.label.length > 0)
        .sort((left, right) => left.label.localeCompare(right.label));
}

async function assertEligibleLandedCoa(coaId: number): Promise<LandedExpenseChartAccount> {
    const accounts = await getEligibleLandedAccounts();
    const account = accounts.find(candidate => candidate.coaId === coaId);
    if (!account) {
        throw new LandedExpenseTypeError(
            400,
            "LANDED_EXPENSE_TYPE_COA_INVALID",
            "Select an active Current Asset or Current Liability clearing/accrual account.",
            { coaId },
        );
    }
    return account;
}

function validateName(value: unknown): string {
    const name = normalizeLandedExpenseTypeName(value);
    if (!name) throw new LandedExpenseTypeError(400, "LANDED_EXPENSE_TYPE_NAME_REQUIRED", "Landed Expense Type name is required.");
    if (name.length > 150) throw new LandedExpenseTypeError(400, "LANDED_EXPENSE_TYPE_NAME_TOO_LONG", "Landed Expense Type name must be 150 characters or fewer.");
    return name;
}

function validateDescription(value: unknown): string | null {
    if (value === undefined || value === null) return null;
    if (typeof value !== "string") throw new LandedExpenseTypeError(400, "LANDED_EXPENSE_TYPE_DESCRIPTION_INVALID", "Landed Expense Type description must be text.");
    const description = value.trim();
    if (description.length > 255) throw new LandedExpenseTypeError(400, "LANDED_EXPENSE_TYPE_DESCRIPTION_TOO_LONG", "Landed Expense Type description must be 255 characters or fewer.");
    return description || null;
}

async function assertUniqueName(name: string, currentId?: number): Promise<void> {
    const nameKey = landedExpenseTypeNameKey(name);
    const body = await directusJson<{ data?: LandedExpenseTypeRecord[] }>(
        "/items/overhead_types?fields=id,overhead_name&limit=-1",
    );
    const rows = unwrapData<LandedExpenseTypeRecord[]>(body);
    const duplicate = (Array.isArray(rows) ? rows : []).find(row => {
        const id = asPositiveId(row.id);
        return id !== currentId && landedExpenseTypeNameKey(row.overhead_name) === nameKey;
    });
    if (duplicate) {
        throw new LandedExpenseTypeError(
            409,
            "LANDED_EXPENSE_TYPE_NAME_EXISTS",
            `Expense Type "${name}" already exists. Edit or reactivate the existing record instead.`,
            { existingId: asPositiveId(duplicate.id) },
        );
    }
}

export async function createLandedExpenseType(input: LandedExpenseTypeInput, actorId: number): Promise<LandedExpenseType> {
    const name = validateName(input.name);
    const coaId = asPositiveId(input.coaId);
    if (!coaId) throw new LandedExpenseTypeError(400, "LANDED_EXPENSE_TYPE_COA_REQUIRED", "A clearing or accrual GL account is required for every Landed Expense Type.");
    await assertUniqueName(name);
    const account = await assertEligibleLandedCoa(coaId);

    const body = await directusJson<{ data?: LandedExpenseTypeRecord }>("/items/overhead_types", {
        method: "POST",
        body: JSON.stringify({
            overhead_name: name,
            normalized_name: landedExpenseTypeNameKey(name),
            coa_id: coaId,
            description: validateDescription(input.description),
            is_active: true,
            is_landed: true,
            created_by: actorId,
            created_at: nowUtcSql(),
        }),
    });
    const row = unwrapData<LandedExpenseTypeRecord>(body);
    if (!isRecord(row)) {
        throw new LandedExpenseTypeError(502, "LANDED_EXPENSE_TYPE_CREATE_EMPTY", "Directus did not return the created Landed Expense Type.");
    }
    return { ...landedExpenseTypeFromRecord(row, new Map([[account.coaId, account]])), chartOfAccount: account };
}

export async function updateLandedExpenseType(id: number, input: LandedExpenseTypeInput, actorId: number): Promise<LandedExpenseType> {
    const recordBody = await directusJson<{ data?: LandedExpenseTypeRecord }>(`/items/overhead_types/${encodeURIComponent(String(id))}?fields=*,coa_id.*`);
    const current = unwrapData<LandedExpenseTypeRecord>(recordBody);
    if (!isRecord(current) || !isLanded(current.is_landed)) {
        throw new LandedExpenseTypeError(404, "LANDED_EXPENSE_TYPE_NOT_FOUND", "Landed Expense Type was not found.");
    }

    const name = validateName(input.name ?? current.overhead_name);
    const currentCoaId = relationId(current.coa_id);
    const requestedCoaId = input.coaId === undefined ? currentCoaId : asPositiveId(input.coaId);
    const isActive = input.isActive === undefined ? isLandedExpenseTypeActive(current.is_active) : parseBoolean(input.isActive, false);

    await assertUniqueName(name, id);
    let account: LandedExpenseChartAccount | null = null;
    if (isActive) {
        if (!requestedCoaId) throw new LandedExpenseTypeError(400, "LANDED_EXPENSE_TYPE_COA_REQUIRED", "An active Landed Expense Type must have a clearing or accrual GL account.");
        account = await assertEligibleLandedCoa(requestedCoaId);
    } else if (requestedCoaId) {
        account = await getEligibleLandedAccounts().then(accounts => accounts.find(candidate => candidate.coaId === requestedCoaId) || null);
    }

    const body2 = await directusJson<{ data?: LandedExpenseTypeRecord }>(`/items/overhead_types/${encodeURIComponent(String(id))}`, {
        method: "PATCH",
        body: JSON.stringify({
            overhead_name: name,
            normalized_name: landedExpenseTypeNameKey(name),
            coa_id: requestedCoaId,
            description: validateDescription(input.description),
            is_active: isActive,
            is_landed: true,
            updated_by: actorId,
            updated_at: nowUtcSql(),
        }),
    });
    const row = unwrapData<LandedExpenseTypeRecord>(body2);
    if (!isRecord(row)) {
        throw new LandedExpenseTypeError(502, "LANDED_EXPENSE_TYPE_UPDATE_EMPTY", "Directus did not return the updated Landed Expense Type.");
    }
    return {
        ...landedExpenseTypeFromRecord(row, account ? new Map([[account.coaId, account]]) : undefined),
        chartOfAccount: account || null,
    };
}
