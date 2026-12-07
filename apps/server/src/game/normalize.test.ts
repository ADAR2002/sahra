import { describe, expect, it } from 'vitest';
import { answerKey, normalizeArabic, sameAnswer } from './normalize.js';

describe('normalizeArabic', () => {
  it('drops diacritics and tatweel, merges letter forms, shrinks stretched letters', () => {
    expect(normalizeArabic('مَدْرَســـة')).toBe('مدرسه');
    expect(normalizeArabic('أإآ ى ؤ ئ')).toBe('ا ي و ي');
    expect(normalizeArabic('هههههه')).toBe('ه');
  });

  it('turns Arabic-Indic digits into 0-9', () => {
    expect(normalizeArabic('٣ قلوب و٢٠٠ بزرة')).toBe('3 قلوب و200 بزره');
  });
});

describe('sameAnswer', () => {
  it.each([
    ['القاهرة', 'قاهره'],
    ['التوت', 'توت!'],
    ['٨ دقايق', '8 دقايق'],
    ['  Saturn ', 'saturn'],
    ['أزرق', 'ازرق'],
  ])('%s = %s', (a, b) => {
    expect(sameAnswer(a, b)).toBe(true);
  });

  it.each([
    ['أزرق', 'أحمر'],
    ['3', '30'],
    ['', ''],
    ['!!', '؟؟'],
  ])('%s ≠ %s', (a, b) => {
    expect(sameAnswer(a, b)).toBe(false);
  });

  it('keeps short words that merely start with "ال"', () => {
    expect(answerKey('الف')).toBe('الف');
  });
});
