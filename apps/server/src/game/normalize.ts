/**
 * Arabic text as people actually type it varies a lot: with or without
 * diacritics, أ/إ/ا, ة/ه, ى/ي, stretched letters, Arabic or Latin digits.
 * These helpers fold those differences away so two spellings of the same
 * word compare equal. Pure: used by game rules and by moderation.
 */

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/**
 * Removes what people vary when typing Arabic: diacritics and tatweel go,
 * alef/yaa/taa-marbuta forms merge, Arabic-Indic digits become 0-9, Latin is
 * lowercased, and stretched letters ("هههه", "شرموووط") shrink to one.
 */
export function normalizeArabic(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/(\p{L})\1+/gu, '$1');
}

/**
 * A comparison key for short answers: normalized, punctuation and spaces
 * dropped, and a leading "ال" (the) removed from each word, so
 * "القاهرة", "قاهره" and "ال قاهرة!" are all the same answer.
 */
export function answerKey(text: string): string {
  return normalizeArabic(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => (word.startsWith('ال') && word.length > 3 ? word.slice(2) : word))
    .join('');
}

export function sameAnswer(a: string, b: string): boolean {
  const key = answerKey(a);
  return key !== '' && key === answerKey(b);
}
