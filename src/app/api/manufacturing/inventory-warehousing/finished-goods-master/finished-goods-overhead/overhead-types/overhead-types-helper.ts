import {
    createLegacyOverheadType,
    getEligibleExpenseAccounts,
    listExpenseTypes,
} from "@/app/api/manufacturing/expense-types/_domain";

export async function fetchAllOverheadTypes(): Promise<unknown[]> {
    const [types, accounts] = await Promise.all([
        listExpenseTypes({ status: "active" }),
        getEligibleExpenseAccounts(),
    ]);
    const eligibleAccountIds = new Set(accounts.map(account => account.coaId));

    return types
        .filter(type => type.coaId && eligibleAccountIds.has(type.coaId) && type.name.length > 0)
        .sort((left, right) => left.name.localeCompare(right.name))
        .map(type => ({
            id: type.id,
            overhead_name: type.name,
            coa_id: type.chartOfAccount
                ? {
                    coa_id: type.chartOfAccount.coaId,
                    gl_code: type.chartOfAccount.glCode || undefined,
                    account_title: type.chartOfAccount.accountTitle,
                }
                : type.coaId,
            description: type.description,
            is_active: true,
        }));
}

export async function createOverheadType(data: { name: string; coa_id?: number | null; description?: string; created_by?: number | null }): Promise<unknown> {
    if (!data.created_by) throw new Error("A valid administrator session is required.");
    return createLegacyOverheadType({
        name: data.name,
        coaId: data.coa_id || 0,
        description: data.description,
        actorId: data.created_by,
    });
}
