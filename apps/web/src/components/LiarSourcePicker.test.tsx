import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { selectLiarSource } from '../lib/room-actions';
import { LiarSourcePicker, liarSourceLabel } from './LiarSourcePicker';

vi.mock('../lib/room-actions', () => ({
  selectLiarSource: vi.fn(() => Promise.resolve({ ok: true, data: null })),
}));

describe('LiarSourcePicker', () => {
  it('offers built-in questions or the group’s own, and asks the server to switch', async () => {
    render(<LiarSourcePicker current="BUILTIN" />);
    const options = screen.getAllByRole('radio');
    expect(options.map((o) => o.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(options[1]).toHaveTextContent('عن الشلّة');
    fireEvent.click(options[1]!);
    await waitFor(() => expect(selectLiarSource).toHaveBeenCalledWith('GROUP'));
    expect(liarSourceLabel('GROUP')).toBe('👥 عن الشلّة');
  });
});
