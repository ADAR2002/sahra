import type { AnswerView, MatchupView, RoomView } from '@sahra/shared';
import { PlayerAvatar } from '../PlayerAvatar';
import { PromptText } from '../PromptText';
import { CategoryChip } from './CategoryChip';
import { HostCommentary } from './HostCommentary';
import { MEDALS, playerById, ranked, REVEAL_ORDER, revealStepS, signed } from './game-utils';

/**
 * «سهرة بلا تلفزيون»: what the host screen shows, sized for a phone. Each
 * phone shows it to its own player, so "me" is highlighted.
 */

/** The question, its answers, and (at the reveal) who wrote and picked what. */
export function PhoneMatchup({
  room,
  matchup,
  liar,
  meId,
}: {
  room: RoomView;
  matchup: MatchupView;
  liar: boolean;
  meId: string;
}) {
  const result = matchup.result;
  // Same order and pace as the host screen: players' fakes, the AI's, the truth last.
  const order = [...matchup.answers]
    .sort(
      (a, b) => REVEAL_ORDER[a.reveal?.kind ?? 'PLAYER'] - REVEAL_ORDER[b.reveal?.kind ?? 'PLAYER'],
    )
    .map((a) => a.id);
  const step = revealStepS(order.length);
  const about = matchup.aboutPlayerId ? playerById(room, matchup.aboutPlayerId) : undefined;
  const bets = result ? Object.entries(result.bets) : [];

  return (
    <section className="flex w-full flex-col gap-3">
      {about && (
        <p className="text-center font-bold text-amber-300">معلومة عن «{about.nickname}»</p>
      )}
      {matchup.category && (
        <p className="text-center">
          <CategoryChip category={matchup.category} />
        </p>
      )}
      <PromptText text={matchup.prompt} className="text-center text-xl" />

      <ul className="flex flex-col gap-2">
        {matchup.answers.map((answer) => (
          <PhoneAnswer
            key={answer.id}
            room={room}
            answer={answer}
            liar={liar}
            meId={meId}
            winner={!liar && result?.winnerAnswerId === answer.id}
            delayS={liar ? order.indexOf(answer.id) * step : 0}
          />
        ))}
      </ul>

      {!result && (
        <div className="flex flex-wrap items-center justify-center gap-1 text-indigo-200">
          صوّتوا {matchup.votedPlayerIds.length}/{matchup.voterCount}
          {matchup.votedPlayerIds.map((id) => {
            const p = playerById(room, id);
            return p ? <PlayerAvatar key={id} player={p} size="sm" /> : null;
          })}
        </div>
      )}
      {result?.sweep && <p className="text-center font-bold text-amber-300">كل الأصوات إلو! 🔥</p>}
      {result?.forfeit && <p className="text-center text-indigo-200">ربح لأنو التاني ما جاوب 😴</p>}
      {bets.length > 0 && (
        <ul
          className="reveal-in flex flex-col gap-1"
          style={{ animationDelay: `${(order.length - 1) * step + 0.8}s` }}
        >
          {bets.map(([id, won]) => (
            <li
              key={id}
              className={`text-center font-bold ${won > 0 ? 'text-emerald-300' : 'text-rose-300'}`}
            >
              {playerById(room, id)?.nickname} {won > 0 ? 'ربح الرهان 🔥' : 'خسر الرهان 💸'}{' '}
              <bdi dir="ltr">{signed(won)}</bdi>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PhoneAnswer({
  room,
  answer,
  liar,
  meId,
  winner,
  delayS,
}: {
  room: RoomView;
  answer: AnswerView;
  liar: boolean;
  meId: string;
  winner: boolean;
  delayS: number;
}) {
  const r = answer.reveal;
  const isTruth = r?.kind === 'TRUTH';
  const authors = (r?.authorIds ?? []).flatMap((id) => playerById(room, id) ?? []);
  const voters = (r?.voterIds ?? []).flatMap((id) => playerById(room, id) ?? []);
  const mine = r?.authorIds.includes(meId) ?? false;
  const highlight = isTruth
    ? 'bg-emerald-500 text-indigo-950'
    : winner
      ? 'bg-amber-400 text-indigo-950'
      : 'bg-indigo-900/70';

  return (
    <li
      className={`rounded-2xl p-3 transition-colors duration-700 ${highlight} ${mine ? 'ring-2 ring-amber-300' : ''}`}
      style={{ transitionDelay: `${delayS}s` }}
    >
      <p className="text-lg font-extrabold break-words">
        {answer.text ?? <span className="opacity-60">ما جاوب 😴</span>}
      </p>
      {r && (
        <div
          className="reveal-in mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
          style={{ animationDelay: `${delayS}s` }}
        >
          <span className="font-bold">
            {liar && r.kind === 'TRUTH' && '✅ الجواب الصح'}
            {liar && r.kind === 'DECOY' && '🤖 كذبة الآلة'}
            {(r.kind === 'PLAYER' || !liar) &&
              `${liar ? '🤥 ' : ''}${authors.map((p) => p.nickname).join(' و') || ''}${winner ? ' 🏆' : ''}`}
          </span>
          <span className="flex flex-wrap items-center gap-1">
            {voters.length > 0 && (liar ? (isTruth ? 'لقوه:' : 'وقعوا فيها:') : 'صوّتولو:')}
            {voters.map((p) => (
              <PlayerAvatar key={p.id} player={p} size="sm" />
            ))}
          </span>
          {r.points > 0 && (
            <bdi dir="ltr" className="ms-auto font-extrabold tabular-nums">
              {signed(r.points)}
            </bdi>
          )}
        </div>
      )}
    </li>
  );
}

/** Everyone's standing, with this round's points; "me" highlighted. */
export function PhoneScoreboard({ room, meId }: { room: RoomView; meId: string }) {
  const roundPoints = room.game?.roundPoints ?? {};
  const over = room.phase === 'GAME_OVER';
  const champions = ranked(room.players).filter(({ rank }) => rank === 1);

  return (
    <section className="flex w-full flex-col gap-3">
      {over && (
        <p className="text-center text-2xl font-extrabold text-amber-300">
          👑 {champions.map(({ player }) => player.nickname).join(' و')}{' '}
          {champions.length > 1 ? 'أبطال السهرة!' : 'بطل السهرة!'}
        </p>
      )}
      {room.game && (
        <HostCommentary compact moment={over ? 'GAME_OVER' : 'ROUND_END'} round={room.game.round} />
      )}
      <ol className="flex flex-col gap-2">
        {ranked(room.players).map(({ player, rank }) => {
          const points = roundPoints[player.id] ?? 0;
          return (
            <li
              key={player.id}
              className={`flex items-center gap-3 rounded-2xl px-3 py-2 ${player.id === meId ? 'bg-amber-400/20 ring-2 ring-amber-300' : 'bg-indigo-900/60'}`}
            >
              <span className="w-7 text-center tabular-nums">{MEDALS[rank - 1] ?? rank}</span>
              <PlayerAvatar player={player} size="sm" />
              <span className="flex-1 truncate font-bold">{player.nickname}</span>
              {points !== 0 && (
                <bdi
                  dir="ltr"
                  className={`text-sm tabular-nums ${points > 0 ? 'text-emerald-300' : 'text-rose-300'}`}
                >
                  {signed(points)}
                </bdi>
              )}
              <span className="w-14 text-end font-extrabold tabular-nums">{player.score}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
