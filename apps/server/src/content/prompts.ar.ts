import { type ThemeChoice, THEMES, type ThemeId } from '@sahra/shared';
import type { PromptPack } from '../game/content.js';
import { FAMILY, KITCHEN, MIXED_MORE, SCHOOL, WORK } from './prompts.themes.ar.js';

/**
 * Round 1 content until the AI generates packs (Phase 3).
 *
 * Rules for every prompt: Syrian dialect, family-friendly, and nothing about
 * politics, religion, sects/ethnicities or real people. "___" marks the blank
 * the players fill in. Proverbs keep their famous start so the fun is in
 * inventing a new ending.
 */
const PROVERBS = [
  'اللي بياكل العصي مش متل ___',
  'الجار قبل ___',
  'يا رايح كتّر ___',
  'القرد بعين إمّو ___',
  'عصفور باليد ولا ___',
  'الباب اللي بيجيك منو الريح ___',
  'اللي ما بيعرف الصقر ___',
  'كل ديك على مزبلتو ___',
  'المي بتكذّب ___',
  'على قد بساطك ___',
  'إذا كان حبيبك عسل ___',
  'طبّ الجرّة على تمّها ___',
  'بعد ما شاب ___',
  'إجا يكحّلها ___',
  'متل الأطرش ___',
  'عيش كتير بتشوف ___',
];

const SITUATIONS = [
  'أحسن عذر لما تتأخر عالعزيمة: ___',
  'شي ما لازم تقولو لحماتك أبداً: ___',
  'أغرب طلب ممكن يطلبو منك جارك الساعة ٣ الصبح: ___',
  'اسم مطعم شاورما رح يسكّر بعد أسبوع: ___',
  'لو التيتة فتحت حساب تيك توك، أول فيديو رح يكون: ___',
  'شو بتقول الإم لما تشوف غرفتك مقلوبة فوقاني تحتاني؟ ___',
  'شي دايماً بتلاقيه بجيبة أبوك: ___',
  'اختراع سوري جديد رح يغيّر العالم: ___',
  'أسوأ هدية ممكن تجيبها عالعرس: ___',
  'إذا القطة صارت تحكي، أول جملة رح تقولها: ___',
  'رسالة بعتّها بالغلط عغروب العيلة: ___',
  'سبب مقنع لتاكل تالت صحن كبّة: ___',
  'اسم مسلسل شامي جديد: ___',
  'كلمة السر اللي بتفتح باب بيت ستّك: ___',
  'شو بيقول الديك لما بيصيح الصبح؟ ___',
  'أحسن جواب لما حدا يسألك "إيمتى بدنا نفرح فيك؟": ___',
  'شي ممنوع تعملو بأول يوم شغل: ___',
  'أكلة جديدة اخترعها خالك: ___',
  'إعلان ملزوق على عمود الكهربا بالحارة: ___',
  'أغنية عن المكدوس، أول سطر: ___',
  'شو مكتوب عالزجاج الخلفي للسرفيس؟ ___',
  'أغرب شي ممكن تلاقيه بشنتاية إمك: ___',
  'الحجّة اللي بتعطيها لما ما بدك تساعد بالجلي: ___',
  'اسم محل بوظة جديد بالحارة: ___',
];

/** The original pack, now the built-in «منوّع» one (ids s01… stay stable). */
export const SYRIAN_STARTER_PACK: PromptPack = {
  id: 'syrian-starter-v1',
  title: 'كمّل المثل: الحزمة الشامية',
  theme: 'mixed',
  source: 'static',
  prompts: [...PROVERBS, ...SITUATIONS, ...MIXED_MORE].map((text, i) => ({
    id: `s${String(i + 1).padStart(2, '0')}`,
    text,
  })),
};

function builtin(theme: ThemeId, texts: readonly string[]): PromptPack {
  const { title, emoji } = THEMES.find((t) => t.id === theme)!;
  return {
    id: `builtin-${theme}-v1`,
    title: `${emoji} ${title}`,
    theme,
    source: 'static',
    prompts: texts.map((text, i) => ({ id: `${theme}-${String(i + 1).padStart(2, '0')}`, text })),
  };
}

/**
 * The built-in pack for the lobby's theme. For 'random', a theme this room
 * hasn't played yet when there is one. `roll(n)` picks 0…n-1.
 */
export function builtinPackFor(
  choice: ThemeChoice,
  usedPackIds: readonly string[],
  roll: (n: number) => number,
): PromptPack {
  if (choice !== 'random') return BUILTIN_PACKS[choice];
  const all = Object.values(BUILTIN_PACKS);
  const fresh = all.filter((p) => !usedPackIds.includes(p.id));
  const from = fresh.length > 0 ? fresh : all;
  return from[roll(from.length)]!;
}

/** One built-in pack per theme: the game needs no AI to honour the lobby's theme. */
export const BUILTIN_PACKS: Record<ThemeId, PromptPack> = {
  family: builtin('family', FAMILY),
  school: builtin('school', SCHOOL),
  kitchen: builtin('kitchen', KITCHEN),
  work: builtin('work', WORK),
  mixed: SYRIAN_STARTER_PACK,
};
