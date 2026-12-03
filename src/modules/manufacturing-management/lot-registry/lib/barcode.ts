// Code 128 (set B) prints plain keyboard characters only (space to ~).
const PRINTABLE_ASCII = /^[\x20-\x7E]+$/;

/** Barcode value is the lot name exactly as stored. */
export function getLotBarcodeValue(lotName: string): string {
    return lotName;
}

export function isBarcodeEncodable(value: string): boolean {
    return value.trim().length > 0 && PRINTABLE_ASCII.test(value);
}

/** Unique characters in the value that a barcode cannot print. */
export function getUnprintableChars(value: string): string[] {
    const bad = Array.from(value).filter((ch) => !/^[\x20-\x7E]$/.test(ch));
    return Array.from(new Set(bad));
}
