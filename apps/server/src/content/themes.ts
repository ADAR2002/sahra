import { THEMES, type ThemeId } from '@sahra/shared';

/**
 * What each theme means, for the pack generator. Server-only: players see the
 * title and emoji from @sahra/shared, the model also gets this brief.
 */
const BRIEFS: Record<ThemeId, string> = {
  family:
    'family gatherings and visits: العزايم، الحماية والكنّة، الولاد، العيد، الجيران، غروب العيلة عالواتساب',
  school:
    'school and university: الأستاذ، المذاكرة، الامتحانات، الكانتين، الرحلة المدرسية، المحاضرات، الصحاب',
  kitchen:
    'the Damascene kitchen: المكدوس، الكبّة، المحاشي، الفتّة، المونة، التيتة بالمطبخ، صحون العزيمة',
  work: 'work and getting around: المدير، أول يوم شغل، الاجتماعات، الزملاء، السرفيس، التكسي، الزحمة',
  mixed:
    'a mix of everyday Syrian life: proverbs, the neighbourhood (الحارة), weddings, phones, family, food',
};

export interface ThemeInfo {
  id: ThemeId;
  title: string;
  emoji: string;
  brief: string;
}

export function themeInfo(id: ThemeId): ThemeInfo {
  const theme = THEMES.find((t) => t.id === id) ?? THEMES[THEMES.length - 1]!;
  return { id: theme.id, title: theme.title, emoji: theme.emoji, brief: BRIEFS[theme.id] };
}
