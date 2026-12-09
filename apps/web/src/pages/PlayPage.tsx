import {
  joinRoomPayloadSchema,
  MAX_PLAYERS,
  minPlayersFor,
  NICKNAME_MAX_LENGTH,
  type RoomView,
  ROOM_CODE_LENGTH,
} from '@sahra/shared';
import { type FormEvent, type ReactNode, useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ConnectionBadge } from '../components/ConnectionBadge';
import { PlayerGame } from '../components/game/PlayerGame';
import { HowToPlayDetails } from '../components/HowToPlay';
import { PlayerMafia } from '../components/mafia/PlayerMafia';
import { liarSourceLabel } from '../components/LiarSourcePicker';
import { modeLabel } from '../components/ModePicker';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { themeLabel } from '../components/ThemePicker';
import { useWakeLock } from '../hooks/useDevice';
import { useOnConnect } from '../hooks/useOnConnect';
import { errorMessage } from '../lib/errors';
import { joinRoom, leaveRoom, rejoinAsPlayer, resumeThisTab, startGame } from '../lib/room-actions';
import { clearEnded, useRoom } from '../lib/room-store';
import { playerSession } from '../lib/session';

/** The phone controller. */
export function PlayPage() {
  const { room, me: myView, ended } = useRoom();
  const session = playerSession.current();
  // If this tab already holds a seat, we're resuming (refresh / reconnect), not joining.
  const [resuming, setResuming] = useState(() => session !== null);

  const resume = useCallback(() => {
    void resumeThisTab().finally(() => setResuming(false));
  }, []);
  useOnConnect(resume);
  // In a room, the phone must not fall asleep between turns.
  useWakeLock(room !== null && session !== null);

  if (ended) return <SessionEnded reason={ended} />;

  if (room && session && room.code === session.roomCode) {
    const me = room.players.find((p) => p.id === session.playerId);
    if (me) {
      return (
        <Screen>
          {room.phase === 'LOBBY' ? (
            <PlayerLobby room={room} meId={me.id} />
          ) : room.mafia ? (
            <PlayerMafia room={room} me={myView} meId={me.id} />
          ) : (
            <PlayerGame room={room} me={myView} meId={me.id} />
          )}
          {!room.hostConnected && (
            <p className="rounded-xl bg-amber-400/15 p-3 text-sm text-amber-200">
              شاشة العرض مقطوعة… ناطرينها ترجع 📺
            </p>
          )}
        </Screen>
      );
    }
  }

  if (resuming) {
    return (
      <Screen>
        <p className="text-xl text-indigo-200">عم نرجّعك عالغرفة…</p>
      </Screen>
    );
  }

  return (
    <Screen>
      <JoinForm />
    </Screen>
  );
}

function JoinForm() {
  const [params] = useSearchParams();
  const [roomCode, setRoomCode] = useState(() => (params.get('code') ?? '').toUpperCase());
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const remembered = playerSession.remembered();

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    // Same zod schema the server uses: instant feedback, zero duplicated rules.
    const parsed = joinRoomPayloadSchema.safeParse({ roomCode, nickname });
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      setError(field === 'roomCode' ? 'الكود لازم يكون ٤ أحرف إنكليزي' : 'اكتب اسمك (لحد ١٢ حرف)');
      return;
    }
    setBusy(true);
    const res = await joinRoom(parsed.data.roomCode, parsed.data.nickname);
    setBusy(false);
    setError(res.ok ? null : errorMessage(res.error.code));
  };

  const onRejoin = async () => {
    if (!remembered) return;
    setBusy(true);
    const res = await rejoinAsPlayer(remembered);
    setBusy(false);
    setError(res.ok ? null : errorMessage(res.error.code));
  };

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="flex w-full max-w-sm flex-col gap-5">
      <h1 className="text-center text-4xl font-extrabold">انضم للّعبة</h1>

      {remembered && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void onRejoin()}
          className="rounded-2xl border-2 border-amber-400 px-4 py-3 text-lg font-bold"
        >
          ارجع للغرفة <bdi dir="ltr">{remembered.roomCode}</bdi> باسم «{remembered.nickname}»
        </button>
      )}

      <label className="flex flex-col gap-2">
        <span className="text-indigo-200">كود الغرفة</span>
        <input
          value={roomCode}
          onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
          maxLength={ROOM_CODE_LENGTH}
          dir="ltr"
          lang="en"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="ABCD"
          className="rounded-xl bg-indigo-900 px-4 py-3 text-center font-mono text-3xl tracking-[0.3em] uppercase outline-none focus:ring-2 focus:ring-amber-400"
        />
      </label>

      <label className="flex flex-col gap-2">
        <span className="text-indigo-200">اسمك</span>
        <input
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          maxLength={
            NICKNAME_MAX_LENGTH * 2 /* emoji take 2 UTF-16 units; zod checks the real limit */
          }
          autoComplete="nickname"
          placeholder="شو بدنا نسمّيك؟"
          className="rounded-xl bg-indigo-900 px-4 py-3 text-xl outline-none focus:ring-2 focus:ring-amber-400"
        />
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
        {busy ? '…' : 'فوت!'}
      </button>
    </form>
  );
}

function PlayerLobby({ room, meId }: { room: RoomView; meId: string }) {
  const [error, setError] = useState<string | null>(null);
  const me = room.players.find((p) => p.id === meId)!;
  const vip = room.players.find((p) => p.isVip);
  const connectedCount = room.players.filter((p) => p.connected).length;
  const minPlayers = minPlayersFor(room.mode);

  const onStart = async () => {
    const res = await startGame();
    setError(res.ok ? null : errorMessage(res.error.code));
  };
  const onLeave = async () => {
    const res = await leaveRoom();
    if (!res.ok) setError(errorMessage(res.error.code));
  };

  return (
    <div className="flex w-full max-w-sm flex-col items-center gap-6">
      <PlayerAvatar player={me} size="lg" />
      <h1 className="text-3xl font-extrabold">أهلين {me.nickname}!</h1>

      <ul className="flex flex-wrap justify-center gap-3">
        {room.players.map((p) => (
          <li key={p.id} className="flex flex-col items-center gap-1">
            <PlayerAvatar player={p} size="sm" />
            <span className="max-w-16 truncate text-xs">{p.nickname}</span>
          </li>
        ))}
      </ul>
      <p className="text-indigo-300 tabular-nums">
        {room.players.length}/{MAX_PLAYERS} لاعبين
      </p>
      <p className="text-indigo-200">
        {room.mode === 'PARTY'
          ? `موضوع السهرة: ${themeLabel(room.theme)}`
          : room.mode === 'LIAR'
            ? `منلعب: ${modeLabel(room.mode)} · ${liarSourceLabel(room.liarSource)}`
            : `منلعب: ${modeLabel(room.mode)}`}
      </p>
      <HowToPlayDetails mode={room.mode} liarSource={room.liarSource} />

      {me.isVip ? (
        <div className="flex w-full flex-col items-center gap-2">
          <button
            type="button"
            disabled={connectedCount < minPlayers}
            onClick={() => void onStart()}
            className="w-full rounded-2xl bg-amber-400 px-6 py-4 text-2xl font-extrabold text-indigo-950 disabled:opacity-40"
          >
            يلّا نبلّش! 👑
          </button>
          {connectedCount < minPlayers && (
            <p className="text-sm text-indigo-300">بدنا {minPlayers} لاعبين عالأقل</p>
          )}
        </div>
      ) : (
        <p className="text-center text-indigo-200">
          ناطرين {vip ? `«${vip.nickname}» 👑` : 'صاحب التاج'} يبلّش اللعبة…
        </p>
      )}

      {error && (
        <p role="alert" className="text-center text-rose-300">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={() => void onLeave()}
        className="px-4 py-3 text-sm text-indigo-400 underline"
      >
        اطلع من الغرفة
      </button>
    </div>
  );
}

function SessionEnded({ reason }: { reason: 'KICKED' | 'REPLACED' | 'ROOM_CLOSED' }) {
  const text = {
    KICKED: 'المضيف طلّعك من الغرفة 🙃',
    REPLACED: 'فتحت اللعبة بمكان تاني، فكمّلنا هنيك 📱',
    ROOM_CLOSED: 'الغرفة سكّرت',
  }[reason];
  return (
    <Screen>
      <p className="text-center text-2xl">{text}</p>
      <button
        type="button"
        onClick={clearEnded}
        className="rounded-2xl bg-amber-400 px-6 py-3 text-xl font-bold text-indigo-950"
      >
        تمام
      </button>
    </Screen>
  );
}

function Screen({ children }: { children: ReactNode }) {
  return (
    // Padding clears the notch and the home bar (viewport-fit=cover in index.html).
    <main className="flex min-h-full flex-col items-center justify-center gap-6 px-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      {children}
      <ConnectionBadge />
    </main>
  );
}
