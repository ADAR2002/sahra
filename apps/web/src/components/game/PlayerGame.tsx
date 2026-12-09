import {
  ANSWER_MAX_LENGTH,
  answerTextSchema,
  LIAR_BETS,
  type MeView,
  type RoomView,
  type TriviaCategory,
} from '@sahra/shared';
import { type FormEvent, type KeyboardEvent, type ReactNode, useState } from 'react';
import { useBuzz } from '../../hooks/useDevice';
import { errorMessage } from '../../lib/errors';
import { castVote, pickCategory, restartGame, submitAnswer } from '../../lib/room-actions';
import { Countdown } from '../Countdown';
import { CategoryChip, categoryInfo } from './CategoryChip';
import { FactForm } from './FactForm';
import { PhoneMatchup, PhoneScoreboard } from './PhoneStage';
import { PlayerAvatar } from '../PlayerAvatar';
import { PromptText } from '../PromptText';
import { signed, MEDALS, myRevealPoints, ranked, roundHint, roundTitle } from './game-utils';

/** The phone during a game: what THIS player can do right now. */
export function PlayerGame({
  room,
  me,
  meId,
}: {
  room: RoomView;
  me: MeView | null;
  meId: string;
}) {
  const game = room.game;
  const player = room.players.find((p) => p.id === meId);
  // Ignore a private view left over from another seat (e.g. a tab that switched seats).
  const mine = me?.playerId === meId ? me : null;
  const needsYou =
    (room.phase === 'FACT_WRITING' && !(game?.answeredPlayerIds.includes(meId) ?? true)) ||
    (room.phase === 'CATEGORY_PICK' &&
      !!game?.categoryPicks?.some((p) => p.pickerId === meId && p.choice === null)) ||
    (room.phase === 'ANSWERING' && (mine?.prompts.some((p) => p.answer === null) ?? false)) ||
    (room.phase === 'VOTING' && !!mine?.voting?.canVote && !mine.voting.myVote);
  useBuzz(needsYou);
  if (!game || !player) return null;

  return (
    <div className="flex w-full max-w-sm flex-col items-center gap-6">
      <header className="flex w-full items-center justify-between gap-3 text-indigo-200">
        <span className="flex items-center gap-2">
          <PlayerAvatar player={player} size="sm" />
          <span className="font-bold">{player.nickname}</span>
        </span>
        <span className="tabular-nums">{player.score} نقطة</span>
      </header>
      <PhaseView room={room} me={mine} meId={meId} />
    </div>
  );
}

function PhaseView({ room, me, meId }: { room: RoomView; me: MeView | null; meId: string }) {
  const game = room.game!;
  const nameOf = (id: string | null) => room.players.find((p) => p.id === id)?.nickname ?? '';
  // «سهرة بلا تلفزيون»: no host screen, so the phone shows what the TV would.
  const phones = room.screen === 'PHONES';
  const liar = game.roundKind === 'LIAR';
  switch (room.phase) {
    case 'FACT_WRITING':
      if (game.answeredPlayerIds.includes(meId)) {
        return (
          <>
            <Message emoji="🤫" title="تمام! وصلت معلومتك">
              ناطرين الباقيين يكتبوا تبعهن…
            </Message>
            <Countdown deadline={room.deadline} size="sm" />
          </>
        );
      }
      return (
        <>
          <Countdown deadline={room.deadline} size="sm" />
          <FactForm />
        </>
      );

    case 'CATEGORY_PICK': {
      const picks = game.categoryPicks ?? [];
      const myTurn = picks.find((p) => p.pickerId === meId && p.choice === null);
      if (myTurn) {
        return (
          <>
            <Countdown deadline={room.deadline} size="sm" />
            <CategoryButtons options={myTurn.options} />
          </>
        );
      }
      const waitingFor = picks.filter((p) => p.choice === null).map((p) => nameOf(p.pickerId));
      const mine = picks.find((p) => p.pickerId === meId)?.choice;
      if (mine) {
        const c = categoryInfo(mine);
        return (
          <Message emoji={c.emoji} title={`اخترت: ${c.title}`}>
            {waitingFor.length > 0 && `ناطرين ${waitingFor.join('، ')}…`}
          </Message>
        );
      }
      return (
        <Message emoji="🎯" title="عم يختاروا نوع الأسئلة">
          {waitingFor.join('، ')}
        </Message>
      );
    }

    case 'ROUND_INTRO':
      return (
        <Message
          emoji={game.roundKind === 'LIAR' ? '🤥' : '🤔'}
          title={roundTitle(game, room.mode)}
        >
          {roundHint(game, room.mode)}
          {game.multiplier > 1 && <b className="block text-amber-300">النقاط ×{game.multiplier}</b>}
        </Message>
      );

    case 'ANSWERING': {
      // The room snapshot can beat our private one here: wait for it.
      if (!me || me.phase !== 'ANSWERING') return <Message emoji="⏳" title="لحظة…" />;
      // «عن الشلّة»: every question this round is about me, so nothing to write.
      if (me.prompts.length === 0) {
        return (
          <>
            <Message emoji="😏" title="هالسؤال عنك!">
              الباقيين عم يكتبوا كذبات عنك… شوف مين رح يصدّق كذبتك
            </Message>
            <Countdown deadline={room.deadline} size="sm" />
          </>
        );
      }
      const index = me.prompts.findIndex((p) => p.answer === null);
      const prompt = me.prompts[index];
      if (!prompt) {
        return (
          <>
            <Message emoji="✅" title="تمام! بعتت كل أجوبتك">
              ناطرين الباقيين…
            </Message>
            <Countdown deadline={room.deadline} size="sm" />
          </>
        );
      }
      return (
        <>
          <Countdown deadline={room.deadline} size="sm" />
          {me.prompts.length > 1 && (
            <p className="text-indigo-300">
              سؤال {index + 1} من {me.prompts.length}
            </p>
          )}
          <CategoryChip category={prompt.category} />
          {prompt.aboutPlayerId && (
            <p className="text-xl font-bold text-amber-300">
              معلومة عن «{nameOf(prompt.aboutPlayerId)}» 👀
            </p>
          )}
          {/* key: a fresh form (empty text) for each prompt */}
          <AnswerForm
            key={prompt.promptId}
            promptId={prompt.promptId}
            text={prompt.text}
            liar={game.roundKind === 'LIAR'}
          />
        </>
      );
    }

    case 'VOTING': {
      const voting = me?.voting;
      const matchup = room.game?.matchup;
      // No TV: whoever isn't voting (or already has) watches the matchup on their phone.
      const watch = (title: string, emoji: string, note?: ReactNode) =>
        phones && matchup ? (
          <>
            <Countdown deadline={room.deadline} size="sm" />
            <p className="text-center text-lg font-bold">
              {emoji} {title}
            </p>
            {note && <p className="text-center text-indigo-200">{note}</p>}
            <PhoneMatchup room={room} matchup={matchup} liar={liar} meId={meId} />
          </>
        ) : (
          <Message emoji={emoji} title={title}>
            {note}
          </Message>
        );
      if (!voting || !matchup) return watch('اطّلع عالشاشة', '📺');
      if (!voting.canVote && matchup.aboutPlayerId === meId) {
        return watch('هاد السؤال عنك!', '😏', 'ما بتصوّت عليه… تفرّج مين رح يصدّق كذبتك');
      }
      if (!voting.canVote) {
        return watch(
          'هاد سؤالك!',
          '🙈',
          phones ? 'خلّي الباقيين يصوّتوا…' : 'خلّي الباقيين يصوّتوا… اطّلع عالشاشة',
        );
      }
      if (voting.myVote) {
        return watch(
          phones ? 'صوّتت!' : 'صوّتت! اطّلع عالشاشة',
          '✅',
          voting.myBet > 0 ? `وراهنت بـ ${voting.myBet} 🎲` : undefined,
        );
      }
      return (
        <>
          <Countdown deadline={room.deadline} size="sm" />
          <VoteButtons
            liar={game.roundKind === 'LIAR'}
            about={matchup.aboutPlayerId && nameOf(matchup.aboutPlayerId)}
            category={matchup.category}
            prompt={matchup.prompt}
            options={matchup.answers.filter((a) => a.text !== null && a.id !== voting.myAnswerId)}
            maxBet={matchup.betting ? (room.players.find((p) => p.id === meId)?.score ?? 0) : null}
          />
        </>
      );
    }

    case 'MATCHUP_REVEAL': {
      const myPoints = myRevealPoints(room.game?.matchup, meId);
      if (phones && game.matchup) {
        return (
          <>
            <PhoneMatchup room={room} matchup={game.matchup} liar={liar} meId={meId} />
            {myPoints !== 0 && (
              <p
                className={`text-center text-2xl font-extrabold ${myPoints > 0 ? 'text-emerald-300' : 'text-rose-300'}`}
              >
                <bdi dir="ltr">{signed(myPoints)}</bdi> {myPoints > 0 ? 'إلك!' : 'راحوا عليك 💸'}
              </p>
            )}
          </>
        );
      }
      return (
        <Message emoji="📺" title="اطّلع عالشاشة">
          {myPoints > 0 && (
            <b className="text-3xl text-emerald-300">
              <bdi dir="ltr">{signed(myPoints)}</bdi> إلك!
            </b>
          )}
          {myPoints < 0 && (
            <b className="text-3xl text-rose-300">
              <bdi dir="ltr">{signed(myPoints)}</bdi> راحوا عليك 💸
            </b>
          )}
        </Message>
      );
    }

    case 'ROUND_RESULTS':
    case 'GAME_OVER':
      return (
        <>
          <MyRank room={room} meId={meId} />
          {phones && <PhoneScoreboard room={room} meId={meId} />}
        </>
      );

    default:
      return null;
  }
}

function AnswerForm({
  promptId,
  text,
  liar,
}: {
  promptId: string;
  text: string;
  /** "مين الكذّاب": the player writes a believable FAKE answer. */
  liar: boolean;
}) {
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const length = [...answer.trim()].length;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = answerTextSchema.safeParse(answer);
    if (!parsed.success) {
      setError(length === 0 ? 'اكتب شي!' : `الجواب لازم يكون لحد ${ANSWER_MAX_LENGTH} حرف`);
      return;
    }
    setBusy(true);
    const res = await submitAnswer(promptId, parsed.data);
    setBusy(false);
    // On success the server's me:state moves us to the next prompt.
    if (!res.ok) setError(errorMessage(res.error.code));
  };

  // Answers are one line: Enter sends (Shift+Enter still makes a new line).
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  };

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="flex w-full flex-col gap-4">
      <PromptText text={text} className="text-center text-2xl" />
      <textarea
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        onKeyDown={onKeyDown}
        // The phone keyboard covers half the screen: keep the box in view.
        onFocus={(e) => {
          const box = e.currentTarget;
          setTimeout(() => box.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 300);
        }}
        enterKeyHint="send"
        rows={3}
        maxLength={ANSWER_MAX_LENGTH * 2 /* emoji are 2 UTF-16 units; zod checks the real limit */}
        placeholder={liar ? 'اكتب جواب كذّاب بس بينصدّق…' : 'اكتب جوابك الهضامة هون…'}
        aria-label="جوابك"
        className="resize-none rounded-xl bg-indigo-900 px-4 py-3 text-xl outline-none focus:ring-2 focus:ring-amber-400"
      />
      <div className="flex items-center justify-between text-sm text-indigo-300">
        <span className={`tabular-nums ${length > ANSWER_MAX_LENGTH ? 'text-rose-300' : ''}`}>
          {length}/{ANSWER_MAX_LENGTH}
        </span>
        {error && (
          <span role="alert" className="text-rose-300">
            {error}
          </span>
        )}
      </div>
      <button
        type="submit"
        disabled={busy}
        className="rounded-2xl bg-amber-400 px-6 py-4 text-2xl font-extrabold text-indigo-950 disabled:opacity-50"
      >
        {busy ? '…' : 'ابعت ✍️'}
      </button>
    </form>
  );
}

function VoteButtons({
  prompt,
  options,
  liar,
  about,
  category = null,
  maxBet = null,
}: {
  liar: boolean;
  /** «مين الكذّاب؟», the last question: bets up to this much (my score). Null = no bets. */
  maxBet?: number | null;
  category?: TriviaCategory | null;
  /** «عن الشلّة»: whose fact this is. */
  about?: string | null;
  prompt: string;
  options: { id: string; text: string | null }[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bet, setBet] = useState(0);

  const onVote = async (answerId: string) => {
    setBusy(true);
    const res = await castVote(answerId, bet);
    setBusy(false);
    if (!res.ok) setError(errorMessage(res.error.code));
  };

  return (
    <div className="flex w-full flex-col gap-4">
      {about && <p className="text-center font-bold text-amber-300">معلومة عن «{about}»</p>}
      {category && (
        <p className="text-center">
          <CategoryChip category={category} />
        </p>
      )}
      <PromptText text={prompt} className="text-center text-lg text-indigo-200" />
      <p className="text-center text-2xl font-extrabold">
        {liar ? 'وين الجواب الصح؟ 🕵️' : 'شو الأهضم؟'}
      </p>
      {maxBet !== null && <BetPicker bet={bet} maxBet={maxBet} onChange={setBet} />}
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          disabled={busy}
          onClick={() => void onVote(option.id)}
          className="rounded-2xl bg-indigo-800 px-5 py-4 text-start text-xl font-bold break-words active:bg-amber-400 active:text-indigo-950 disabled:opacity-50"
        >
          {option.text}
        </button>
      ))}
      {error && (
        <p role="alert" className="text-center text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}

const BET_EMOJI: Record<number, string> = { 300: '💰', 600: '🔥', 1000: '💣' };

/** «مين الكذّاب؟», the last question: how sure am I? Won if I find the truth, lost if I'm fooled. */
function BetPicker({
  bet,
  maxBet,
  onChange,
}: {
  bet: number;
  maxBet: number;
  onChange: (bet: number) => void;
}) {
  const choices = [0, ...LIAR_BETS];
  return (
    <fieldset className="rounded-2xl border-2 border-amber-400/60 p-3">
      <legend className="px-2 font-bold text-amber-300">🎲 قديش متأكد؟ راهن قبل ما تختار</legend>
      <div className="grid grid-cols-4 gap-2" role="radiogroup">
        {choices.map((amount) => (
          <button
            key={amount}
            type="button"
            role="radio"
            aria-checked={bet === amount}
            disabled={amount > maxBet}
            onClick={() => onChange(amount)}
            className={`rounded-xl px-1 py-2 text-sm font-extrabold disabled:opacity-30 ${
              bet === amount ? 'bg-amber-400 text-indigo-950' : 'bg-indigo-800'
            }`}
          >
            {amount === 0 ? 'بلا رهان' : `${BET_EMOJI[amount] ?? ''} ${amount}`}
          </button>
        ))}
      </div>
      <p className="mt-2 text-center text-xs text-indigo-300">
        لقيت الصح؟ بتربحهن فوق نقاطك. انضحك عليك؟ بيروحوا.
      </p>
    </fieldset>
  );
}

/** «مين الكذّاب؟»: my turn to pick what my question is about. */
function CategoryButtons({ options }: { options: TriviaCategory[] }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onPick = async (category: TriviaCategory) => {
    setBusy(true);
    const res = await pickCategory(category);
    setBusy(false);
    if (!res.ok) setError(errorMessage(res.error.code));
  };

  return (
    <div className="flex w-full flex-col gap-4">
      <h1 className="text-center text-3xl font-extrabold">دورك! نقّي نوع السؤال 🎯</h1>
      {options.map((id) => {
        const c = categoryInfo(id);
        return (
          <button
            key={id}
            type="button"
            disabled={busy}
            onClick={() => void onPick(id)}
            className="flex items-center gap-4 rounded-2xl bg-indigo-800 px-5 py-5 text-2xl font-extrabold active:bg-amber-400 active:text-indigo-950 disabled:opacity-50"
          >
            <span className="text-4xl" aria-hidden="true">
              {c.emoji}
            </span>
            {c.title}
          </button>
        );
      })}
      {error && (
        <p role="alert" className="text-center text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}

function MyRank({ room, meId }: { room: RoomView; meId: string }) {
  const [error, setError] = useState<string | null>(null);
  const entry = ranked(room.players).find(({ player }) => player.id === meId);
  const isVip = room.players.find((p) => p.id === meId)?.isVip ?? false;
  const over = room.phase === 'GAME_OVER';
  if (!entry) return null;

  const onRestart = async () => {
    const res = await restartGame();
    setError(res.ok ? null : errorMessage(res.error.code));
  };

  return (
    <>
      <Message
        emoji={MEDALS[entry.rank - 1] ?? '👏'}
        title={over && entry.rank === 1 ? 'إنت بطل السهرة! 👑' : `مركزك: ${entry.rank}`}
      >
        <span className="text-3xl font-extrabold tabular-nums">{entry.player.score} نقطة</span>
      </Message>
      {over &&
        (isVip ? (
          <button
            type="button"
            onClick={() => void onRestart()}
            className="w-full rounded-2xl bg-amber-400 px-6 py-4 text-2xl font-extrabold text-indigo-950"
          >
            نلعب كمان مرّة؟ 🔁
          </button>
        ) : (
          <p className="text-center text-indigo-300">ناطرين صاحب التاج 👑 يقرر إذا منكمّل</p>
        ))}
      {error && (
        <p role="alert" className="text-center text-rose-300">
          {error}
        </p>
      )}
    </>
  );
}

function Message({
  emoji,
  title,
  children,
}: {
  emoji: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <span className="text-7xl">{emoji}</span>
      <h1 className="text-3xl font-extrabold">{title}</h1>
      {children && <div className="text-lg text-indigo-200">{children}</div>}
    </div>
  );
}
