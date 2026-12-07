import type { AnswerView, GameView, MatchupView, RoomView } from '@sahra/shared';
import { type ReactNode, useState } from 'react';
import { errorMessage } from '../../lib/errors';
import { restartGame } from '../../lib/room-actions';
import { Countdown } from '../Countdown';
import { PlayerAvatar } from '../PlayerAvatar';
import { PromptText } from '../PromptText';
import { MEDALS, playerById, ranked, roundHint, roundTitle } from './game-utils';

/** The shared screen during a game: one view per phase. */
export function HostGame({ room }: { room: RoomView }) {
  const game = room.game;
  if (!game) return null;

  switch (room.phase) {
    case 'ROUND_INTRO':
      return (
        <Stage>
          <p className="text-3xl text-indigo-300">{game.roundKind === 'FINAL' ? '🔥' : '🎬'}</p>
          <h1 className="text-8xl font-extrabold">{roundTitle(game)}</h1>
          <p className="text-3xl text-indigo-200">{roundHint(game)}</p>
          <PackBadge pack={game.pack} />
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
          <Countdown deadline={room.deadline} />
          <h1 className="text-6xl font-extrabold">جاوبوا عموبايلاتكن! 📱</h1>
          <ul className="flex flex-wrap justify-center gap-8">
            {room.players.map((p) => {
              const answered = game.answeredPlayerIds.includes(p.id);
              return (
                <li key={p.id} className="flex flex-col items-center gap-2">
                  <div className="relative">
                    <PlayerAvatar player={p} size="lg" />
                    {answered && (
                      <span className="absolute -end-2 -bottom-2 grid size-10 place-items-center rounded-full bg-emerald-500 text-2xl">
                        ✓
                      </span>
                    )}
                  </div>
                  <span className={`text-xl font-bold ${answered ? '' : 'text-indigo-300'}`}>
                    {p.nickname}
                  </span>
                </li>
              );
            })}
          </ul>
        </Stage>
      );

    case 'VOTING':
    case 'MATCHUP_REVEAL':
      return game.matchup ? (
        <MatchupScreen
          room={room}
          matchup={game.matchup}
          label={`${game.matchupIndex + 1} من ${game.matchupCount}`}
        />
      ) : null;

    case 'ROUND_RESULTS':
      return (
        <Stage>
          <h1 className="text-6xl font-extrabold">نتايج {roundTitle(game).replace('!', '')}</h1>
          <Scoreboard room={room} />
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
}: {
  room: RoomView;
  matchup: MatchupView;
  label: string;
}) {
  const revealed = matchup.result !== null;
  const result = matchup.result;
  const many = matchup.answers.length > 2;
  const totalVotes = matchup.answers.reduce((n, a) => n + (a.reveal?.voterIds.length ?? 0), 0);

  return (
    <main className="flex min-h-full flex-col gap-8 p-10">
      <header className="flex items-center justify-between gap-6">
        <span className="text-2xl text-indigo-300 tabular-nums">{label}</span>
        {!revealed && <Countdown deadline={room.deadline} size="sm" />}
      </header>

      <PromptText text={matchup.prompt} className="text-center text-5xl" />

      <ul
        className={`grid flex-1 content-center gap-6 ${many ? 'grid-cols-2 xl:grid-cols-4' : 'grid-cols-2'}`}
      >
        {matchup.answers.map((answer) => (
          <AnswerCard
            key={answer.id}
            room={room}
            answer={answer}
            big={!many}
            winner={result?.winnerAnswerId === answer.id}
          />
        ))}
      </ul>

      <footer className="flex min-h-16 items-center justify-center gap-4 text-3xl font-bold">
        {!revealed && (
          <>
            <span className="text-indigo-200">
              صوّتوا عالأهضم! {matchup.votedPlayerIds.length}/{matchup.voterCount}
            </span>
            {matchup.votedPlayerIds.map((id) => {
              const p = playerById(room, id);
              return p ? <PlayerAvatar key={id} player={p} size="sm" /> : null;
            })}
          </>
        )}
        {result?.sweep && (
          <span className="animate-bounce text-amber-300">سهرة كاملة! 🔥 كل الأصوات إلو</span>
        )}
        {result?.forfeit && <span className="text-indigo-200">ربح لأنو التاني ما جاوب 😴</span>}
        {result && !result.forfeit && result.winnerAnswerId === null && (
          <span className="text-indigo-200">
            {totalVotes === 0 ? 'ما حدا صوّت 🤷' : 'تعادل! 🤝'}
          </span>
        )}
      </footer>
    </main>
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
  const author = answer.reveal ? playerById(room, answer.reveal.authorId) : undefined;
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

function Scoreboard({ room }: { room: RoomView }) {
  const roundPoints = room.game?.roundPoints ?? {};
  return (
    <ol className="flex w-full max-w-3xl flex-col gap-3">
      {ranked(room.players).map(({ player, rank }) => (
        <li
          key={player.id}
          className="flex items-center gap-4 rounded-2xl bg-indigo-900/60 px-6 py-3 text-3xl"
        >
          <span className="w-12 text-indigo-300 tabular-nums">{MEDALS[rank - 1] ?? rank}</span>
          <PlayerAvatar player={player} size="sm" />
          <span className="flex-1 truncate font-bold">{player.nickname}</span>
          {(roundPoints[player.id] ?? 0) > 0 && (
            <Points value={roundPoints[player.id] ?? 0} className="text-2xl text-emerald-300" />
          )}
          <span className="w-28 text-end font-extrabold tabular-nums">{player.score}</span>
        </li>
      ))}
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

/** "+200": kept left-to-right, or RTL layout would show it as "200+". */
function Points({ value, className = '' }: { value: number; className?: string }) {
  return (
    <bdi dir="ltr" className={`tabular-nums ${className}`}>
      +{value}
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
