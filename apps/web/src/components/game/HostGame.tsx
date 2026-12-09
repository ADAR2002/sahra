import type { AnswerView, GameView, MatchupView, PlayerView, RoomView } from '@sahra/shared';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { errorMessage } from '../../lib/errors';
import { restartGame } from '../../lib/room-actions';
import { useFlip } from '../../lib/motion';
import { Confetti } from '../Confetti';
import { Countdown } from '../Countdown';
import { CountUp } from '../CountUp';
import { PlayerAvatar } from '../PlayerAvatar';
import { PromptText } from '../PromptText';
import { CategoryChip, categoryInfo } from './CategoryChip';
import { HostCommentary } from './HostCommentary';
import {
  signed,
  MEDALS,
  playerById,
  ranked,
  REVEAL_ORDER,
  revealStepS,
  roundEmoji,
  roundHint,
  roundTitle,
} from './game-utils';

/** The shared screen during a game: one view per phase. */
export function HostGame({ room }: { room: RoomView }) {
  const game = room.game;
  if (!game) return null;

  switch (room.phase) {
    case 'FACT_WRITING':
      return (
        <Stage>
          <Countdown deadline={room.deadline} tick />
          <h1 className="text-6xl font-extrabold">كل واحد يكتب شي غريب عن حالو! 🤫</h1>
          <p className="text-3xl text-indigo-200">
            شي حقيقي بس ما حدا بيصدّقو… وبعدين منشوف مين بيعرف رفقاتو منيح
          </p>
          <PlayersDone room={room} doneIds={game.answeredPlayerIds} />
        </Stage>
      );

    case 'CATEGORY_PICK':
      return (
        <Stage>
          <Countdown deadline={room.deadline} tick />
          <h1 className="text-6xl font-extrabold">مين بيختار نوع السؤال؟ 🎯</h1>
          <ul className="flex flex-col gap-5">
            {(game.categoryPicks ?? []).map((pick, i) => {
              const picker = playerById(room, pick.pickerId);
              return (
                <li
                  key={i}
                  className="flex items-center gap-5 rounded-3xl bg-indigo-900/60 px-8 py-4"
                >
                  {picker && <PlayerAvatar player={picker} size="sm" />}
                  <span className="w-40 truncate text-start text-3xl font-bold">
                    {picker?.nickname}
                  </span>
                  {pick.options.map((id) => {
                    const c = categoryInfo(id);
                    const chosen = pick.choice === id;
                    return (
                      <span
                        key={id}
                        className={`rounded-full px-5 py-2 text-2xl font-bold transition ${
                          chosen
                            ? 'scale-110 bg-amber-400 text-indigo-950'
                            : pick.choice
                              ? 'bg-indigo-900 text-indigo-500 opacity-50'
                              : 'bg-indigo-800 text-indigo-100'
                        }`}
                      >
                        {c.emoji} {c.title}
                      </span>
                    );
                  })}
                  {!pick.choice && <span className="animate-pulse text-2xl">🤔</span>}
                </li>
              );
            })}
          </ul>
        </Stage>
      );

    case 'ROUND_INTRO':
      return (
        <Stage>
          <p className="text-3xl text-indigo-300">{roundEmoji(game, room.mode)}</p>
          <h1 className="text-8xl font-extrabold">{roundTitle(game, room.mode)}</h1>
          <p className="text-3xl text-indigo-200">{roundHint(game, room.mode)}</p>
          {/* The prompt pack's name; the LIAR round plays trivia, not this pack. */}
          {game.roundKind !== 'LIAR' && <PackBadge pack={game.pack} />}
          {game.multiplier > 1 && (
            <p className="rounded-full bg-amber-400 px-8 py-2 text-4xl font-extrabold text-indigo-950">
              النقاط ×{game.multiplier}
            </p>
          )}
        </Stage>
      );

    case 'ANSWERING':
      return (
        <Stage>
          <Countdown deadline={room.deadline} tick />
          <h1 className="text-6xl font-extrabold">
            {game.groupFacts
              ? 'اكتبوا كذبات عن رفقاتكن! 🤥'
              : game.roundKind === 'LIAR'
                ? 'اكتبوا كذباتكن عالموبايل! 🤥'
                : 'جاوبوا عموبايلاتكن! 📱'}
          </h1>
          <PlayersDone room={room} doneIds={game.answeredPlayerIds} />
        </Stage>
      );

    case 'VOTING':
    case 'MATCHUP_REVEAL':
      return game.matchup ? (
        <MatchupScreen
          room={room}
          liar={game.roundKind === 'LIAR'}
          matchup={game.matchup}
          label={`${game.matchupIndex + 1} من ${game.matchupCount}`}
        />
      ) : null;

    case 'ROUND_RESULTS':
      return (
        <Stage>
          <h1 className="text-6xl font-extrabold">
            نتايج {roundTitle(game, room.mode).replace('!', '')}
          </h1>
          <HostCommentary moment="ROUND_END" round={game.round} />
          <Scoreboard room={room} animate />
        </Stage>
      );

    case 'GAME_OVER':
      return <GameOver room={room} />;

    default:
      return null;
  }
}

function MatchupScreen({
  room,
  matchup,
  label,
  liar,
}: {
  room: RoomView;
  matchup: MatchupView;
  label: string;
  liar: boolean;
}) {
  const revealed = matchup.result !== null;
  const result = matchup.result;
  const many = matchup.answers.length > 2;
  // Cards keep their place on screen; only the moment each one uncovers changes.
  const revealOrder = [...matchup.answers]
    .sort(
      (a, b) => REVEAL_ORDER[a.reveal?.kind ?? 'PLAYER'] - REVEAL_ORDER[b.reveal?.kind ?? 'PLAYER'],
    )
    .map((a) => a.id);
  const step = revealStepS(revealOrder.length);
  const totalVotes = matchup.answers.reduce((n, a) => n + (a.reveal?.voterIds.length ?? 0), 0);
  const about = matchup.aboutPlayerId ? playerById(room, matchup.aboutPlayerId) : undefined;

  return (
    <main className="flex min-h-full flex-col gap-8 p-10">
      <header className="flex items-center justify-between gap-6">
        <span className="text-2xl text-indigo-300 tabular-nums">{label}</span>
        {!revealed && <Countdown deadline={room.deadline} size="sm" tick />}
      </header>

      {about && (
        <p className="flex items-center justify-center gap-3 text-3xl font-bold text-amber-300">
          <PlayerAvatar player={about} size="sm" />
          معلومة عن «{about.nickname}»
        </p>
      )}
      {matchup.category && (
        <p className="text-center text-2xl">
          <CategoryChip category={matchup.category} />
        </p>
      )}
      <PromptText text={matchup.prompt} className="text-center text-5xl" />

      <ul
        className={`grid flex-1 content-center gap-6 ${many ? 'grid-cols-2 xl:grid-cols-4' : 'grid-cols-2'}`}
      >
        {matchup.answers.map((answer) =>
          liar ? (
            <LiarCard
              key={answer.id}
              room={room}
              answer={answer}
              delayS={revealOrder.indexOf(answer.id) * step}
            />
          ) : (
            <AnswerCard
              key={answer.id}
              room={room}
              answer={answer}
              big={!many}
              winner={result?.winnerAnswerId === answer.id}
            />
          ),
        )}
      </ul>

      <footer className="flex min-h-16 items-center justify-center gap-4 text-3xl font-bold">
        {!revealed && (
          <>
            <span className="text-indigo-200">
              {liar ? 'وين الجواب الصح؟ اختاروا عموبايلاتكن' : 'صوّتوا عالأهضم!'}
              {matchup.betting && <span className="text-amber-300"> وراهنوا 🎲</span>}{' '}
              {matchup.votedPlayerIds.length}/{matchup.voterCount}
            </span>
            {matchup.votedPlayerIds.map((id) => {
              const p = playerById(room, id);
              return p ? <PlayerAvatar key={id} player={p} size="sm" /> : null;
            })}
          </>
        )}
        {result && Object.keys(result.bets).length > 0 && (
          <BetResults
            room={room}
            bets={result.bets}
            delayS={(revealOrder.length - 1) * step + 0.8}
          />
        )}
        {result?.sweep && (
          <span className="animate-bounce text-amber-300">سهرة كاملة! 🔥 كل الأصوات إلو</span>
        )}
        {result?.forfeit && <span className="text-indigo-200">ربح لأنو التاني ما جاوب 😴</span>}
        {!liar && result && !result.forfeit && result.winnerAnswerId === null && (
          <span className="text-indigo-200">
            {totalVotes === 0 ? 'ما حدا صوّت 🤷' : 'تعادل! 🤝'}
          </span>
        )}
      </footer>
    </main>
  );
}

/** The last question's bets, once the truth is out: who won, who lost. */
function BetResults({
  room,
  bets,
  delayS,
}: {
  room: RoomView;
  bets: Record<string, number>;
  delayS: number;
}) {
  return (
    <ul
      className="reveal-in flex flex-wrap justify-center gap-4"
      style={{ animationDelay: `${delayS}s` }}
    >
      {Object.entries(bets).map(([id, won]) => {
        const p = playerById(room, id);
        if (!p) return null;
        return (
          <li
            key={id}
            className={`flex items-center gap-3 rounded-full px-5 py-2 ${won > 0 ? 'bg-emerald-500/20' : 'bg-rose-500/20'}`}
          >
            <PlayerAvatar player={p} size="sm" />
            {p.nickname} {won > 0 ? 'ربح الرهان 🔥' : 'خسر الرهان 💸'}
            <Points value={won} className={won > 0 ? 'text-emerald-300' : 'text-rose-300'} />
          </li>
        );
      })}
    </ul>
  );
}

/** Everyone's avatar, ticked once they've sent what this phase asks for. */
function PlayersDone({ room, doneIds }: { room: RoomView; doneIds: string[] }) {
  return (
    <ul className="flex flex-wrap justify-center gap-8">
      {room.players.map((p) => {
        const done = doneIds.includes(p.id);
        return (
          <li key={p.id} className="flex flex-col items-center gap-2">
            <div className="relative">
              <PlayerAvatar player={p} size="lg" />
              {done && (
                <span className="absolute -end-2 -bottom-2 grid size-10 place-items-center rounded-full bg-emerald-500 text-2xl">
                  ✓
                </span>
              )}
            </div>
            <span className={`text-xl font-bold ${done ? '' : 'text-indigo-300'}`}>
              {p.nickname}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function AnswerCard({
  room,
  answer,
  big,
  winner,
}: {
  room: RoomView;
  answer: AnswerView;
  big: boolean;
  winner: boolean;
}) {
  const authorId = answer.reveal?.authorIds[0];
  const author = authorId ? playerById(room, authorId) : undefined;
  return (
    <li
      className={`flex flex-col justify-between gap-4 rounded-3xl p-6 transition ${winner ? 'bg-amber-400 text-indigo-950 ring-8 ring-amber-200' : 'bg-indigo-900/70'}`}
    >
      <p className={`font-extrabold break-words ${big ? 'text-5xl' : 'text-3xl'}`}>
        {answer.text ?? <span className="opacity-60">ما جاوب 😴</span>}
      </p>

      {answer.reveal && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-1">
            {answer.reveal.voterIds.map((id) => {
              const p = playerById(room, id);
              return p ? <PlayerAvatar key={id} player={p} size="sm" /> : null;
            })}
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-3 text-2xl font-bold">
              {author && <PlayerAvatar player={author} size="sm" />}
              {author?.nickname}
              {winner && ' 🏆'}
            </span>
            <Points value={answer.reveal.points} className="text-3xl font-extrabold" />
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * A "مين الكذّاب" option. While voting it's just text; at the reveal it
 * uncovers after `delayS`: whose fake it was (or the AI's, or the truth) and
 * who fell for it.
 */
function LiarCard({
  room,
  answer,
  delayS,
}: {
  room: RoomView;
  answer: AnswerView;
  delayS: number;
}) {
  const r = answer.reveal;
  const isTruth = r?.kind === 'TRUTH';
  const voters = (r?.voterIds ?? []).flatMap((id) => playerById(room, id) ?? []);
  const authors = (r?.authorIds ?? []).flatMap((id) => playerById(room, id) ?? []);

  return (
    <li
      className={`flex flex-col justify-between gap-4 rounded-3xl p-6 transition-colors duration-700 ${isTruth ? 'bg-emerald-500 text-indigo-950 ring-8 ring-emerald-200' : 'bg-indigo-900/70'}`}
      // The truth lights up green only when its turn in the reveal comes.
      style={{ transitionDelay: `${delayS}s` }}
    >
      <p className="text-4xl font-extrabold break-words">{answer.text}</p>

      {r && (
        <div className="reveal-in flex flex-col gap-3" style={{ animationDelay: `${delayS}s` }}>
          <div className="flex flex-wrap items-center gap-2 text-2xl font-bold">
            {r.kind === 'TRUTH' && '✅ الجواب الصح'}
            {r.kind === 'DECOY' && '🤖 كذبة الآلة'}
            {r.kind === 'PLAYER' && (
              <>
                🤥 كذبة
                {authors.map((p) => (
                  <span key={p.id} className="flex items-center gap-1">
                    <PlayerAvatar player={p} size="sm" />
                    {p.nickname}
                  </span>
                ))}
              </>
            )}
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="flex flex-wrap items-center gap-1 text-lg">
              {voters.length > 0 && (isTruth ? 'لقوه:' : 'وقعوا فيها:')}
              {voters.map((p) => (
                <PlayerAvatar key={p.id} player={p} size="sm" />
              ))}
              {voters.length === 0 && !isTruth && <span className="opacity-60">ما حدا صدّقها</span>}
            </span>
            {r.points > 0 && (
              <span className="text-2xl font-extrabold">
                <Points value={r.points} />
                {isTruth && voters.length > 1 && <span className="text-lg"> لكل واحد</span>}
              </span>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

/** How long the board shows the old order before sliding into the new one. */
const SETTLE_MS = 900;

/**
 * Standings. With `animate` (after a round) it opens in the order from BEFORE
 * this round's points, then the rows slide into the new order while the
 * scores count up: you see who overtook whom.
 */
function Scoreboard({ room, animate = false }: { room: RoomView; animate?: boolean }) {
  const roundPoints = room.game?.roundPoints ?? {};
  const [settled, setSettled] = useState(!animate);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (settled) return;
    const timer = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [settled]);

  const before = (p: PlayerView) => p.score - (roundPoints[p.id] ?? 0);
  const rows = settled
    ? ranked(room.players)
    : ranked(room.players.map((p) => ({ ...p, score: before(p) })));
  useFlip(list, rows.map((r) => r.player.id).join());

  return (
    <ol ref={list} className="flex w-full max-w-3xl flex-col gap-3">
      {rows.map(({ player, rank }) => {
        const real = room.players.find((p) => p.id === player.id)!;
        return (
          <li
            key={player.id}
            data-flip-id={player.id}
            className="flex items-center gap-4 rounded-2xl bg-indigo-900/60 px-6 py-3 text-3xl"
          >
            <span className="w-12 text-indigo-300 tabular-nums">{MEDALS[rank - 1] ?? rank}</span>
            <PlayerAvatar player={real} size="sm" />
            <span className="flex-1 truncate font-bold">{real.nickname}</span>
            {(roundPoints[real.id] ?? 0) !== 0 && (
              <Points
                value={roundPoints[real.id] ?? 0}
                className={`text-2xl ${(roundPoints[real.id] ?? 0) > 0 ? 'text-emerald-300' : 'text-rose-300'}`}
              />
            )}
            <span className="w-28 text-end font-extrabold">
              {animate ? (
                <CountUp from={before(real)} to={real.score} delayMs={SETTLE_MS} />
              ) : (
                <span className="tabular-nums">{real.score}</span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function GameOver({ room }: { room: RoomView }) {
  const [error, setError] = useState<string | null>(null);
  const top = ranked(room.players).filter(({ rank }) => rank === 1);

  const onRestart = async () => {
    const res = await restartGame();
    setError(res.ok ? null : errorMessage(res.error.code));
  };

  return (
    <Stage tight>
      <Confetti />
      <p className="text-4xl text-indigo-300">خلصت السهرة!</p>
      <div className="flex gap-10">
        {top.map(({ player }) => (
          <div key={player.id} className="flex flex-col items-center gap-3">
            <span className="text-6xl">👑</span>
            <PlayerAvatar player={player} size="lg" />
            <span className="text-5xl font-extrabold">{player.nickname}</span>
          </div>
        ))}
      </div>
      <p className="text-3xl text-amber-300">{top.length > 1 ? 'أبطال السهرة!' : 'بطل السهرة!'}</p>
      {room.game && <HostCommentary moment="GAME_OVER" round={room.game.round} />}
      <Scoreboard room={room} />
      <button
        type="button"
        onClick={() => void onRestart()}
        className="rounded-2xl bg-amber-400 px-12 py-4 text-3xl font-extrabold text-indigo-950"
      >
        نلعب كمان مرّة؟ 🔁
      </button>
      {error && <p className="text-rose-300">{error}</p>}
    </Stage>
  );
}

/** Which pack this game plays, and whether the AI wrote it. */
function PackBadge({ pack }: { pack: GameView['pack'] }) {
  return (
    <p className="flex items-center gap-3 text-2xl text-indigo-300">
      {pack.title}
      {pack.source === 'ai' && (
        <span className="rounded-full bg-fuchsia-500/20 px-3 py-1 text-lg font-bold text-fuchsia-200">
          ✨ AI
        </span>
      )}
    </p>
  );
}

/** "+200" / "−300": kept left-to-right, or RTL layout would show it as "200+". */
function Points({ value, className = '' }: { value: number; className?: string }) {
  return (
    <bdi dir="ltr" className={`tabular-nums ${className}`}>
      {signed(value)}
    </bdi>
  );
}

function Stage({ children, tight = false }: { children: ReactNode; tight?: boolean }) {
  return (
    <main
      className={`flex min-h-full flex-col items-center justify-center text-center ${tight ? 'gap-5 p-6' : 'gap-10 p-10'}`}
    >
      {children}
    </main>
  );
}
