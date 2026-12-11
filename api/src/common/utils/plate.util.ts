const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

/**
 * Normalizes vehicle plate strings consistently for storage, lookup, and amendment comparison:
 * - Converts Arabic-Indic digits (٠-٩) to ASCII (0-9)
 * - Strips redundant punctuation except '-'
 * - Collapses consecutive hyphens and whitespace
 * - Trims leading/trailing whitespace and hyphens
 * - Uppercases Latin letters
 */
export function normalizePlate(raw: string): string {
  const withAsciiDigits = raw.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch);
  return withAsciiDigits
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/-{2,}/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^-+|-+$/g, '')
    .trim()
    .toUpperCase();
}

export function normalizeBadgeNumber(raw: string): string {
  return raw.trim().toUpperCase();
}

export function normalizeReferenceCode(raw: string): string {
  return raw.trim().toUpperCase();
}
