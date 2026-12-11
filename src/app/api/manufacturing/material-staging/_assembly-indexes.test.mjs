import assert from "node:assert/strict";
import {
    getAllocationsForMaterialGroup,
    groupMaterialsByJobOrder,
    indexAllocationsByMaterial
} from "./_assembly-indexes.ts";

const materials = [
    { id: 101, job_order_id: 1 },
    { id: 102, job_order_id: 1 },
    { id: 201, job_order_id: 2 }
];
const materialsByJobOrder = groupMaterialsByJobOrder(materials, (material) => material.job_order_id);
assert.deepEqual(materialsByJobOrder.get(1), materials.slice(0, 2));
assert.deepEqual(materialsByJobOrder.get(2), [materials[2]]);

const allocationA = { jo_material_id: 101, product_id: 8, allocation_id: "a" };
const allocationFallback = { jo_material_id: 0, product_id: 8, allocation_id: "fallback" };
const allocationB = { jo_material_id: 102, product_id: 8, allocation_id: "b" };
const allocationsByJobOrder = new Map([
    [1, [allocationA, allocationFallback, allocationB, { jo_material_id: 103, product_id: 9, allocation_id: "other-product" }]],
    [2, [{ jo_material_id: 0, product_id: 8, allocation_id: "other-job-order" }]]
]);
const allocationIndexes = indexAllocationsByMaterial(
    allocationsByJobOrder,
    (allocation) => allocation.jo_material_id,
    (allocation) => allocation.product_id
);
assert.deepEqual(
    getAllocationsForMaterialGroup(allocationIndexes, 1, [101, 102, 101], 8),
    [allocationA, allocationFallback, allocationB]
);

console.log("material-staging assembly index assertions passed");
