import test from "node:test";
import assert from "node:assert/strict";
import {
    computePayloadHash,
    computePreviewHash,
    medianOf,
    minMaxDecimal,
    percentChange,
    percentRatio,
    pickLatestSample,
    serializeCsvCell,
    subtractMonthsClamped,
    weightedAverage,
} from "./_median";

test("medianOf handles empty, single, odd, even, duplicates, and 4-dp half-up rounding", () => {
    assert.equal(medianOf([]), null);
    assert.equal(medianOf(["88.1234"]), "88.1234");
    assert.equal(medianOf(["100", "50", "75"]), "75.0000");
    assert.equal(medianOf(["10", "20", "30", "40"]), "25.0000");
    assert.equal(medianOf(["50", "50", "50", "120"]), "50.0000");
    // Half-up midpoint: (10.0001 + 10.0002) / 2 = 10.00015 -> 10.0002
    assert.equal(medianOf(["10.0001", "10.0002"]), "10.0002");
    // Large decimal(65,4) strings stay exact without float precision loss
    assert.equal(
        medianOf(["999999999999999.0001", "999999999999999.0003"]),
        "999999999999999.0002"
    );
    // Rejects invalid inputs cleanly
    assert.equal(medianOf(["10", "not-a-number"]), null);
});

test("weightedAverage computes quantity-weighted average rounded half-up to 4 dp", () => {
    assert.equal(weightedAverage([]), null);
    // (1 * 100 + 99 * 200) / 100 = 199.0000
    assert.equal(
        weightedAverage([
            { qty: "1.000000", cost: "100.0000" },
            { qty: "99.000000", cost: "200.0000" },
        ]),
        "199.0000"
    );
    // Rejects zero quantity
    assert.equal(weightedAverage([{ qty: "0", cost: "100.0000" }]), null);
});

test("minMaxDecimal, percentChange, and percentRatio handle zero denominators safely", () => {
    assert.deepEqual(minMaxDecimal(["250.5", "88", "142.25"]), {
        min: "88.0000",
        max: "250.5000",
    });
    assert.equal(minMaxDecimal([]), null);
    assert.equal(percentRatio("50", "200"), "25.00");
    assert.equal(percentRatio("50", "0"), null); // Free-of-charge PO line -> "-"
    assert.equal(percentChange("110", "100"), "10.00");
    assert.equal(percentChange("95", "100"), "-5.00");
    assert.equal(percentChange("100", "0"), null);
});

test("subtractMonthsClamped matches MySQL INTERVAL month-end clamping and leap years", () => {
    // 2026-12-31 08:00:00 - 6 months -> 2026-06-30 08:00:00 (NOT July 1)
    const dec31 = new Date("2026-12-31T08:00:00.000Z");
    assert.equal(subtractMonthsClamped(dec31, 6).toISOString(), "2026-06-30T08:00:00.000Z");

    // Leap year: 2024-03-31 - 1 month -> 2024-02-29
    const mar31Leap = new Date("2024-03-31T14:30:15.000Z");
    assert.equal(subtractMonthsClamped(mar31Leap, 1).toISOString(), "2024-02-29T14:30:15.000Z");

    // Non-leap year: 2025-03-31 - 1 month -> 2025-02-28
    const mar31NonLeap = new Date("2025-03-31T14:30:15.000Z");
    assert.equal(subtractMonthsClamped(mar31NonLeap, 1).toISOString(), "2025-02-28T14:30:15.000Z");

    // 12 months back
    const exact12 = new Date("2026-12-03T08:00:00.000Z");
    assert.equal(subtractMonthsClamped(exact12, 12).toISOString(), "2025-12-03T08:00:00.000Z");
});

test("pickLatestSample breaks identical finalized_at_utc ties by higher allocationId", () => {
    const tie = pickLatestSample([
        { finalizedAtUtc: "2026-11-20 04:00:00", allocationId: 101 },
        { finalizedAtUtc: "2026-11-20 04:00:00", allocationId: 205 },
        { finalizedAtUtc: "2026-11-19 23:59:59", allocationId: 999 },
    ]);
    assert.equal(tie?.allocationId, 205);
    assert.equal(pickLatestSample([]), null);
});

test("computePreviewHash changes if sample set, cost, or quantity changes even with identical median", () => {
    const base = computePreviewHash({
        items: [
            {
                productId: 10,
                median: "100.0000",
                samples: [
                    { allocationId: 1, landedUnitCost: "90.0000", eligibleQuantity: "50.000000" },
                    { allocationId: 2, landedUnitCost: "100.0000", eligibleQuantity: "50.000000" },
                    { allocationId: 3, landedUnitCost: "110.0000", eligibleQuantity: "50.000000" },
                ],
            },
        ],
        windowMonths: 12,
        windowFromUtc: "2025-12-04 00:00:00",
        windowToUtc: "2026-12-04 00:00:00",
    });

    // Adding a new sample equal to the median leaves the median at 100.0000, MUST change hash
    const withExtraSample = computePreviewHash({
        items: [
            {
                productId: 10,
                median: "100.0000",
                samples: [
                    { allocationId: 1, landedUnitCost: "90.0000", eligibleQuantity: "50.000000" },
                    { allocationId: 2, landedUnitCost: "100.0000", eligibleQuantity: "50.000000" },
                    { allocationId: 3, landedUnitCost: "110.0000", eligibleQuantity: "50.000000" },
                    { allocationId: 4, landedUnitCost: "100.0000", eligibleQuantity: "50.000000" },
                ],
            },
        ],
        windowMonths: 12,
        windowFromUtc: "2025-12-04 00:00:00",
        windowToUtc: "2026-12-04 00:00:00",
    });
    assert.notEqual(base, withExtraSample);

    // Changing only quantity (drives weighted average) MUST change hash
    const withChangedQty = computePreviewHash({
        items: [
            {
                productId: 10,
                median: "100.0000",
                samples: [
                    { allocationId: 1, landedUnitCost: "90.0000", eligibleQuantity: "500.000000" },
                    { allocationId: 2, landedUnitCost: "100.0000", eligibleQuantity: "50.000000" },
                    { allocationId: 3, landedUnitCost: "110.0000", eligibleQuantity: "50.000000" },
                ],
            },
        ],
        windowMonths: 12,
        windowFromUtc: "2025-12-04 00:00:00",
        windowToUtc: "2026-12-04 00:00:00",
    });
    assert.notEqual(base, withChangedQty);

    // Order-independent across input arrays
    const reordered = computePreviewHash({
        items: [
            {
                productId: 10,
                median: "100.0000",
                samples: [
                    { allocationId: 3, landedUnitCost: "110.0000", eligibleQuantity: "50.000000" },
                    { allocationId: 1, landedUnitCost: "90.0000", eligibleQuantity: "50.000000" },
                    { allocationId: 2, landedUnitCost: "100.0000", eligibleQuantity: "50.000000" },
                ],
            },
        ],
        windowMonths: 12,
        windowFromUtc: "2025-12-04 00:00:00",
        windowToUtc: "2026-12-04 00:00:00",
    });
    assert.equal(base, reordered);
});

test("computePayloadHash normalizes product order and distinguishes payload changes", () => {
    const h1 = computePayloadHash({
        productIds: [3, 1, 2],
        windowMonths: 12,
        windowToUtc: "2026-12-04 00:00:00",
        previewHash: "abc",
        remarks: "Q4 review",
    });
    const h2 = computePayloadHash({
        productIds: [1, 2, 3, 2],
        windowMonths: 12,
        windowToUtc: "2026-12-04 00:00:00",
        previewHash: "abc",
        remarks: "  Q4 review  ",
    });
    const h3 = computePayloadHash({
        productIds: [1, 2],
        windowMonths: 12,
        windowToUtc: "2026-12-04 00:00:00",
        previewHash: "abc",
        remarks: "Q4 review",
    });
    assert.equal(h1, h2);
    assert.notEqual(h1, h3);
});

test("serializeCsvCell guards text formulas while keeping negative numbers numeric", () => {
    assert.equal(serializeCsvCell("=SUM(A1:A2)"), `"'=SUM(A1:A2)"`);
    assert.equal(serializeCsvCell("+1+1"), `"'+1+1"`);
    assert.equal(serializeCsvCell("-Supplier"), `"'-Supplier"`);
    assert.equal(serializeCsvCell("@cmd"), `"'@cmd"`);
    // Negative numbers MUST stay numeric (no leading apostrophe)
    assert.equal(serializeCsvCell("-5.25", { numeric: true }), `"-5.25"`);
    assert.equal(serializeCsvCell(-12.5, { numeric: true }), `"-12.5"`);
    // Quotes are properly doubled
    assert.equal(serializeCsvCell(`Kraft "A" Box`), `"Kraft ""A"" Box"`);
    assert.equal(serializeCsvCell(null), `""`);
});
