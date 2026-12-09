import {
  createPhonesRoomPayloadSchema,
  type GameMode,
  joinRoomPayloadSchema,
  MAX_PLAYERS,
  minPlayersFor,
  NICKNAME_MAX_LENGTH,
  type RoomView,
  ROOM_CODE_LENGTH,
} from '@sahra/shared';
import { type FormEvent, type ReactNode, useCallback, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Link, useSearchParams } from 'react-router';
import { ConnectionBadge } from '../components/ConnectionBadge';
import { PlayerGame } from '../components/game/PlayerGame';
import { CharacterPicker } from '../components/CharacterPicker';
import { HowToPlayDetails } from '../components/HowToPlay';
import { PlayerMafia } from '../components/mafia/PlayerMafia';
import { LiarSourcePicker, liarSourceLabel } from '../components/LiarSourcePicker';
import { ModePicker, modeLabel } from '../components/ModePicker';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { ThemePicker, themeLabel } from '../components/ThemePicker';
import { useWakeLock } from '../hooks/useDevice';
import { useOnConnect } from '../hooks/useOnConnect';
import { errorMessage } from '../lib/errors';
import { isLocalOnly, joinUrlFor } from '../lib/join-url';
import {
  createPhonesRoom,
  joinRoom,
  kickPlayer,
  leaveRoom,
  rejoinAsPlayer,
  resumeThisTab,
  startGame,
} from '../lib/room-actions';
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
          {room.screen === 'TV' && !room.hostConnected && (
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
      <EntryForms />
    </Screen>
  );
}

/** /play joins a room; /play?new=1 opens a room with no TV («سهرة بلا تلفزيون»). */
function EntryForms() {
  const [params] = useSearchParams();
  return params.get('new') ? <CreateForm /> : <JoinForm />;
}

function CreateForm() {
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = createPhonesRoomPayloadSchema.safeParse({ nickname });
    if (!parsed.success) {
      setError('اكتب اسمك (لحد ١٢ حرف)');
      return;
    }
    setBusy(true);
    const res = await createPhonesRoom(parsed.data.nickname);
    setBusy(false);
    setError(res.ok ? null : errorMessage(res.error.code));
  };

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="flex w-full max-w-sm flex-col gap-5">
      <h1 className="text-center text-4xl font-extrabold">📱 سهرة بلا تلفزيون</h1>
      <p className="text-center text-indigo-200">
        بتفتح غرفة من موبايلك، وكل واحد بيلعب ويتفرّج من موبايلو.
      </p>
      <NicknameField value={nickname} onChange={setNickname} />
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
        {busy ? '…' : 'افتح الغرفة!'}
      </button>
      <Link to="/play" className="text-center text-sm text-indigo-300 underline">
        عندك كود غرفة؟ فوت عليها
      </Link>
    </form>
  );
}

function NicknameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="text-indigo-200">اسمك</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={
          NICKNAME_MAX_LENGTH * 2 /* emoji take 2 UTF-16 units; zod checks the real limit */
        }
        autoComplete="nickname"
        placeholder="شو بدنا نسمّيك؟"
        className="rounded-xl bg-indigo-900 px-4 py-3 text-xl outline-none focus:ring-2 focus:ring-amber-400"
      />
    </label>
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

      <NicknameField value={nickname} onChange={setNickname} />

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
      <Link to="/play?new=1" className="text-center text-sm text-indigo-300 underline">
        ما في تلفزيون؟ افتح غرفة من موبايلك 📱
      </Link>
    </form>
  );
}

function PlayerLobby({ room, meId }: { room: RoomView; meId: string }) {
  const [error, setError] = useState<string | null>(null);
  const me = room.players.find((p) => p.id === meId)!;
  const vip = room.players.find((p) => p.isVip);
  const connectedCount = room.players.filter((p) => p.connected).length;
  const minPlayers = minPlayersFor(room.mode);
  const phones = room.screen === 'PHONES';
  // No screen: the VIP sets the game up from their phone.
  const setsUp = phones && me.isVip;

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
      {phones ? (
        <>
          <InvitePanel code={room.code} />
          <CharacterPicker room={room} meId={meId} />
        </>
      ) : (
        <>
          <h1 className="text-3xl font-extrabold">أهلين {me.nickname}!</h1>
          <CharacterPicker room={room} meId={meId} big />
        </>
      )}

      <ul className="flex flex-wrap justify-center gap-3">
        {room.players.map((p) => (
          <li key={p.id} className="relative flex flex-col items-center gap-1">
            <PlayerAvatar player={p} size="sm" />
            <span className="max-w-16 truncate text-xs">{p.nickname}</span>
            {setsUp && p.id !== me.id && <KickButton name={p.nickname} playerId={p.id} />}
          </li>
        ))}
      </ul>
      <p className="text-indigo-300 tabular-nums">
        {room.players.length}/{MAX_PLAYERS} لاعبين
      </p>
      {setsUp ? (
        <div className="flex w-full flex-col items-center gap-4">
          <ModePicker current={room.mode} modes={PHONE_MODES} />
          {room.mode === 'PARTY' && <ThemePicker current={room.theme} />}
          {room.mode === 'LIAR' && <LiarSourcePicker current={room.liarSource} />}
        </div>
      ) : (
        <p className="text-indigo-200">
          {room.mode === 'PARTY'
            ? `موضوع السهرة: ${themeLabel(room.theme)}`
            : room.mode === 'LIAR'
              ? `منلعب: ${modeLabel(room.mode)} · ${liarSourceLabel(room.liarSource)}`
              : `منلعب: ${modeLabel(room.mode)}`}
        </p>
      )}
      <HowToPlayDetails mode={room.mode} liarSource={room.liarSource} phonesOnly={phones} />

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

/** The Mafia needs a screen for its narrator, so a room with no TV doesn't offer it. */
const PHONE_MODES: GameMode[] = ['PARTY', 'LIAR'];

/** «سهرة بلا تلفزيون»: the room code, a link to send, and a QR for whoever's sitting next to you. */
function InvitePanel({ code }: { code: string }) {
  const url = joinUrlFor(code);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);

  const onShare = async () => {
    const text = `تعا العب معنا «سهرة»! كود الغرفة ${code}`;
    if (navigator.share) {
      // Cancelling the share sheet rejects: nothing to do.
      await navigator.share({ title: 'سهرة', text, url }).catch(() => undefined);
      return;
    }
    await navigator.clipboard?.writeText(`${text}\n${url}`).catch(() => undefined);
    setCopied(true);
  };

  return (
    <section className="flex w-full flex-col items-center gap-3 rounded-3xl bg-indigo-900/50 p-5 text-center">
      <p className="text-indigo-300">كود الغرفة</p>
      {/* Latin letters: keep LTR so the code reads B-C-D-F, not reversed. */}
      <p dir="ltr" className="font-mono text-6xl font-extrabold tracking-[0.2em] text-amber-400">
        {code}
      </p>
      <div className="flex w-full gap-2">
        <button
          type="button"
          onClick={() => void onShare()}
          className="flex-1 rounded-2xl bg-amber-400 px-4 py-3 text-lg font-extrabold text-indigo-950"
        >
          {copied ? 'نسخت الرابط ✅' : 'ابعت للشلّة 📲'}
        </button>
        <button
          type="button"
          aria-pressed={showQr}
          onClick={() => setShowQr((v) => !v)}
          className="rounded-2xl bg-indigo-800 px-4 py-3 text-lg font-bold"
        >
          QR
        </button>
      </div>
      {showQr && (
        <div className="rounded-2xl bg-white p-3">
          <QRCodeSVG value={url} size={180} marginSize={0} title="امسح لتفوت عاللعبة" />
        </div>
      )}
      {isLocalOnly() && (
        <p className="rounded-xl bg-amber-400/15 p-2 text-xs text-amber-200">
          ⚠️ فاتح عـ localhost: الموبايلات التانية ما رح توصل. افتح من عنوان الـ IP تبع جهازك.
        </p>
      )}
    </section>
  );
}

function KickButton({ name, playerId }: { name: string; playerId: string }) {
  const onKick = () => {
    if (window.confirm(`أكيد بدك تطلّع «${name}» من الغرفة؟`)) void kickPlayer(playerId);
  };
  return (
    <button
      type="button"
      onClick={onKick}
      aria-label={`طرد ${name}`}
      className="absolute -end-1 -top-1 flex size-5 items-center justify-center rounded-full bg-indigo-950 text-xs text-rose-300"
    >
      ✕
    </button>
  );
}

function SessionEnded({ reason }: { reason: 'KICKED' | 'REPLACED' | 'ROOM_CLOSED' }) {
  const text = {
    KICKED: 'انطلعت من الغرفة 🙃',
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
