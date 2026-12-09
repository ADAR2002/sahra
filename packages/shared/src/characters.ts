/**
 * Who you are in the room: an emoji and a Syrian nickname. Our own cast (no
 * other game's characters). Each one has its own avatar colour on the client
 * (PlayerAvatar), so picking a character picks the colour too.
 * Ids are indexes: append new ones, never reorder (rooms in Redis keep the index).
 */
export interface Character {
  emoji: string;
  name: string;
}

export const CHARACTERS: readonly Character[] = [
  { emoji: '🦉', name: 'البومة الفهمانة' },
  { emoji: '🐪', name: 'الجمل الصبور' },
  { emoji: '🦊', name: 'التعلب المكّار' },
  { emoji: '🐱', name: 'البسّة الدلّوعة' },
  { emoji: '🐸', name: 'الضفدع الرغّاي' },
  { emoji: '🐢', name: 'السلحفاة الرايقة' },
  { emoji: '🌶️', name: 'الفليفلة الحرّة' },
  { emoji: '🍉', name: 'البطّيخة الضحوكة' },
  { emoji: '🧆', name: 'الفلافلة المقرمشة' },
  { emoji: '🫖', name: 'الإبريق الحامي' },
  { emoji: '🐝', name: 'النحلة الشغّيلة' },
  { emoji: '🌵', name: 'الصبّارة القاسية' },
];

/** The character's id → its entry; an unknown id falls back to the first one. */
export function characterOf(id: number): Character {
  return CHARACTERS[id] ?? CHARACTERS[0]!;
}
