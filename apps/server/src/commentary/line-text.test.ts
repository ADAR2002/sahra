import { describe, expect, it } from 'vitest';
import { clipLine, completeWords } from './line-text.js';

describe('completeWords', () => {
  it('holds back a half-written last word', () => {
    expect(completeWords('سامي بالصد')).toBe('سامي');
    expect(completeWords('سامي بالصدارة ')).toBe('سامي بالصدارة ');
    expect(completeWords('سامي')).toBe('');
  });
});

describe('clipLine', () => {
  it('tidies spaces and strips quotes around the whole line', () => {
    expect(clipLine('  «سامي   بالصدارة!»\n')).toBe('سامي بالصدارة!');
    expect(clipLine('"يا سلام"')).toBe('يا سلام');
  });

  it('leaves a short line alone', () => {
    expect(clipLine('الصدارة لـ ليلى 👑')).toBe('الصدارة لـ ليلى 👑');
  });

  it('cuts a long line at the last whole sentence that fits, keeping its emoji', () => {
    const first = 'يا جماعة شو هالجولة الحلوة، سامي طار بالنقاط وصار قدّام الكل بفرق كبير!';
    const text = `${first} 🚀 ${'وكمان كلام كتير ما إلو آخر '.repeat(5)}`;
    const clipped = clipLine(text, false, 100);
    expect(clipped).toBe(`${first} 🚀`);
  });

  it('without a sentence end, cuts at a word and adds an ellipsis', () => {
    const clipped = clipLine('كلمة '.repeat(40), false, 30);
    expect(clipped.length).toBeLessThanOrEqual(31);
    expect(clipped.endsWith('كلمة…')).toBe(true);
  });

  it('a reply cut off by the token limit drops its unfinished sentence', () => {
    expect(clipLine('الصدارة لـ ليلى! بس سامي عم يقرّب و', true)).toBe('الصدارة لـ ليلى!');
  });
});
