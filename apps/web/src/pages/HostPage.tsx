import { MAX_PLAYERS, minPlayersFor, type PlayerView, type RoomView } from '@sahra/shared';
import { QRCodeSVG } from 'qrcode.react';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { ConnectionBadge } from '../components/ConnectionBadge';
import { HostGame } from '../components/game/HostGame';
import { HowToPlayCards } from '../components/HowToPlay';
import { HostMafia } from '../components/mafia/HostMafia';
import { LiarSourcePicker } from '../components/LiarSourcePicker';
import { ModePicker } from '../components/ModePicker';
import { useHostSounds } from '../components/game/host-sounds';
import { useHostSpeech } from '../components/game/host-speech';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { SoundToggle } from '../components/SoundToggle';
import { SpeechToggle } from '../components/SpeechToggle';
import { ThemePicker } from '../components/ThemePicker';
import { useWakeLock } from '../hooks/useDevice';
import { useOnConnect } from '../hooks/useOnConnect';
import { errorMessage } from '../lib/errors';
import { ensureHostRoom, kickPlayer, startGame } from '../lib/room-actions';
import { isLocalOnly, joinBase, joinUrlFor } from '../lib/join-url';
import { useRoom } from '../lib/room-store';
import { unlockAudio } from '../lib/sound';

/** The shared TV/laptop screen. */
export function HostPage() {
  const { room, ended } = useRoom();
  const [error, setError] = useState<string | null>(null);

  // On first load AND after every reconnect: resume our room or create a new one.
  const connect = useCallback(() => {
    void ensureHostRoom().then((res) => setError(res.ok ? null : errorMessage(res.error.code)));
  }, []);
  useOnConnect(connect);
  useHostSounds(room);
  useHostSpeech(room);
  useWakeLock(room !== null); // a laptop as the TV screen must not go to sleep mid-game
  // Browsers allow sound only after a click: any click on this screen unlocks it.
  useEffect(() => {
    window.addEventListener('pointerdown', unlockAudio);
    return () => window.removeEventListener('pointerdown', unlockAudio);
  }, []);

  if (ended === 'REPLACED') {
    return (
      <Centered>
        <p className="text-3xl">شاشة العرض انفتحت بمكان تاني 📺</p>
      </Centered>
    );
  }
  if (!room) {
    return (
      <Centered>
        <p className="text-3xl text-indigo-200">{error ?? 'عم نجهّز الغرفة…'}</p>
        <ConnectionBadge />
      </Centered>
    );
  }
  if (room.phase !== 'LOBBY') {
    return (
      <>
        {room.mafia ? <HostMafia room={room} /> : <HostGame room={room} />}
        <div className="fixed start-4 bottom-4 flex gap-2 opacity-60 hover:opacity-100">
          <SoundToggle />
          <SpeechToggle />
        </div>
      </>
    );
  }
  return <HostLobby room={room} />;
}

function HostLobby({ room }: { room: RoomView }) {
  const [error, setError] = useState<string | null>(null);
  const connectedCount = room.players.filter((p) => p.connected).length;
  const minPlayers = minPlayersFor(room.mode);
  const canStart = connectedCount >= minPlayers;

  const onStart = async () => {
    const res = await startGame();
    setError(res.ok ? null : errorMessage(res.error.code));
  };

  return (
    <main className="grid min-h-full grid-cols-1 gap-10 p-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <JoinPanel code={room.code} />

      <section className="flex flex-col gap-6">
        <header className="flex items-baseline justify-between">
          <h2 className="text-3xl font-bold">اللاعبين</h2>
          <span className="text-xl text-indigo-300 tabular-nums">
            {room.players.length}/{MAX_PLAYERS}
          </span>
        </header>

        <ul className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {Array.from({ length: MAX_PLAYERS }, (_, i) => {
            const player = room.players[i];
            return player ? (
              <PlayerSlot key={player.id} player={player} />
            ) : (
              <li
                key={`empty-${i}`}
                className="h-36 rounded-2xl border-2 border-dashed border-indigo-800"
              />
            );
          })}
        </ul>

        <footer className="mt-auto flex flex-col items-center gap-3">
          <ModePicker current={room.mode} />
          {room.mode === 'PARTY' && <ThemePicker current={room.theme} />}
          {room.mode === 'LIAR' && <LiarSourcePicker current={room.liarSource} />}
          <button
            type="button"
            disabled={!canStart}
            onClick={() => void onStart()}
            className="rounded-2xl bg-amber-400 px-12 py-4 text-3xl font-extrabold text-indigo-950 transition disabled:cursor-not-allowed disabled:opacity-40"
          >
            يلّا نبلّش!
          </button>
          <p className="text-indigo-300">
            {error ??
              (canStart
                ? 'أو خلّي صاحب التاج 👑 يبلّش من موبايله'
                : `ناطرين ${minPlayers - connectedCount} لاعبين كمان عالأقل…`)}
          </p>
          <div className="flex items-center gap-3">
            <SoundToggle />
            <SpeechToggle />
            <ConnectionBadge />
          </div>
        </footer>
      </section>

      <div className="lg:col-span-2">
        <HowToPlayCards mode={room.mode} liarSource={room.liarSource} />
      </div>
    </main>
  );
}

function PlayerSlot({ player }: { player: PlayerView }) {
  const onKick = () => {
    if (window.confirm(`أكيد بدك تطلّع «${player.nickname}» من الغرفة؟`)) void kickPlayer(player.id);
  };
  return (
    <li className="group reveal-in relative flex h-36 flex-col items-center justify-center gap-2 rounded-2xl bg-indigo-900/60 p-3">
      <PlayerAvatar player={player} />
      <span className="max-w-full truncate text-xl font-bold">{player.nickname}</span>
      {!player.connected && <span className="text-sm text-rose-300">مقطوع</span>}
      <button
        type="button"
        onClick={onKick}
        aria-label={`طرد ${player.nickname}`}
        className="absolute end-2 top-2 rounded-full px-2 text-indigo-300 opacity-0 transition group-hover:opacity-100 hover:text-rose-400 focus:opacity-100"
      >
        ✕
      </button>
    </li>
  );
}

function JoinPanel({ code }: { code: string }) {
  const base = joinBase();
  const joinUrl = joinUrlFor(code);

  return (
    <section className="flex flex-col items-center justify-center gap-6 rounded-3xl bg-indigo-900/40 p-8 text-center">
      <h1 className="text-5xl font-extrabold">سهرة</h1>
      <div>
        <p className="text-xl text-indigo-300">كود الغرفة</p>
        {/* Latin letters: keep LTR so the code reads B-C-D-F, not reversed. */}
        <p dir="ltr" className="font-mono text-8xl font-extrabold tracking-[0.2em] text-amber-400">
          {code}
        </p>
      </div>
      <div className="rounded-2xl bg-white p-4">
        <QRCodeSVG value={joinUrl} size={200} marginSize={0} title="امسح لتفوت عاللعبة" />
      </div>
      <p className="text-lg text-indigo-200">
        امسح الكود، أو فوت على{' '}
        <bdi dir="ltr" className="font-bold text-indigo-50">
          {new URL(base).host}/play
        </bdi>
      </p>
      {isLocalOnly() && (
        <p className="rounded-xl bg-amber-400/15 p-3 text-sm text-amber-200">
          ⚠️ فاتح الصفحة على localhost، فالموبايلات ما رح تقدر توصل. افتحها من عنوان الـ IP تبع
          جهازك عالشبكة (مثلاً 192.168.x.x:5173) أو حط VITE_PUBLIC_URL.
        </p>
      )}
    </section>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-6 p-10 text-center">
      {children}
    </main>
  );
}
