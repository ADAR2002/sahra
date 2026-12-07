/** Placeholder for ROUND_INTRO until Phase 2 brings the real rounds. */
export function GameStarted({ big = false }: { big?: boolean }) {
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-4 p-6 text-center">
      <div className={big ? 'text-9xl' : 'text-7xl'}>🎉</div>
      <h1 className={`font-extrabold ${big ? 'text-7xl' : 'text-4xl'}`}>يلّا، بلّشت اللعبة!</h1>
      <p className="text-indigo-300">(الجولات جاية بالمرحلة الجاية)</p>
    </main>
  );
}
