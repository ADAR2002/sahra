/** Where phones go to join a room: the public URL if set, else this page's origin. */
export function joinBase(): string {
  return import.meta.env.VITE_PUBLIC_URL || window.location.origin;
}

export function joinUrlFor(code: string): string {
  return `${joinBase()}/play?code=${code}`;
}

/** On localhost, other phones can't reach this address: worth a warning. */
export function isLocalOnly(): boolean {
  return (
    !import.meta.env.VITE_PUBLIC_URL &&
    ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
  );
}
