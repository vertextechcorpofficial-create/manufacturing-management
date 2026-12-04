/**
 * Single source of truth for Production Performance AI Report evaluation thresholds.
 * Shared across KPI cards, tables, charts, and server-side AI advisory engines
 * so colour coding, tooltips, and narrative alerts never contradict one another.
 */
export const PPR_THRESHOLDS = {
    oee: {
        goodMin: 85,
        warnMin: 70
    },
    yield: {
        goodMin: 95,
        warnMin: 85
    },
    scrap: {
        goodMax: 2,
        warnMax: 5
    },
    qaPass: {
        goodMin: 95,
        warnMin: 90
    }
} as const;
