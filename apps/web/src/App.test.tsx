import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

// Component tests shouldn't open real sockets. A disconnected fake is enough to
// render every page; the real socket flows are covered by the server's integration tests.
vi.mock('./lib/socket', () => {
  const noop = () => undefined;
  const fakeSocket = {
    connected: false,
    active: true,
    on: noop,
    off: noop,
    io: { on: noop, off: noop },
  };
  return {
    getSocket: () => fakeSocket,
    request: vi.fn(() =>
      Promise.resolve({ ok: false, error: { code: 'INTERNAL_ERROR', message: '' } }),
    ),
  };
});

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
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('shows the join form on /play with the code from the QR link', () => {
    renderAt('/play?code=bcdf');
    expect(screen.getByRole('heading', { name: 'انضم للّعبة' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('ABCD')).toHaveValue('BCDF');
    expect(screen.getByRole('status')).toHaveTextContent('متصل بالسيرفر');
  });

  it('«سهرة بلا تلفزيون»: the home page opens a room from the phone', () => {
    renderAt('/');
    expect(screen.getByRole('link', { name: /سهرة بلا تلفزيون/ })).toHaveAttribute(
      'href',
      '/play?new=1',
    );
    renderAt('/play?new=1');
    expect(screen.getByRole('heading', { name: /سهرة بلا تلفزيون/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'افتح الغرفة!' }));
    expect(screen.getByRole('alert')).toHaveTextContent('اكتب اسمك');
  });

  it('validates the form with the shared zod schema before sending anything', () => {
    renderAt('/play?code=bcdf');
    fireEvent.click(screen.getByRole('button', { name: 'فوت!' }));
    expect(screen.getByRole('alert')).toHaveTextContent('اكتب اسمك');
  });

  it('offers a one-tap rejoin when this browser remembers a seat', () => {
    localStorage.setItem(
      'sahra:player',
      JSON.stringify({ roomCode: 'BCDF', playerId: 'p', playerToken: 't', nickname: 'لينا' }),
    );
    renderAt('/play');
    expect(screen.getByRole('button', { name: /ارجع للغرفة.*لينا/ })).toBeInTheDocument();
  });

  it('shows the host screen preparing a room', () => {
    renderAt('/host');
    expect(screen.getByText('عم نجهّز الغرفة…')).toBeInTheDocument();
  });

  it('redirects unknown paths home', () => {
    renderAt('/nope');
    expect(screen.getByRole('link', { name: 'العب من الموبايل' })).toHaveAttribute('href', '/play');
  });
});
