import type {
    WorkCenter,
    AssetRecord,
    DepartmentRecord,
} from "@/modules/manufacturing-management/finished-goods-master/types";

export type { AssetRecord, DepartmentRecord };

export interface ProductionLineRecord {
    production_line_id: number;
    line_name: string;
    is_active?: boolean;
    created_at?: string | null;
    created_by?: number | null;
    updated_at?: string | null;
    updated_by?: number | null;
    deleted_at?: string | null;
    deleted_by?: number | null;
}

export interface WorkStationRecord extends WorkCenter {
    production_line_id?: number | null;
    production_line?: {
        production_line_id: number;
        line_name: string;
    } | null;
}
