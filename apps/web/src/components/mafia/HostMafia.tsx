import {
  MAFIA_NOBODY,
  type MafiaRole,
  type MafiaView,
  type PlayerView,
  type RoomView,
} from '@sahra/shared';
import { type ReactNode, useState } from 'react';
import { errorMessage } from '../../lib/errors';
import { mafiaSkip, restartGame } from '../../lib/room-actions';
import { Confetti } from '../Confetti';
import { Countdown } from '../Countdown';
import { HostCommentary } from '../game/HostCommentary';
import { PlayerAvatar } from '../PlayerAvatar';
import { playersById, ROLES, roleCountsText, TEAMS } from './mafia-utils';

/** The shared screen during «مافيا الحارة»: never shows a living player's role. */
export function HostMafia({ room }: { room: RoomView }) {
  const m = room.mafia;
  if (!m) return null;
  const byId = playersById(room);

  switch (room.phase) {
    case 'MAFIA_ROLES':
      return (
        <Stage>
          <p className="text-3xl text-indigo-300">🕵️ مافيا الحارة</p>
          <h1 className="text-7xl font-extrabold">كل واحد يشوف دوره بالسرّ 🤫</h1>
          <p className="text-3xl text-indigo-200">
            اضغطوا مطوّل عالبطاقة بموبايلاتكن، ولا تخلّوا حدا يطّلع!
          </p>
          <p className="rounded-full bg-white/10 px-6 py-2 text-2xl">
            بهالسهرة: {roleCountsText(m.roleCounts)}
          </p>
          <Town room={room} marks={m.readyIds} />
          <Countdown deadline={room.deadline} size="sm" />
        </Stage>
      );

    case 'MAFIA_NIGHT':
      return (
        <main className="night-fall fixed inset-0 flex flex-col items-center justify-center gap-8 bg-[#05060f] p-10 text-center">
          <span className="moon text-9xl" aria-hidden="true">
            🌙
          </span>
          <p className="text-3xl text-indigo-400">الليلة {m.night}</p>
          <h1 className="text-7xl font-extrabold text-indigo-100">الحارة نايمة…</h1>
          <p className="max-w-3xl text-3xl text-indigo-300">
            غمّضوا عيونكن 😴 وكل واحد يعمل شغلته عموبايله بالسرّ
          </p>
          <Countdown deadline={room.deadline} tick />
        </main>
      );

    case 'MAFIA_DAWN':
      return (
        <Stage>
          <span className="text-8xl" aria-hidden="true">
            ☀️
          </span>
          <h1 className="text-6xl font-extrabold">طلع الصبح على الحارة</h1>
          <DawnNews m={m} byId={byId} />
          <HostCommentary moment="MAFIA_DAWN" round={m.night} />
        </Stage>
      );

    case 'MAFIA_DISCUSSION':
      return (
        <Stage>
          <Countdown deadline={room.deadline} tick />
          <h1 className="text-7xl font-extrabold">مين المافيا؟ 🤔 تناقشوا!</h1>
          <MafiaLeft m={m} />
          <Town room={room} />
          <SkipButton />
        </Stage>
      );

    case 'MAFIA_VOTE':
      return (
        <Stage>
          <Countdown deadline={room.deadline} tick />
          <h1 className="text-7xl font-extrabold">صوّتوا: مين يطلع؟ 🗳️</h1>
          <p className="text-2xl text-indigo-300">من موبايلاتكن، وكل واحد صوت واحد</p>
          <Town room={room} marks={m.votedIds} />
        </Stage>
      );

    case 'MAFIA_VERDICT':
      return (
        <Stage>
          <Verdict m={m} byId={byId} />
          <HostCommentary moment="MAFIA_VERDICT" round={m.night} />
        </Stage>
      );

    case 'GAME_OVER':
      return <MafiaOver room={room} m={m} />;

    default:
      return null;
  }
}

function DawnNews({ m, byId }: { m: MafiaView; byId: (id: string) => PlayerView | undefined }) {
  const dawn = m.dawn;
  if (!dawn) return null;
  if (dawn.outcome === 'KILLED' && dawn.killedId) {
    const victim = byId(dawn.killedId);
    return victim ? (
      <OutCard player={victim} role={m.revealedRoles[victim.id]} title="ما عاد معنا 💀" />
    ) : null;
  }
  return (
    <p className="reveal-in text-5xl font-bold text-emerald-300">
      {dawn.outcome === 'SAVED'
        ? '🩺 المافيا ضربت… بس الدكتور لحّق! ما حدا مات'
        : '😮‍💨 ليلة هادية، ما حدا مات'}
    </p>
  );
}

function Verdict({ m, byId }: { m: MafiaView; byId: (id: string) => PlayerView | undefined }) {
  const verdict = m.verdict;
  if (!verdict) return null;
  const out = verdict.outId ? byId(verdict.outId) : undefined;

  // Who got votes, most first; "nobody" is a row like any other.
  const tally = new Map<string, string[]>();
  for (const [voter, target] of Object.entries(verdict.votes)) {
    tally.set(target, [...(tally.get(target) ?? []), voter]);
  }
  const rows = [...tally.entries()].sort((a, b) => b[1].length - a[1].length);

  return (
    <>
      {out ? (
        <OutCard player={out} role={m.revealedRoles[out.id]} title="طلع من الحارة 🚪" />
      ) : (
        <h1 className="reveal-in text-6xl font-extrabold">ما حدا طلع اليوم 🤷</h1>
      )}
      <ul className="flex w-full max-w-4xl flex-col gap-3">
        {rows.map(([target, voters]) => {
          const player = target === MAFIA_NOBODY ? undefined : byId(target);
          return (
            <li
              key={target}
              className="flex items-center justify-between gap-4 rounded-2xl bg-indigo-900/60 px-6 py-3"
            >
              <span className="flex items-center gap-3 text-3xl font-bold">
                {player ? <PlayerAvatar player={player} size="sm" /> : '🤷'}
                {player?.nickname ?? 'ما حدا'}
              </span>
              <span className="flex flex-wrap justify-end gap-1">
                {voters.map((id) => {
                  const voter = byId(id);
                  return voter ? <PlayerAvatar key={id} player={voter} size="sm" /> : null;
                })}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function MafiaOver({ room, m }: { room: RoomView; m: MafiaView }) {
  const [error, setError] = useState<string | null>(null);
  const winner = m.winner ? TEAMS[m.winner] : null;
  const onRestart = async () => {
    const res = await restartGame();
    setError(res.ok ? null : errorMessage(res.error.code));
  };
  return (
    <Stage tight>
      <Confetti />
      <p className="text-4xl text-indigo-300">خلصت اللعبة!</p>
      {winner && (
        <h1 className="text-7xl font-extrabold text-amber-300">
          {winner.emoji} ربحت {winner.name}!
        </h1>
      )}
      <HostCommentary moment="MAFIA_OVER" round={m.night} />
      <Town room={room} />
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

/** Someone just left the game, with their role (now public). */
function OutCard({
  player,
  role,
  title,
}: {
  player: PlayerView;
  role: MafiaRole | undefined;
  title: string;
}) {
  return (
    <div className="reveal-in flex flex-col items-center gap-3">
      <PlayerAvatar player={player} size="lg" />
      <p className="text-6xl font-extrabold">{player.nickname}</p>
      <p className="text-4xl text-indigo-200">{title}</p>
      {role && <RoleBadge role={role} big />}
    </div>
  );
}

/** Everyone, the dead greyed out with their role; `marks` get a ✓ (ready, voted). */
function Town({ room, marks }: { room: RoomView; marks?: string[] }) {
  const m = room.mafia!;
  return (
    <ul className="flex max-w-6xl flex-wrap justify-center gap-8">
      {room.players.map((p) => {
        const dead = !m.aliveIds.includes(p.id);
        const role = m.revealedRoles[p.id];
        return (
          <li
            key={p.id}
            className={`flex w-32 flex-col items-center gap-2 ${dead && room.phase !== 'GAME_OVER' ? 'opacity-50' : ''}`}
          >
            <div className="relative">
              <PlayerAvatar player={p} size="lg" />
              {dead && (
                <span className="absolute -end-2 -bottom-2 text-4xl" aria-label="برّا اللعبة">
                  💀
                </span>
              )}
              {marks?.includes(p.id) && (
                <span className="absolute -end-2 -bottom-2 grid size-10 place-items-center rounded-full bg-emerald-500 text-2xl">
                  ✓
                </span>
              )}
            </div>
            <span className="max-w-full truncate text-xl font-bold">{p.nickname}</span>
            {role && <RoleBadge role={role} />}
          </li>
        );
      })}
    </ul>
  );
}

function RoleBadge({ role, big = false }: { role: MafiaRole; big?: boolean }) {
  const r = ROLES[role];
  return (
    <span
      className={`rounded-full ring-2 ${r.card} ${r.text} font-bold ${big ? 'px-6 py-2 text-3xl' : 'px-3 py-0.5 text-sm'}`}
    >
      {r.emoji} {r.name}
    </span>
  );
}

function MafiaLeft({ m }: { m: MafiaView }) {
  const caught = Object.values(m.revealedRoles).filter((r) => r === 'MAFIA').length;
  const left = m.roleCounts.MAFIA - caught;
  return (
    <p className="text-3xl text-rose-300">
      {left === 1 ? 'في مافيا واحد لسّا بيناتكن 😈' : `في ${left} مافيا لسّا بيناتكن 😈`}
    </p>
  );
}

function SkipButton() {
  const [error, setError] = useState<string | null>(null);
  const onSkip = async () => {
    const res = await mafiaSkip();
    setError(res.ok ? null : errorMessage(res.error.code));
  };
  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        onClick={() => void onSkip()}
        className="rounded-2xl bg-white/10 px-8 py-3 text-2xl font-bold hover:bg-white/20"
      >
        خلص النقاش، يلّا نصوّت ⏭️
      </button>
      {error && <p className="text-rose-300">{error}</p>}
    </div>
  );
}

function Stage({ children, tight = false }: { children: ReactNode; tight?: boolean }) {
  return (
    <main
      className={`flex min-h-full flex-col items-center justify-center text-center ${tight ? 'gap-5 p-6' : 'gap-8 p-10'}`}
    >
      {children}
    </main>
  );
}
