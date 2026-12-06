import { type ConnectionStatus, useServerConnection } from '../hooks/useServerConnection';

const LABELS: Record<ConnectionStatus, string> = {
  connected: 'متصل بالسيرفر',
  connecting: 'عم نتصل…',
  disconnected: 'الاتصال مقطوع',
};

const DOT_COLORS: Record<ConnectionStatus, string> = {
  connected: 'bg-emerald-400',
  connecting: 'bg-amber-400 animate-pulse',
  disconnected: 'bg-rose-500',
};

export function ConnectionBadge() {
  const { status, latencyMs } = useServerConnection();

  return (
    <div
      role="status"
      className="inline-flex items-center gap-2 rounded-full bg-indigo-900/70 px-4 py-1.5 text-sm"
    >
      <span className={`size-2.5 rounded-full ${DOT_COLORS[status]}`} aria-hidden />
      <span>{LABELS[status]}</span>
      {latencyMs !== null && (
        // Numbers are LTR even inside RTL text; <bdi> keeps "12 ms" from flipping.
        <bdi className="text-indigo-300 tabular-nums" dir="ltr">
          {latencyMs} ms
        </bdi>
      )}
    </div>
  );
}
