import { z } from 'zod';

/** Themes the host can pick in the lobby. The AI writes a prompt pack per theme. */
export const THEMES = [
  { id: 'family', title: 'العزايم والعيلة', emoji: '👨‍👩‍👧' },
  { id: 'school', title: 'المدرسة والجامعة', emoji: '🎒' },
  { id: 'kitchen', title: 'المطبخ الشامي', emoji: '🍲' },
  { id: 'work', title: 'الشغل والمواصلات', emoji: '🚌' },
  { id: 'mixed', title: 'منوّع', emoji: '🎉' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];
export const THEME_IDS = THEMES.map((t) => t.id) as [ThemeId, ...ThemeId[]];

/** 'random' = the server picks a theme when the game starts. */
export type ThemeChoice = ThemeId | 'random';
export const themeChoiceSchema = z.enum([...THEME_IDS, 'random']);

export const roomThemePayloadSchema = z.object({ theme: themeChoiceSchema });
export type RoomThemePayload = z.input<typeof roomThemePayloadSchema>;

/** Where a game's prompts came from: written by the AI, or the built-in pack. */
export type PackSource = 'ai' | 'static';

/**
 * «مين الكذّاب؟»: what a built-in question is about. Before each question,
 * one player picks its category from three on offer.
 */
export const TRIVIA_CATEGORIES = [
  { id: 'ANIMALS', title: 'حيوانات', emoji: '🦁' },
  { id: 'FOOD', title: 'أكل ونباتات', emoji: '🍽️' },
  { id: 'SCIENCE', title: 'علوم وفضاء', emoji: '🔬' },
  { id: 'WORLD', title: 'العالم', emoji: '🌍' },
  { id: 'BODY', title: 'جسم الإنسان', emoji: '🫀' },
] as const;

export type TriviaCategory = (typeof TRIVIA_CATEGORIES)[number]['id'];
export const TRIVIA_CATEGORY_IDS = TRIVIA_CATEGORIES.map((c) => c.id) as [
  TriviaCategory,
  ...TriviaCategory[],
];
export const triviaCategorySchema = z.enum(TRIVIA_CATEGORY_IDS);

export const categoryPickPayloadSchema = z.object({ category: triviaCategorySchema });
export type CategoryPickPayload = z.input<typeof categoryPickPayloadSchema>;
