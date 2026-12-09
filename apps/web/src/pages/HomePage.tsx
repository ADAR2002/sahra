import { Link } from 'react-router';

export function HomePage() {
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-10 p-6 text-center">
      <div>
        <h1 className="text-7xl font-extrabold">سهرة</h1>
        <p className="mt-3 text-lg text-indigo-200">لعبة السهرات… كل واحد بيلعب من موبايله</p>
      </div>
      <nav className="flex w-full max-w-sm flex-col gap-4">
        <Link
          to="/host"
          className="rounded-2xl bg-amber-400 px-6 py-4 text-xl font-bold text-indigo-950"
        >
          افتح شاشة العرض
        </Link>
        <Link
          to="/play"
          className="rounded-2xl border-2 border-amber-400 px-6 py-4 text-xl font-bold"
        >
          العب من الموبايل
        </Link>
        <Link to="/play?new=1" className="rounded-2xl bg-indigo-800 px-6 py-4 text-xl font-bold">
          📱 سهرة بلا تلفزيون
          <span className="block text-sm font-normal text-indigo-300">
            افتح غرفة من موبايلك، وكل شي بيبيّن عالموبايلات
          </span>
        </Link>
      </nav>
    </main>
  );
}
