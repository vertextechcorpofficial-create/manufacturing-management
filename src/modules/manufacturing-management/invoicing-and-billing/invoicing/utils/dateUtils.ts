/**
 * Converts a local date string (from picker) to a Literal ISO string for API filtering.
 *
 * @param dateStr - The date string from input (YYYY-MM-DD)
 * @param type - 'start' for 00:00:00 or 'end' for 23:59:59
 * @returns Literal ISO string
 */
export const normalizeToUTC = (dateStr: string, type: 'start' | 'end'): string => {
    if (!dateStr) return "";

    const time = type === 'start' ? 'T00:00:00' : 'T23:59:59';
    return `${dateStr}${time}`;
};
