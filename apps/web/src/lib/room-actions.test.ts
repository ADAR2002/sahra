import { beforeEach, describe, expect, it, vi } from 'vitest';
import { joinRoom } from './room-actions';
import { request } from './socket';

vi.mock('./socket', () => ({
  TIMED_OUT: 'Request timed out',
  request: vi.fn(),
}));

const timedOut = { ok: false, error: { code: 'INTERNAL_ERROR', message: 'Request timed out' } };
const seat = {
  ok: true,
  data: { playerId: 'p', playerToken: 't'.repeat(20), room: { code: 'BCDF', players: [] } },
};

describe('taking a seat', () => {
  beforeEach(() => {
    vi.mocked(request).mockReset();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('asks once more when the reply was lost, and gets the seat', async () => {
    vi.mocked(request)
      .mockResolvedValueOnce(timedOut as never)
      .mockResolvedValueOnce(seat as never);
    expect(await joinRoom('BCDF', 'سامي')).toEqual({ ok: true, data: null });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('doesn’t retry a real refusal', async () => {
    const full = { ok: false, error: { code: 'ROOM_FULL', message: '' } };
    vi.mocked(request).mockResolvedValue(full as never);
    expect(await joinRoom('BCDF', 'سامي')).toEqual(full);
    expect(request).toHaveBeenCalledTimes(1);
  });
});
