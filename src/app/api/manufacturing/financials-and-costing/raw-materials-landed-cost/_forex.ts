import { nowUtcSql, parseUtc } from "@/lib/datetime";
import type { LiveForexCurrencyMeta, LiveForexPayload } from "./_types";

interface CachedLiveForex {
    base: string;
    date: string;
    ratesToBase: Record<string, number>;
    timestamp: number;
}

interface CachedCurrencyCatalog {
    currencies: LiveForexCurrencyMeta[];
    timestamp: number;
}

const liveForexCache = new Map<string, CachedLiveForex>();
let currencyCatalogCache: CachedCurrencyCatalog | null = null;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CATALOG_TTL_MS = 24 * 60 * 60 * 1000;

function extractNetworkErrorCode(err: unknown): string | null {
    if (!err || typeof err !== "object") return null;
    const rec = err as { code?: unknown; cause?: { code?: unknown } };
    if (typeof rec.cause?.code === "string") return rec.cause.code;
    if (typeof rec.code === "string") return rec.code;
    return null;
}

async function fetchWorldCurrencyCatalog(force = false): Promise<LiveForexCurrencyMeta[]> {
    const now = Date.now();
    if (!force && currencyCatalogCache && now - currencyCatalogCache.timestamp < CATALOG_TTL_MS) {
        return currencyCatalogCache.currencies;
    }

    const byCode = new Map<string, LiveForexCurrencyMeta>();

    const [flagdexResult, ecbNamesResult] = await Promise.allSettled([
        fetch("https://flagdex.net/api/v1/countries.json", {
            cache: "no-store",
            signal: AbortSignal.timeout(6000),
        }),
        fetch("https://api.frankfurter.app/currencies", {
            cache: "no-store",
            signal: AbortSignal.timeout(6000),
        }),
    ]);

    if (flagdexResult.status === "fulfilled" && flagdexResult.value.ok) {
        const raw = (await flagdexResult.value.json().catch(() => null)) as {
            countries?: Array<{
                currencies?: Array<{ code?: string; name?: string; symbol?: string }>;
            }>;
        } | null;
        for (const country of Array.isArray(raw?.countries) ? raw.countries : []) {
            for (const cur of Array.isArray(country.currencies) ? country.currencies : []) {
                const code = String(cur?.code || "").trim().toUpperCase();
                const name = String(cur?.name || "").trim();
                const symbol = cur?.symbol ? String(cur.symbol).trim() : null;
                if (!/^[A-Z]{3}$/.test(code) || !name) continue;
                if (!byCode.has(code)) {
                    byCode.set(code, { code, name, symbol });
                }
            }
        }
    }

    if (ecbNamesResult.status === "fulfilled" && ecbNamesResult.value.ok) {
        const names = (await ecbNamesResult.value.json().catch(() => null)) as Record<string, unknown> | null;
        if (names && typeof names === "object") {
            for (const [rawCode, rawName] of Object.entries(names)) {
                const code = rawCode.trim().toUpperCase();
                const name = typeof rawName === "string" ? rawName.trim() : "";
                if (!/^[A-Z]{3}$/.test(code) || !name) continue;
                if (!byCode.has(code)) {
                    byCode.set(code, { code, name, symbol: null });
                }
            }
        }
    }

    const list = Array.from(byCode.values()).sort((a, b) => a.code.localeCompare(b.code));
    if (list.length > 0) {
        currencyCatalogCache = { currencies: list, timestamp: now };
    }
    return list;
}

/**
 * Fetches live exchange rates relative to `base` in parallel (Frankfurter ECB + Open ER API
 * + jsDelivr CDN + Flagdex currency catalog). Returns `1 FOREIGN = X BASE`.
 * Throws a clear diagnostic error if all live providers fail (strictly no silent fallback).
 */
export async function fetchLiveForexRates(
    baseCurrency = "PHP",
    force = false
): Promise<LiveForexPayload> {
    const base = baseCurrency.toUpperCase().trim() || "PHP";
    const now = Date.now();
    const cached = liveForexCache.get(base);
    if (!force && cached && now - cached.timestamp < CACHE_TTL_MS) {
        const currencies = await fetchWorldCurrencyCatalog(false);
        return {
            base: cached.base,
            date: cached.date,
            ratesToBase: cached.ratesToBase,
            currencies,
            cached: true,
        };
    }

    const baseLower = base.toLowerCase();
    const errorCodes: string[] = [];

    const [catalogResult, ffAppResult, ffDevResult, erApiResult, cdnResult] =
        await Promise.allSettled([
            fetchWorldCurrencyCatalog(force),
            fetch(`https://api.frankfurter.app/latest?from=${encodeURIComponent(base)}`, {
                cache: "no-store",
                signal: AbortSignal.timeout(6000),
            }),
            fetch(`https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(base)}`, {
                cache: "no-store",
                signal: AbortSignal.timeout(6000),
            }),
            fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`, {
                cache: "no-store",
                signal: AbortSignal.timeout(6000),
            }),
            fetch(
                `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${encodeURIComponent(baseLower)}.min.json`,
                { cache: "no-store", signal: AbortSignal.timeout(6000) }
            ),
        ]);

    for (const r of [ffAppResult, ffDevResult, erApiResult, cdnResult]) {
        if (r.status === "rejected") {
            const code = extractNetworkErrorCode(r.reason);
            if (code) errorCodes.push(code);
        }
    }

    const frankfurterRes =
        ffAppResult.status === "fulfilled" && ffAppResult.value.ok
            ? ffAppResult.value
            : ffDevResult.status === "fulfilled" && ffDevResult.value.ok
              ? ffDevResult.value
              : null;

    let secondaryRates: Record<string, number> = {};
    let secondaryDate: string | undefined;

    if (erApiResult.status === "fulfilled" && erApiResult.value.ok) {
        const erData = (await erApiResult.value.json().catch(() => null)) as {
            result?: string;
            time_last_update_utc?: string;
            rates?: Record<string, number>;
        } | null;
        if (erData?.result === "success" && erData.rates) {
            secondaryRates = erData.rates;
            if (erData.time_last_update_utc) {
                const parsed = parseUtc(erData.time_last_update_utc);
                if (parsed) secondaryDate = nowUtcSql(parsed).slice(0, 10);
            }
        }
    }

    if (
        Object.keys(secondaryRates).length === 0 &&
        cdnResult.status === "fulfilled" &&
        cdnResult.value.ok
    ) {
        const cdnData = (await cdnResult.value.json().catch(() => null)) as Record<
            string,
            unknown
        > | null;
        const rawRates = cdnData?.[baseLower];
        if (rawRates && typeof rawRates === "object") {
            for (const [k, v] of Object.entries(rawRates as Record<string, unknown>)) {
                if (typeof v === "number" && v > 0) {
                    secondaryRates[k.toUpperCase()] = v;
                }
            }
            if (typeof cdnData?.date === "string") {
                secondaryDate = cdnData.date;
            }
        }
    }

    const hasFrankfurter = Boolean(frankfurterRes);
    const hasSecondary = Object.keys(secondaryRates).length > 0;
    if (!hasFrankfurter && !hasSecondary) {
        if (errorCodes.includes("CERT_HAS_EXPIRED") || errorCodes.includes("CERT_NOT_YET_VALID")) {
            throw new Error(
                "Live exchange rates could not be verified because the server system clock does not match current SSL certificates."
            );
        }
        throw new Error("Unable to reach live exchange rate providers.");
    }

    const ratesToBase: Record<string, number> = { [base]: 1 };

    for (const [code, rate] of Object.entries(secondaryRates)) {
        const upperCode = code.toUpperCase();
        if (/^[A-Z]{3}$/.test(upperCode) && typeof rate === "number" && rate > 0) {
            ratesToBase[upperCode] = Number((1 / rate).toFixed(4));
        }
    }

    let date = secondaryDate || nowUtcSql().slice(0, 10);

    if (frankfurterRes) {
        const data = (await frankfurterRes.json()) as {
            date?: string;
            rates?: Record<string, number>;
        };
        for (const [code, rate] of Object.entries(data.rates || {})) {
            if (typeof rate === "number" && rate > 0) {
                ratesToBase[code.toUpperCase()] = Number((1 / rate).toFixed(4));
            }
        }
        if (data.date) date = data.date;
    }

    const currencies = catalogResult.status === "fulfilled" ? catalogResult.value : [];

    liveForexCache.set(base, { base, date, ratesToBase, timestamp: now });
    return { base, date, ratesToBase, currencies, cached: false };
}
