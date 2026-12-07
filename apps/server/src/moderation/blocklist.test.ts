import { describe, expect, it } from 'vitest';
import { findBlockedWord, normalizeArabic } from './blocklist.js';

describe('normalizeArabic', () => {
  it('drops diacritics and tatweel, merges letter forms, shrinks stretched letters', () => {
    expect(normalizeArabic('مَدْرَســـة')).toBe('مدرسه');
    expect(normalizeArabic('أإآ ى ؤ ئ')).toBe('ا ي و ي');
    expect(normalizeArabic('هههههه')).toBe('ه');
    expect(normalizeArabic('SHIT')).toBe('shit');
  });
});

describe('findBlockedWord', () => {
  it.each([
    'يا شرموطة',
    'شرمووووطة', // stretched
    'شَرمُوطة', // with diacritics
    'والطيز', // with prefixes
    'طيزك', // with a suffix
    'كسمك',
    'what the FUCK',
    'shit!!',
  ])('blocks %s', (text) => {
    expect(findBlockedWord(text)).not.toBeNull();
  });

  it.each([
    'كسر الصحن', // "break" starts with the same letters
    'جبنا البكس للعزيمة', // a pickup truck: "ب" + a 2-letter word
    'خولة جابت الكبة', // a name
    'الله يخليك',
    'يا حمار 😂', // mild teasing stays
    'الكلب أكل العشا',
    'نيكول جارتنا',
    'Mashallah dickens', // only whole words count
    '',
  ])('allows %s', (text) => {
    expect(findBlockedWord(text)).toBeNull();
  });
});
