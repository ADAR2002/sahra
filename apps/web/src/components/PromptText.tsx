const BLANK = '___';

/** Renders a prompt with its "___" drawn as a proper blank to fill in. */
export function PromptText({ text, className = '' }: { text: string; className?: string }) {
  const parts = text.split(BLANK);
  return (
    <p className={`leading-relaxed font-bold ${className}`}>
      {parts.map((part, i) => (
        <span key={i}>
          {part}
          {i < parts.length - 1 && (
            <span
              aria-label="فراغ"
              className="mx-1 inline-block w-24 translate-y-1 border-b-4 border-amber-400"
            />
          )}
        </span>
      ))}
    </p>
  );
}
