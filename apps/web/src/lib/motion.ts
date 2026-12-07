import { type RefObject, useLayoutEffect, useRef } from 'react';

/** The player asked their OS for less motion: show end states, skip animations. */
export function prefersReducedMotion(): boolean {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * FLIP ("First, Last, Invert, Play"): when the children of `container` change
 * order, each one slides from where it was to where it is now, instead of
 * jumping. Children need a `data-flip-id`. `orderKey` changes when the order does.
 */
export function useFlip(container: RefObject<HTMLElement | null>, orderKey: string): void {
  const tops = useRef(new Map<string, number>());

  // Layout effect: runs after React moved the DOM nodes but before the browser
  // paints, so we can measure the new spots and start from the old ones.
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    for (const child of Array.from(el.children) as HTMLElement[]) {
      const id = child.dataset.flipId;
      if (!id) continue;
      const top = child.getBoundingClientRect().top;
      const before = tops.current.get(id);
      if (
        before !== undefined &&
        before !== top &&
        typeof child.animate === 'function' &&
        !prefersReducedMotion()
      ) {
        child.animate([{ transform: `translateY(${before - top}px)` }, { transform: 'none' }], {
          duration: 700,
          easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        });
      }
      tops.current.set(id, top);
    }
  }, [container, orderKey]);
}
