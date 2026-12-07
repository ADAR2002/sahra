import type { CommentaryLine } from '@sahra/shared';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { setSnapshot } from '../../lib/room-store';
import { HostCommentary } from './HostCommentary';

const line = (patch: Partial<CommentaryLine>): CommentaryLine => ({
  id: 'l1',
  moment: 'ROUND_END',
  round: 1,
  text: '',
  done: false,
  source: 'ai',
  ...patch,
});

describe('HostCommentary («الحكواتي»)', () => {
  beforeEach(() => act(() => setSnapshot({ line: null })));

  it('shows "thinking" dots, then the line as it grows, then the finished line', () => {
    act(() => setSnapshot({ line: line({}) }));
    render(<HostCommentary moment="ROUND_END" round={1} />);
    expect(screen.getByLabelText('الحكواتي عم يفكّر')).toBeInTheDocument();

    act(() => setSnapshot({ line: line({ text: 'يا سلام!' }) }));
    expect(screen.getByText('يا سلام!')).toBeInTheDocument();
    expect(document.querySelector('.typing-caret')).not.toBeNull();

    act(() => setSnapshot({ line: line({ text: 'يا سلام! سامي بالصدارة 🚀', done: true }) }));
    expect(screen.getByText('يا سلام! سامي بالصدارة 🚀')).toBeInTheDocument();
    expect(document.querySelector('.typing-caret')).toBeNull();
  });

  it("never shows another round's or moment's line", () => {
    act(() => setSnapshot({ line: line({ round: 1, text: 'جولة وحدة', done: true }) }));
    const { container, rerender } = render(<HostCommentary moment="ROUND_END" round={2} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<HostCommentary moment="GAME_OVER" round={1} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing before any line arrives', () => {
    const { container } = render(<HostCommentary moment="GAME_OVER" round={3} />);
    expect(container).toBeEmptyDOMElement();
  });
});
