import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { selectMode } from '../lib/room-actions';
import { ModePicker } from './ModePicker';

vi.mock('../lib/room-actions', () => ({
  selectMode: vi.fn(() => Promise.resolve({ ok: true, data: null })),
}));

describe('ModePicker', () => {
  it('offers the three games and asks the server to switch', async () => {
    render(<ModePicker current="PARTY" />);
    const options = screen.getAllByRole('radio');
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining('سهرة الضحك'),
      expect.stringContaining('مين الكذّاب؟'),
      expect.stringContaining('مافيا الحارة'),
    ]);
    expect(options[0]).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(options[1]!);
    await waitFor(() => expect(selectMode).toHaveBeenCalledWith('LIAR'));
  });
});
