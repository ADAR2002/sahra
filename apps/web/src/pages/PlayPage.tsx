import { ConnectionBadge } from '../components/ConnectionBadge';

/** The phone controller. Phase 1: enter room code + nickname. */
export function PlayPage() {
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="text-4xl font-extrabold">انضم للّعبة</h1>
      <p className="text-indigo-200">قريباً رح تكتب هون كود الغرفة واسمك</p>
      <ConnectionBadge />
    </main>
  );
}
