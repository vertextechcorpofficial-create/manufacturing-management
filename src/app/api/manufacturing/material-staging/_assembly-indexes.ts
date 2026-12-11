export function groupMaterialsByJobOrder<T>(
    materials: readonly T[],
    getJobOrderId: (material: T) => number
): Map<number, T[]> {
    const materialsByJobOrder = new Map<number, T[]>();
    for (const material of materials) {
        const jobOrderId = getJobOrderId(material);
        const rows = materialsByJobOrder.get(jobOrderId) || [];
        rows.push(material);
        materialsByJobOrder.set(jobOrderId, rows);
    }
    return materialsByJobOrder;
}

interface IndexedAllocation<T> {
    allocation: T;
    order: number;
}

export interface MaterialAllocationIndexes<T> {
    byMaterialId: Map<number, IndexedAllocation<T>[]>;
    withoutMaterialByJobOrderProduct: Map<string, IndexedAllocation<T>[]>;
}

function jobOrderProductKey(jobOrderId: number, productId: number): string {
    return `${jobOrderId}:${productId}`;
}

export function indexAllocationsByMaterial<T>(
    allocationsByJobOrder: ReadonlyMap<number, readonly T[]>,
    getMaterialId: (allocation: T) => number,
    getProductId: (allocation: T) => number
): MaterialAllocationIndexes<T> {
    const byMaterialId = new Map<number, IndexedAllocation<T>[]>();
    const withoutMaterialByJobOrderProduct = new Map<string, IndexedAllocation<T>[]>();

    for (const [jobOrderId, allocations] of allocationsByJobOrder) {
        allocations.forEach((allocation, order) => {
            const materialId = getMaterialId(allocation);
            const indexedAllocation = { allocation, order };
            if (materialId > 0) {
                const rows = byMaterialId.get(materialId) || [];
                rows.push(indexedAllocation);
                byMaterialId.set(materialId, rows);
                return;
            }

            const productId = getProductId(allocation);
            if (productId > 0) {
                const key = jobOrderProductKey(jobOrderId, productId);
                const rows = withoutMaterialByJobOrderProduct.get(key) || [];
                rows.push(indexedAllocation);
                withoutMaterialByJobOrderProduct.set(key, rows);
            }
        });
    }

    return { byMaterialId, withoutMaterialByJobOrderProduct };
}

export function getAllocationsForMaterialGroup<T>(
    indexes: MaterialAllocationIndexes<T>,
    jobOrderId: number,
    materialIds: readonly number[],
    productId: number
): T[] {
    const matches: IndexedAllocation<T>[] = [];
    for (const materialId of new Set(materialIds)) {
        matches.push(...(indexes.byMaterialId.get(materialId) || []));
    }
    matches.push(...(indexes.withoutMaterialByJobOrderProduct.get(jobOrderProductKey(jobOrderId, productId)) || []));
    matches.sort((left, right) => left.order - right.order);
    return matches.map(({ allocation }) => allocation);
}
