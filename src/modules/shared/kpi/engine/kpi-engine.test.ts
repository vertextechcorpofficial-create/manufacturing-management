import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, it } from "node:test";
import ts from "typescript";
import type { KpiTargetVersionRecord } from "../types";

const SRC_ROOT = path.resolve(process.cwd(), "src");
const moduleCache = new Map<string, Record<string, unknown>>();

function loadTsModule<T = Record<string, unknown>>(absFilePath: string): T {
    const normalized = path.normalize(absFilePath);
    const cached = moduleCache.get(normalized);
    if (cached) return cached as T;

    const source = fs.readFileSync(normalized, "utf8");
    const compiled = ts.transpileModule(source, {
        compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.CommonJS,
            esModuleInterop: true,
        },
        fileName: normalized,
    }).outputText;

    const mod: { exports: Record<string, unknown> } = { exports: {} };
    moduleCache.set(normalized, mod.exports);

    const localRequire = (specifier: string): unknown => {
        let resolvedBase: string | null = null;
        if (specifier.startsWith("@/")) {
            resolvedBase = path.join(SRC_ROOT, specifier.slice(2));
        } else if (specifier.startsWith(".")) {
            resolvedBase = path.resolve(path.dirname(normalized), specifier);
        }
        if (resolvedBase) {
            const candidates = [
                resolvedBase,
                `${resolvedBase}.ts`,
                `${resolvedBase}.tsx`,
                path.join(resolvedBase, "index.ts"),
            ];
            for (const candidate of candidates) {
                if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
                    return loadTsModule(candidate);
                }
            }
        }
        throw new Error(`Unexpected runtime import in unit test: ${specifier}`);
    };

    vm.runInNewContext(compiled, {
        module: mod,
        exports: mod.exports,
        require: localRequire,
        console,
        Intl,
        Date,
        Math,
        Number,
        String,
        Boolean,
        Array,
        Object,
        Map,
        Set,
        RegExp,
        Error,
        URL,
        URLSearchParams,
    });
    moduleCache.set(normalized, mod.exports);
    return mod.exports as T;
}

const ENGINE_DIR = path.join(SRC_ROOT, "modules", "shared", "kpi", "engine");

const datetimeWindow = loadTsModule<typeof import("./datetime-window")>(
    path.join(ENGINE_DIR, "datetime-window.ts")
);
const targetEvaluator = loadTsModule<typeof import("./target-evaluator")>(
    path.join(ENGINE_DIR, "target-evaluator.ts")
);
const kpiRegistry = loadTsModule<typeof import("./kpi-registry")>(
    path.join(ENGINE_DIR, "kpi-registry.ts")
);

function makeVersion(overrides: Partial<KpiTargetVersionRecord>): KpiTargetVersionRecord {
    return {
        versionId: 1,
        kpiId: 10,
        versionNo: 1,
        status: "APPROVED",
        targetValue: 98,
        warningThreshold: 95,
        criticalThreshold: 90,
        baselineValue: null,
        slaHours: null,
        parametersJson: null,
        effectiveFrom: "2026-01-01",
        derivedEffectiveTo: null,
        supersedesVersionId: null,
        isBackdatedOverride: false,
        backdateJustification: null,
        changeReason: "Initial target",
        requestedBy: 100,
        requestedByName: "Alice",
        approvedBy: 200,
        approvedByName: "Bob",
        approvedAt: "2026-01-01 00:00:00",
        rejectedBy: null,
        rejectedByName: null,
        rejectedAt: null,
        rejectionReason: null,
        createdAt: "2026-01-01 00:00:00",
        createdBy: 100,
        updatedAt: null,
        updatedBy: null,
        ...overrides,
    };
}

describe("KPI Target History & Effective-Date Resolution", () => {
    it("derives implicit effective end dates without marking prior versions SUPERSEDED", () => {
        const v1 = makeVersion({ versionId: 1, versionNo: 1, targetValue: 96, effectiveFrom: "2026-01-01" });
        const v2 = makeVersion({ versionId: 2, versionNo: 2, targetValue: 98, effectiveFrom: "2026-07-01" });
        const draft = makeVersion({
            versionId: 3,
            versionNo: 3,
            status: "DRAFT",
            targetValue: 99,
            effectiveFrom: "2026-04-01",
        });

        const derived = targetEvaluator.attachDerivedEffectiveEndDates([v1, v2, draft]);
        const d1 = derived.find((v) => v.versionId === 1)!;
        const d2 = derived.find((v) => v.versionId === 2)!;
        const d3 = derived.find((v) => v.versionId === 3)!;

        assert.equal(d1.derivedEffectiveTo, "2026-06-30");
        assert.equal(d2.derivedEffectiveTo, null);
        assert.equal(d3.derivedEffectiveTo, null);

        // Historical period resolves v1 (96), later period resolves v2 (98); draft is ignored
        assert.equal(targetEvaluator.resolveApprovedTargetAsOf(derived, "2026-05-15")?.versionId, 1);
        assert.equal(targetEvaluator.resolveApprovedTargetAsOf(derived, "2026-06-30")?.versionId, 1);
        assert.equal(targetEvaluator.resolveApprovedTargetAsOf(derived, "2026-07-01")?.versionId, 2);
        assert.equal(targetEvaluator.resolveApprovedTargetAsOf(derived, "2025-12-31"), null);
    });

    it("steps trend targets cleanly across version boundary dates", () => {
        const versions = [
            makeVersion({ versionId: 1, versionNo: 1, targetValue: 95, effectiveFrom: "2026-01-01" }),
            makeVersion({ versionId: 2, versionNo: 2, targetValue: 98, effectiveFrom: "2026-06-15" }),
        ];

        const stepped = targetEvaluator.attachSteppedTargetsToTrend(
            [
                { bucketKey: "b1", label: "Jun 10", bucketEndDate: "2026-06-10", actual: 96 },
                { bucketKey: "b2", label: "Jun 15", bucketEndDate: "2026-06-15", actual: 97 },
            ],
            versions,
            "NUMERIC_MIN"
        );

        assert.equal(stepped[0].target, 95);
        assert.equal(stepped[1].target, 98);
    });

    it("evaluates higher-is-better, lower-is-better, baseline, and unconfigured rules strictly", () => {
        const minTarget = makeVersion({ targetValue: 98, warningThreshold: 95 });
        assert.equal(
            targetEvaluator.evaluateKpiStatus({
                actualValue: 98.5,
                direction: "HIGHER_IS_BETTER",
                targetType: "NUMERIC_MIN",
                targetVersion: minTarget,
                dataError: null,
            }).status,
            "achieved"
        );
        assert.equal(
            targetEvaluator.evaluateKpiStatus({
                actualValue: 96,
                direction: "HIGHER_IS_BETTER",
                targetType: "NUMERIC_MIN",
                targetVersion: minTarget,
                dataError: null,
            }).status,
            "warning"
        );
        assert.equal(
            targetEvaluator.evaluateKpiStatus({
                actualValue: 92,
                direction: "HIGHER_IS_BETTER",
                targetType: "NUMERIC_MIN",
                targetVersion: minTarget,
                dataError: null,
            }).status,
            "missed"
        );

        // Lower-is-better (rejection <= 1%, warning <= 1.5%)
        const maxTarget = makeVersion({ targetValue: 1, warningThreshold: 1.5 });
        assert.equal(
            targetEvaluator.evaluateKpiStatus({
                actualValue: 0.8,
                direction: "LOWER_IS_BETTER",
                targetType: "NUMERIC_MAX",
                targetVersion: maxTarget,
                dataError: null,
            }).status,
            "achieved"
        );
        assert.equal(
            targetEvaluator.evaluateKpiStatus({
                actualValue: 1.3,
                direction: "LOWER_IS_BETTER",
                targetType: "NUMERIC_MAX",
                targetVersion: maxTarget,
                dataError: null,
            }).status,
            "warning"
        );

        // Missing target -> not_configured (never achieved/missed)
        assert.equal(
            targetEvaluator.evaluateKpiStatus({
                actualValue: 99,
                direction: "HIGHER_IS_BETTER",
                targetType: "BASELINE",
                targetVersion: null,
                dataError: null,
            }).status,
            "not_configured"
        );

        // Null actual -> no_data
        assert.equal(
            targetEvaluator.evaluateKpiStatus({
                actualValue: null,
                direction: "HIGHER_IS_BETTER",
                targetType: "NUMERIC_MIN",
                targetVersion: minTarget,
                dataError: null,
            }).status,
            "no_data"
        );
    });
});

describe("Downtime Merging, Clipping, Due-Date Cohort & Meter Bracketing", () => {
    it("merges overlapping asset downtime intervals and clips to scheduled window", () => {
        const merged = datetimeWindow.mergeIntervals([
            { startMs: 0, endMs: 3_600_000 * 3 },
            { startMs: 3_600_000 * 2, endMs: 3_600_000 * 5 },
            { startMs: 3_600_000 * 6, endMs: 3_600_000 * 8 },
        ]);
        assert.equal(merged.length, 2);
        assert.equal(merged[0].endMs, 3_600_000 * 5);

        // Clipped against a 4-hour production window [1h..5h] -> exactly 4h (never > window!)
        const clippedHrs = datetimeWindow.sumClippedHours(merged, [
            { startMs: 3_600_000 * 1, endMs: 3_600_000 * 5 },
        ]);
        assert.equal(clippedHrs, 4);
    });

    it("evaluates due-date cohort timeliness including open overdue items once", () => {
        const day1Start = Date.UTC(2026, 5, 1, 0, 0, 0);
        const day2End = Date.UTC(2026, 5, 2, 23, 59, 59);
        const slaHours = 24;

        // Created Jun 1 08:00 -> due Jun 2 08:00 (inside period) -> still open => inCohort=true, onTime=false
        const openLate = datetimeWindow.evaluateDueDateCohortItem({
            startMs: Date.UTC(2026, 5, 1, 8, 0, 0),
            completedMs: null,
            slaHours,
            periodStartMs: day1Start,
            periodEndMs: day2End,
        });
        assert.equal(openLate.inCohort, true);
        assert.equal(openLate.onTime, false);

        // Same open item evaluated in a later period (Jun 3..Jun 4) => NOT double-counted!
        const nextPeriod = datetimeWindow.evaluateDueDateCohortItem({
            startMs: Date.UTC(2026, 5, 1, 8, 0, 0),
            completedMs: null,
            slaHours,
            periodStartMs: Date.UTC(2026, 5, 3, 0, 0, 0),
            periodEndMs: Date.UTC(2026, 5, 4, 23, 59, 59),
        });
        assert.equal(nextPeriod.inCohort, false);

        // Posted within SLA => inCohort=true, onTime=true
        const onTime = datetimeWindow.evaluateDueDateCohortItem({
            startMs: Date.UTC(2026, 5, 1, 8, 0, 0),
            completedMs: Date.UTC(2026, 5, 2, 7, 30, 0),
            slaHours,
            periodStartMs: day1Start,
            periodEndMs: day2End,
        });
        assert.equal(onTime.inCohort, true);
        assert.equal(onTime.onTime, true);
    });

    it("computes bracketing meter delta and rejects meter resets", () => {
        const start = Date.UTC(2026, 5, 1, 0, 0, 0);
        const end = Date.UTC(2026, 5, 30, 23, 59, 59);

        const validRes = datetimeWindow.computeBracketingMeterDelta(
            [
                { readingMs: Date.UTC(2026, 4, 31, 22, 0, 0), value: 1000 },
                { readingMs: Date.UTC(2026, 5, 15, 12, 0, 0), value: 1250 },
                { readingMs: Date.UTC(2026, 5, 30, 20, 0, 0), value: 1450 },
            ],
            start,
            end
        );
        assert.equal(validRes.valid, true);
        assert.equal(validRes.delta, 450);

        const resetRes = datetimeWindow.computeBracketingMeterDelta(
            [
                { readingMs: Date.UTC(2026, 4, 31, 22, 0, 0), value: 1000 },
                { readingMs: Date.UTC(2026, 5, 20, 12, 0, 0), value: 120 },
            ],
            start,
            end
        );
        assert.equal(resetRes.valid, false);
        assert.equal(resetRes.resetDetected, true);
        assert.equal(resetRes.delta, null);
    });

    it("converts Asia/Manila wall-clock boundaries cleanly to UTC SQL", () => {
        assert.equal(
            datetimeWindow.zonedWallClockToUtcSql("2026-06-01", "00:00:00", "Asia/Manila"),
            "2026-05-31 16:00:00"
        );
        assert.equal(
            datetimeWindow.zonedWallClockToUtcSql("2026-06-01", "23:59:59", "Asia/Manila"),
            "2026-06-01 15:59:59"
        );
    });
});

describe("Registry Integrity", () => {
    it("keeps PPPA and FPBR unique with all 26 active KPIs registered", () => {
        assert.equal(kpiRegistry.KPI_REGISTRY.length, 26);
        assert.equal(kpiRegistry.getRegistryEntry("mfg_pppa")?.isMotherKpi, true);
        assert.equal(kpiRegistry.getRegistryEntry("rnd_fpbr")?.isMotherKpi, true);
        assert.equal(kpiRegistry.getRegistryEntry("nonexistent_key"), null);
    });
});
