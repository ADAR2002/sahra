import {
  ANSWER_MAX_LENGTH,
  blankFact,
  FACT_MAX_LENGTH,
  factSubmitPayloadSchema,
} from '@sahra/shared';
import { type FormEvent, useState } from 'react';
import { errorMessage } from '../../lib/errors';
import { submitFact } from '../../lib/room-actions';
import { PromptText } from '../PromptText';

const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');
/** Punctuation stuck to a tapped word ("فول،") shouldn't be part of what's hidden. */
const bareWord = (w: string) => w.replace(/^[\p{P}]+|[\p{P}]+$/gu, '');

const WHY_NOT: Record<'HAS_BLANK' | 'NOT_FOUND' | 'WHOLE', string> = {
  HAS_BLANK: 'شيل الـ ___ من الجملة، نحنا منحطّو',
  NOT_FOUND: 'الشي المخبّى لازم يكون مكتوب بالجملة متل ما هو',
  WHOLE: 'خبّي جزء بس، مو كل الجملة 😅',
};

/**
 * «عن الشلّة»: the player writes a true fact about themselves, taps the word
 * to hide (or types it), and writes a lie for it. The preview shows the
 * question exactly as the others will see it (same blankFact as the server).
 */
export function FactForm() {
  const [text, setText] = useState('');
  const [hidden, setHidden] = useState('');
  const [fake, setFake] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sentence = tidy(text);
  const hide = tidy(hidden);
  const preview = sentence && hide ? blankFact(sentence, hide) : null;
  const words = [...new Set(sentence.split(' ').map(bareWord).filter(Boolean))];

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = factSubmitPayloadSchema.safeParse({ text, hidden, fake });
    if (!parsed.success) {
      setError(
        !sentence
          ? 'اكتب معلومتك!'
          : !hide
            ? 'نقّي شو بدك تخبّي'
            : !tidy(fake)
              ? 'اكتب كذبة!'
              : 'في شي طويل كتير، قصّرو شوي',
      );
      return;
    }
    if (preview && !preview.ok) {
      setError(WHY_NOT[preview.reason]);
      return;
    }
    if (parsed.data.fake === parsed.data.hidden) {
      setError('هاد الجواب الصح! 😅 اكتب كذبة');
      return;
    }
    setBusy(true);
    const res = await submitFact(parsed.data.text, parsed.data.hidden, parsed.data.fake);
    setBusy(false);
    // On success the room snapshot marks us as done, and the screen moves on.
    if (!res.ok) setError(errorMessage(res.error.code));
  };

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="flex w-full flex-col gap-4">
      <h1 className="text-center text-2xl font-extrabold">قلّنا شي غريب عنك 🤫</h1>

      <label className="flex flex-col gap-2">
        <span className="text-indigo-200">1. معلومة حقيقية بس غريبة:</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          maxLength={FACT_MAX_LENGTH * 2 /* emoji are 2 UTF-16 units; zod checks the real limit */}
          placeholder="مثلاً: أكلت 12 صحن فول بقعدة وحدة"
          className="resize-none rounded-xl bg-indigo-900 px-4 py-3 text-lg outline-none focus:ring-2 focus:ring-amber-400"
        />
      </label>

      <div className="flex flex-col gap-2">
        <span className="text-indigo-200">2. شو بدك تخبّي؟ اكبس عكلمة أو اكتبها:</span>
        {words.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {words.map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={w === hide}
                onClick={() => setHidden(w)}
                className={`rounded-full px-3 py-1 font-bold ${
                  w === hide ? 'bg-amber-400 text-indigo-950' : 'bg-indigo-800 text-indigo-100'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        )}
        <input
          value={hidden}
          onChange={(e) => setHidden(e.target.value)}
          maxLength={ANSWER_MAX_LENGTH * 2}
          aria-label="الشي المخبّى"
          placeholder="مثلاً: 12"
          className="rounded-xl bg-indigo-900 px-4 py-2 text-lg outline-none focus:ring-2 focus:ring-amber-400"
        />
      </div>

      {preview && (
        <div className="rounded-2xl bg-indigo-950/60 p-3 text-center" aria-live="polite">
          {preview.ok ? (
            <>
              <span className="text-sm text-indigo-300">هيك رح يشوفوها الباقيين:</span>
              <PromptText text={preview.question} className="text-xl" />
            </>
          ) : (
            <span className="text-rose-300">{WHY_NOT[preview.reason]}</span>
          )}
        </div>
      )}

      <label className="flex flex-col gap-2">
        <span className="text-indigo-200">3. كذبة بتنصدّق مكانها:</span>
        <input
          value={fake}
          onChange={(e) => setFake(e.target.value)}
          maxLength={ANSWER_MAX_LENGTH * 2}
          placeholder="مثلاً: 7"
          className="rounded-xl bg-indigo-900 px-4 py-2 text-lg outline-none focus:ring-2 focus:ring-amber-400"
        />
        <span className="text-sm text-indigo-300">كل واحد بيصدّق كذبتك بيجيبلك نقاط 😏</span>
      </label>

      {error && (
        <p role="alert" className="text-center text-rose-300">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="rounded-2xl bg-amber-400 px-6 py-4 text-2xl font-extrabold text-indigo-950 disabled:opacity-50"
      >
        {busy ? '…' : 'ابعت 🤫'}
      </button>
    </form>
  );
}
