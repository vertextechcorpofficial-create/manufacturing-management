import test from "node:test";
import assert from "node:assert/strict";
import {
    computePhpEquivalent,
    meanOf,
    medianOf,
    minMaxDecimal,
    percentChange,
    percentRatio,
    spreadPctOf,
} from "./_median";

test("medianOf handles empty, single, odd, even, duplicates, and 4-dp half-up rounding", () => {
    assert.equal(medianOf([]), null);
    assert.equal(medianOf(["88.1234"]), "88.1234");
    assert.equal(medianOf(["100", "50", "75"]), "75.0000");
    assert.equal(medianOf(["10", "20", "30", "40"]), "25.0000");
    assert.equal(medianOf(["50", "50", "50", "120"]), "50.0000");
    // Half-up midpoint: (10.0001 + 10.0002) / 2 = 10.00015 -> 10.0002
    assert.equal(medianOf(["10.0001", "10.0002"]), "10.0002");
    // Large decimal strings stay exact without float precision loss
    assert.equal(
        medianOf(["999999999999999.0001", "999999999999999.0003"]),
        "999999999999999.0002"
    );
    // Rejects invalid inputs cleanly
    assert.equal(medianOf(["10", "not-a-number"]), null);
});

test("meanOf computes arithmetic mean rounded half-up to 4 dp", () => {
    assert.equal(meanOf([]), null);
    assert.equal(meanOf(["10", "20", "30"]), "20.0000");
    assert.equal(meanOf(["1", "1", "2"]), "1.3333");
    assert.equal(meanOf(["10", "bad"]), null);
});

test("computePhpEquivalent multiplies amount and FX rate rounded half-up to 4 dp", () => {
    assert.equal(computePhpEquivalent("0.0785", "58.25"), "4.5726");
    assert.equal(computePhpEquivalent("1.08", "58.250000"), "62.9100");
    assert.equal(computePhpEquivalent("0", "58.25"), null);
    assert.equal(computePhpEquivalent("10", "0"), null);
    assert.equal(computePhpEquivalent("", "58.25"), null);
});

test("spreadPctOf, minMaxDecimal, percentChange, and percentRatio handle zero denominators safely", () => {
    assert.deepEqual(minMaxDecimal(["250.5", "88", "142.25"]), {
        min: "88.0000",
        max: "250.5000",
    });
    assert.equal(minMaxDecimal([]), null);
    assert.equal(spreadPctOf("59.8000", "68.4000"), "14.38");
    assert.equal(spreadPctOf("0", "68.4000"), null);
    assert.equal(percentRatio("50", "200"), "25.00");
    assert.equal(percentRatio("50", "0"), null);
    assert.equal(percentChange("110", "100"), "10.00");
    assert.equal(percentChange("95", "100"), "-5.00");
    assert.equal(percentChange("100", "0"), null);
});
