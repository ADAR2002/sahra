import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';

// Component tests shouldn't open real sockets: replace the hook with a fixed value.
vi.mock('./hooks/useServerConnection', () => ({
  useServerConnection: () => ({ status: 'connected', latencyMs: 12 }),
}));

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('App routes', () => {
  it('shows the controller page on /play with connection status', () => {
    renderAt('/play');
    expect(screen.getByRole('heading', { name: 'انضم للّعبة' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('متصل بالسيرفر');
    expect(screen.getByRole('status')).toHaveTextContent('12 ms');
  });

  it('shows the host screen on /host', () => {
    renderAt('/host');
    expect(screen.getByText(/شاشة العرض/)).toBeInTheDocument();
  });

  it('redirects unknown paths home', () => {
    renderAt('/nope');
    expect(screen.getByRole('link', { name: 'العب من الموبايل' })).toHaveAttribute('href', '/play');
  });
});
