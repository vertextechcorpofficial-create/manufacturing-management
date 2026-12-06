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

export type LandedGLAccount = LandedExpenseChartAccount;

export type LandedExpenseTypeFormValues = {
    name: string;
    coaId: string;
    description: string;
    isActive: boolean;
};

export type LandedExpenseTypesPayload = {
    data: LandedExpenseType[];
    needsSetup?: boolean;
};
