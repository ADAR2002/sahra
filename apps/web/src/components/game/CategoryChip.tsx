import { TRIVIA_CATEGORIES, type TriviaCategory } from '@sahra/shared';

export function categoryInfo(id: TriviaCategory) {
  return TRIVIA_CATEGORIES.find((c) => c.id === id)!;
}

export const categoryLabel = (id: TriviaCategory) => {
  const c = categoryInfo(id);
  return `${c.emoji} ${c.title}`;
};

/** A small tag saying what a question is about. */
export function CategoryChip({
  category,
  className = '',
}: {
  category: TriviaCategory | null;
  className?: string;
}) {
  if (!category) return null;
  return (
    <span
      className={`inline-block rounded-full bg-indigo-800 px-3 py-1 font-bold text-indigo-100 ${className}`}
    >
      {categoryLabel(category)}
    </span>
  );
}
