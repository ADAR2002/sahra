import { ConnectionBadge } from '../components/ConnectionBadge';

/** The shared TV/laptop screen. Phase 1: room code + QR + live lobby. */
export function HostPage() {
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-8 p-10 text-center">
      <h1 className="text-8xl font-extrabold">سهرة</h1>
      <p className="text-2xl text-indigo-200">شاشة العرض — قريباً رح يطلع هون كود الغرفة والـ QR</p>
      <ConnectionBadge />
    </main>
  );
}
