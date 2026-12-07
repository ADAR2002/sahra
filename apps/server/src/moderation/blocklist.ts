/**
 * A tiny, instant first line of defence for text typed by players. It only
 * catches clear profanity and slurs. Deliberately not on the list: names,
 * religious words (الله، يا رب), mild teasing (حمار، كلب). Those appear in
 * innocent jokes all the time, and a false "blocked" kills the fun faster than
 * a cheeky answer does.
 *
 * Words are compared after normalizing both sides (see `normalizeArabic`), as
 * whole tokens, so "كسر" (break) never matches "كس".
 */
const WORDS = [
  // Levantine profanity, with the common spelled-out variants of short words.
  'كس',
  'كسك',
  'كسه',
  'كسها',
  'كسمك',
  'كسختك',
  'كسخت',
  'زب',
  'زبي',
  'زبك',
  'زبه',
  'طيز',
  'شرموط',
  'شرموطه',
  'شراميط',
  'عرص',
  'عرصه',
  'منيوك',
  'منيوكه',
  'منيك',
  'نيك',
  'انيك',
  'نايك',
  'نياك',
  'ناكك',
  'متناك',
  'قحبه',
  'قحاب',
  'لوطي',
  // English, as typed on phones.
  'fuck',
  'fucking',
  'fucker',
  'motherfucker',
  'shit',
  'bullshit',
  'bitch',
  'cunt',
  'dick',
  'pussy',
  'whore',
  'slut',
  'nigger',
  'faggot',
];

/** Arabic prefixes glued to words: و (and), ال (the), ب (with), ف، ل، يا. */
const PREFIXES = ['وال', 'بال', 'فال', 'لل', 'ال', 'يا', 'و', 'ف', 'ب', 'ل'];
/** Possessive and plural endings: ك (your), ه/ها (his/her), كم، كن، ات، ين، ي. */
const SUFFIXES = ['كم', 'كن', 'ها', 'ات', 'ين', 'ك', 'ه', 'ي'];
/**
 * Stripping only counts when at least this much of a word is left. Two-letter
 * words would otherwise hit innocent words: "بكس" (a pickup truck) minus "ب".
 */
const MIN_CORE = 3;

/**
 * Removes what people vary when typing Arabic, so one spelling catches many:
 * diacritics and tatweel go, alef/yaa/taa-marbuta forms merge, Latin is
 * lowercased, and stretched letters ("شرموووط") shrink to one.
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
    .replace(/(\p{L})\1+/gu, '$1');
}

const BLOCKED = new Set(WORDS.map(normalizeArabic));

function candidates(token: string): string[] {
  const out = [token];
  const cores = [token];
  for (const p of PREFIXES) {
    if (token.startsWith(p) && token.length - p.length >= MIN_CORE) {
      cores.push(token.slice(p.length));
      break;
    }
  }
  for (const core of cores) {
    out.push(core);
    for (const s of SUFFIXES) {
      if (core.endsWith(s) && core.length - s.length >= MIN_CORE) {
        out.push(core.slice(0, -s.length));
        break;
      }
    }
  }
  return out;
}

/** The first blocked word found in `text`, or null if it's clean. */
export function findBlockedWord(text: string): string | null {
  const tokens = normalizeArabic(text).split(/[^\p{L}\p{N}]+/u);
  for (const token of tokens) {
    if (!token) continue;
    for (const candidate of candidates(token)) {
      if (BLOCKED.has(candidate)) return candidate;
    }
  }
  return null;
}
