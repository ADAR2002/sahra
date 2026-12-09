import type { GameMode, LiarSource } from '@sahra/shared';

/** «كيف منلعب؟»: the whole game in three cards (party: one per round). */
const ROUNDS = [
  {
    emoji: '🎬',
    title: 'كمّل المثل',
    text: 'كل سؤال إلو لاعبين اتنين بيكمّلوه بأهضم جواب، والباقيين بيصوّتوا.',
  },
  {
    emoji: '🤥',
    title: 'مين الكذّاب؟ ×2',
    text: 'معلومة غريبة بس حقيقية: اكتب كذبة بتنصدّق، وبعدين دوّر عالجواب الصح بين الكذبات.',
  },
  {
    emoji: '🔥',
    title: 'الجولة الأخيرة ×3',
    text: 'كلكن بتجاوبوا عنفس السؤال وكلكن بتصوّتوا. يلّي معو أكتر نقاط بيربح!',
  },
] as const;

const LIAR_STEPS = [
  {
    emoji: '✍️',
    title: 'نقّي واكتب كذبة',
    text: 'كل واحد بدورو بيختار نوع سؤال (حيوانات، أكل، علوم…). بيطلع سؤال عن معلومة غريبة بس حقيقية، والجواب مخبّى: اكتب جواب كذّاب بينصدّق.',
  },
  {
    emoji: '🔍',
    title: 'دوّر عالصح',
    text: 'كذباتكن وكذبة منّا والجواب الصح بيطلعوا سوا. اختار اللي بتفكّره صح!',
  },
  {
    emoji: '🏆',
    title: 'النقاط',
    text: 'الجواب الصح بيجيبلك نقاط، وكل واحد بينخدع بكذبتك كمان. الجولات ×1 و×2، والسؤال الأخير ×3!',
  },
  {
    emoji: '🎲',
    title: 'رهان بالآخر',
    text: 'بالسؤال الأخير فيك تراهن بنقاطك (300، 600 أو 1000): لقيت الصح بتربحهن، انضحك عليك بيروحوا.',
  },
] as const;

/** «مين الكذّاب؟ عن الشلّة»: the players write the questions. */
const GROUP_STEPS = [
  {
    emoji: '🤫',
    title: 'معلومة عنك',
    text: 'اكتب شي غريب بس حقيقي عن حالك، نقّي الكلمة اللي بدك تخبّيها، واكتب كذبة إلها.',
  },
  {
    emoji: '🤥',
    title: 'اكذبوا عن بعض',
    text: 'كل سؤال عن واحد منكن: الباقيين بيكتبوا كذبات، وبعدين بيدوّروا عالجواب الصح.',
  },
  {
    emoji: '🏆',
    title: 'النقاط',
    text: 'الصح بيجيب نقاط، وكل واحد بينخدع بكذبتك بيجيبلك كمان، حتى بسؤالك إنت! وبالسؤال الأخير فيك تراهن 🎲',
  },
] as const;

const MAFIA_STEPS = [
  {
    emoji: '🤫',
    title: 'دور سرّي',
    text: 'كل واحد بيشوف دوره عموبايله بالسرّ: مافيا، دكتور، محقق، أو من أهل الحارة.',
  },
  {
    emoji: '🌙',
    title: 'الليل',
    text: 'المافيا بتختار مين يطلع، الدكتور بيحمي حدا، والمحقق بيسأل عن حدا. والكل بيكبس عموبايله.',
  },
  {
    emoji: '☀️',
    title: 'النهار',
    text: 'تناقشوا بصوت عالي، وصوّتوا مين يطلع. بتربح الحارة إذا طلّعت كل المافيا!',
  },
] as const;

const STEPS: Record<GameMode, readonly { emoji: string; title: string; text: string }[]> = {
  PARTY: ROUNDS,
  LIAR: LIAR_STEPS,
  MAFIA: MAFIA_STEPS,
};
const stepsFor = (mode: GameMode, liarSource: LiarSource) =>
  mode === 'LIAR' && liarSource === 'GROUP' ? GROUP_STEPS : STEPS[mode];

interface HowToPlayProps {
  mode?: GameMode;
  liarSource?: LiarSource;
}

/** Host lobby: three cards in a row. */
export function HowToPlayCards({ mode = 'PARTY', liarSource = 'BUILTIN' }: HowToPlayProps) {
  return (
    <section aria-labelledby="how-to-play" className="flex flex-col gap-3">
      <h2 id="how-to-play" className="text-2xl font-bold">
        كيف منلعب؟
      </h2>
      <ol className="grid gap-4 md:grid-cols-3">
        {stepsFor(mode, liarSource).map((r, i) => (
          <li key={r.title} className="flex gap-3 rounded-2xl bg-indigo-900/40 p-4">
            <span className="text-4xl" aria-hidden="true">
              {r.emoji}
            </span>
            <div>
              <p className="text-xl font-bold">
                {i + 1}. {r.title}
              </p>
              <p className="text-indigo-200">{r.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Phone lobby: folded away until tapped (native <details>, no state). */
export function HowToPlayDetails({
  mode = 'PARTY',
  liarSource = 'BUILTIN',
  phonesOnly = false,
}: HowToPlayProps & { phonesOnly?: boolean }) {
  return (
    <details className="w-full rounded-2xl bg-indigo-900/50 px-4 py-3">
      <summary className="cursor-pointer py-1 text-lg font-bold">كيف منلعب؟ 🤔</summary>
      <ol className="mt-3 flex flex-col gap-3">
        {stepsFor(mode, liarSource).map((r) => (
          <li key={r.title} className="flex gap-3">
            <span className="text-3xl" aria-hidden="true">
              {r.emoji}
            </span>
            <div>
              <p className="font-bold">{r.title}</p>
              <p className="text-sm text-indigo-200">{r.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-indigo-300">
        {phonesOnly
          ? 'بلا تلفزيون: كل شي بيصير وبيبيّن عالموبايلات 📱'
          : 'كل شي بيصير من موبايلك، وبتتابعوا عالشاشة الكبيرة 📺'}
      </p>
    </details>
  );
}
