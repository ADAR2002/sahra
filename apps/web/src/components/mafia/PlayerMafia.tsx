import {
  type Ack,
  MAFIA_NOBODY,
  type MafiaMeView,
  mafiaTeam,
  type MeView,
  type PlayerView,
  type RoomView,
} from '@sahra/shared';
import { type ReactNode, useState } from 'react';
import { useBuzz } from '../../hooks/useDevice';
import { errorMessage } from '../../lib/errors';
import { mafiaNight, mafiaReady, mafiaSkip, mafiaVote, restartGame } from '../../lib/room-actions';
import { Countdown } from '../Countdown';
import { PlayerAvatar } from '../PlayerAvatar';
import { NIGHT_PROMPT, playersById, ROLES, TEAMS } from './mafia-utils';

/** The phone during «مافيا الحارة»: your secret, and what you may do right now. */
export function PlayerMafia({
  room,
  me,
  meId,
}: {
  room: RoomView;
  me: MeView | null;
  meId: string;
}) {
  const player = room.players.find((p) => p.id === meId);
  // Ignore a private view left over from another seat.
  const mine = me?.playerId === meId ? me.mafia : null;
  const needsYou =
    (room.phase === 'MAFIA_ROLES' && mine !== null && !mine.ready) ||
    (room.phase === 'MAFIA_NIGHT' && !!mine?.night && mine.night.myPick === null) ||
    (room.phase === 'MAFIA_VOTE' && !!mine?.vote && mine.vote.myVote === null);
  useBuzz(needsYou);
  if (!room.mafia || !player) return null;

  return (
    <div className="flex w-full max-w-sm flex-col items-center gap-6">
      <header className="flex w-full items-center justify-between gap-3 text-indigo-200">
        <span className="flex items-center gap-2">
          <PlayerAvatar player={player} size="sm" />
          <span className="font-bold">{player.nickname}</span>
        </span>
        {room.phase !== 'MAFIA_ROLES' && mine && <PeekRole mine={mine} room={room} small />}
      </header>
      {mine ? (
        <PhaseView room={room} mine={mine} me={player} />
      ) : (
        <Message emoji="⏳" title="لحظة…" />
      )}
    </div>
  );
}

function PhaseView({ room, mine, me }: { room: RoomView; mine: MafiaMeView; me: PlayerView }) {
  const m = room.mafia!;
  const byId = playersById(room);

  if (room.phase === 'GAME_OVER') {
    const won = m.winner === mafiaTeam(mine.role);
    const team = m.winner ? TEAMS[m.winner] : null;
    return (
      <>
        <Message emoji={won ? '🎉' : '😅'} title={won ? 'ربحنا!' : 'خسرنا هالمرّة'}>
          {team && `${team.emoji} ربحت ${team.name}`}
        </Message>
        {me.isVip ? (
          <RestartButton />
        ) : (
          <p className="text-center text-indigo-300">ناطرين صاحب التاج 👑</p>
        )}
      </>
    );
  }

  if (!mine.alive) {
    return (
      <Message emoji="👻" title="إنت برّا اللعبة">
        تفرّج بس، وما تحكي ولا كلمة 🤐
      </Message>
    );
  }

  switch (room.phase) {
    case 'MAFIA_ROLES':
      return (
        <>
          <PeekRole mine={mine} room={room} />
          <ReadyButton ready={mine.ready} />
        </>
      );

    case 'MAFIA_NIGHT': {
      const night = mine.night;
      if (!night) return <Message emoji="🌙" title="الحارة نايمة…" />;
      const picked = night.myPick !== null;
      const lastCheck = mine.checks.at(-1);
      return (
        <>
          <Countdown deadline={room.deadline} size="sm" />
          <h1 className="text-center text-2xl font-extrabold">🌙 {NIGHT_PROMPT[night.action]}</h1>
          {night.action === 'KILL' || !picked ? (
            <TargetList
              ids={night.targetIds}
              byId={byId}
              selected={night.myPick}
              notes={Object.fromEntries(
                Object.entries(night.partnerPicks).map(([partner, target]) => [
                  target,
                  `${byId(partner)?.nickname ?? '؟'} اختار هيك`,
                ]),
              )}
              onPick={mafiaNight}
            />
          ) : night.action === 'CHECK' && lastCheck ? (
            <Message
              emoji={lastCheck.isMafia ? '😈' : '😇'}
              title={`${byId(lastCheck.targetId)?.nickname ?? '؟'} ${lastCheck.isMafia ? 'من المافيا!' : 'مش من المافيا'}`}
            >
              خلّيها بقلبك… ونام هلّق 😴
            </Message>
          ) : (
            <Message emoji="😴" title="تمام! نام هلّق">
              ناطرين الصبح…
            </Message>
          )}
          {night.action === 'KILL' && picked && (
            <p className="text-center text-sm text-indigo-300">
              لازم تتفقوا عنفس الشخص. فيك تغيّر رأيك لحد ما تتفقوا.
            </p>
          )}
        </>
      );
    }

    case 'MAFIA_DAWN':
      return <Message emoji="☀️" title="طلع الصبح! اطّلع عالشاشة" />;

    case 'MAFIA_DISCUSSION':
      return (
        <>
          <Countdown deadline={room.deadline} size="sm" />
          <Message emoji="🗣️" title="تناقشوا!">
            مين المافيا برأيك؟ قول رأيك بصوت عالي
          </Message>
          {me.isVip && <SkipButton />}
        </>
      );

    case 'MAFIA_VOTE': {
      const vote = mine.vote;
      if (!vote) return <Message emoji="🗳️" title="عم يصوّتوا…" />;
      if (vote.myVote !== null) return <Message emoji="✅" title="صوّتت! اطّلع عالشاشة" />;
      return (
        <>
          <Countdown deadline={room.deadline} size="sm" />
          <h1 className="text-center text-2xl font-extrabold">🗳️ مين يطلع من الحارة؟</h1>
          <TargetList ids={vote.targetIds} byId={byId} selected={null} onPick={mafiaVote} />
        </>
      );
    }

    case 'MAFIA_VERDICT':
      return <Message emoji="📺" title="اطّلع عالشاشة" />;

    default:
      return null;
  }
}

/**
 * The secret role, shown only while pressed: put the phone down and nobody
 * glancing over sees anything. Mafia partners and the detective's answers
 * live under the same cover.
 */
function PeekRole({
  mine,
  room,
  small = false,
}: {
  mine: MafiaMeView;
  room: RoomView;
  small?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const r = ROLES[mine.role];
  const byId = playersById(room);
  const names = (ids: string[]) => ids.map((id) => byId(id)?.nickname ?? '؟').join('، ');
  const hold = {
    onPointerDown: () => setOpen(true),
    onPointerUp: () => setOpen(false),
    onPointerLeave: () => setOpen(false),
    onPointerCancel: () => setOpen(false),
    onKeyDown: (e: { key: string }) => (e.key === ' ' || e.key === 'Enter') && setOpen(true),
    onKeyUp: () => setOpen(false),
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
  };

  if (small) {
    return (
      <button
        type="button"
        {...hold}
        className="touch-none rounded-full bg-indigo-900 px-3 py-1 text-sm font-bold select-none"
      >
        {open ? `${r.emoji} ${r.name}` : '👁️ دوري'}
      </button>
    );
  }

  return (
    <button
      type="button"
      {...hold}
      aria-label="اضغط مطوّل لتشوف دورك"
      className={`flex min-h-72 w-full touch-none flex-col items-center justify-center gap-3 rounded-3xl p-6 ring-4 transition select-none ${
        open ? r.card : 'bg-indigo-900 ring-indigo-700'
      }`}
    >
      {open ? (
        <>
          <span className="text-7xl">{r.emoji}</span>
          <span className={`text-4xl font-extrabold ${r.text}`}>{r.name}</span>
          <span className="text-indigo-100">{r.goal}</span>
          {mine.partnerIds.length > 0 && (
            <span className="font-bold text-rose-200">معك بالمافيا: {names(mine.partnerIds)}</span>
          )}
          {mine.checks.map((c) => (
            <span key={c.targetId} className="text-sky-200">
              {byId(c.targetId)?.nickname}: {c.isMafia ? 'مافيا 😈' : 'مش مافيا 😇'}
            </span>
          ))}
        </>
      ) : (
        <>
          <span className="text-7xl">🃏</span>
          <span className="text-2xl font-bold">اضغط مطوّل لتشوف دورك</span>
          <span className="text-indigo-300">وخبّي الشاشة عن اللي حدّك 🤫</span>
        </>
      )}
    </button>
  );
}

function TargetList({
  ids,
  byId,
  selected,
  notes = {},
  onPick,
}: {
  ids: string[];
  byId: (id: string) => PlayerView | undefined;
  selected: string | null;
  /** Small text under a choice (the mafia see each other's picks). */
  notes?: Record<string, string>;
  onPick: (id: string) => Promise<Ack>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const choose = async (id: string) => {
    setBusy(true);
    const res = await onPick(id);
    setBusy(false);
    setError(res.ok ? null : errorMessage(res.error.code));
  };

  return (
    <div className="flex w-full flex-col gap-3">
      {ids.map((id) => {
        const player = id === MAFIA_NOBODY ? undefined : byId(id);
        const isSelected = id === selected;
        return (
          <button
            key={id}
            type="button"
            disabled={busy}
            aria-pressed={isSelected}
            onClick={() => void choose(id)}
            className={`flex items-center gap-3 rounded-2xl px-5 py-3 text-start text-xl font-bold disabled:opacity-50 ${
              isSelected ? 'bg-amber-400 text-indigo-950' : 'bg-indigo-800 active:bg-indigo-700'
            }`}
          >
            {player ? (
              <PlayerAvatar player={player} size="sm" />
            ) : (
              <span className="text-2xl">🤷</span>
            )}
            <span className="flex flex-col">
              {player?.nickname ?? 'ما حدا'}
              {notes[id] && <span className="text-sm font-normal opacity-80">{notes[id]}</span>}
            </span>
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

function ReadyButton({ ready }: { ready: boolean }) {
  const [error, setError] = useState<string | null>(null);
  if (ready) return <p className="text-center text-indigo-300">✅ تمام! ناطرين الباقيين…</p>;
  const onReady = async () => {
    const res = await mafiaReady();
    setError(res.ok ? null : errorMessage(res.error.code));
  };
  return (
    <>
      <button
        type="button"
        onClick={() => void onReady()}
        className="w-full rounded-2xl bg-amber-400 px-6 py-4 text-2xl font-extrabold text-indigo-950"
      >
        شفت دوري ✓
      </button>
      {error && <p className="text-rose-300">{error}</p>}
    </>
  );
}

function SkipButton() {
  const [error, setError] = useState<string | null>(null);
  const onSkip = async () => {
    const res = await mafiaSkip();
    setError(res.ok ? null : errorMessage(res.error.code));
  };
  return (
    <>
      <button
        type="button"
        onClick={() => void onSkip()}
        className="w-full rounded-2xl bg-white/10 px-6 py-3 text-xl font-bold"
      >
        خلص النقاش، يلّا نصوّت 👑
      </button>
      {error && <p className="text-rose-300">{error}</p>}
    </>
  );
}

function RestartButton() {
  const [error, setError] = useState<string | null>(null);
  const onRestart = async () => {
    const res = await restartGame();
    setError(res.ok ? null : errorMessage(res.error.code));
  };
  return (
    <>
      <button
        type="button"
        onClick={() => void onRestart()}
        className="w-full rounded-2xl bg-amber-400 px-6 py-4 text-2xl font-extrabold text-indigo-950"
      >
        نلعب كمان مرّة؟ 🔁
      </button>
      {error && <p className="text-rose-300">{error}</p>}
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
