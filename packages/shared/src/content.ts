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
