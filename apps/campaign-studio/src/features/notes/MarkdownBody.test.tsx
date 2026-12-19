import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MarkdownBody } from './MarkdownBody';

describe('MarkdownBody', () => {
  it('renders paragraphs with bold, italic, and code formatting', () => {
    const markdown = 'Here is **bold text** and *italic text* and `inline code`.';
    render(<MarkdownBody source={markdown} />);

    expect(screen.getByText('bold text')).toBeInTheDocument();
    expect(screen.getByText('bold text').tagName).toBe('STRONG');

    expect(screen.getByText('italic text')).toBeInTheDocument();
    expect(screen.getByText('italic text').tagName).toBe('EM');

    expect(screen.getByText('inline code')).toBeInTheDocument();
    expect(screen.getByText('inline code').tagName).toBe('CODE');
  });

  it('renders bullet lists and numbered lists', () => {
    const markdown = `- Item 1\n- Item 2\n\n1. First\n2. Second`;
    render(<MarkdownBody source={markdown} />);

    expect(screen.getByText('Item 1')).toBeInTheDocument();
    expect(screen.getByText('Item 2')).toBeInTheDocument();
    expect(screen.getByText('First')).toBeInTheDocument();
    expect(screen.getByText('Second')).toBeInTheDocument();
  });

  it('renders headings and mentions through renderMention', () => {
    const markdown = `## Secret Chambers\nMet @[Gundren](ref:npc-1) in the tavern.`;
    render(
      <MarkdownBody
        source={markdown}
        renderMention={(id, label) => <a href={`/entities/${id}`}>{label}</a>}
      />,
    );

    expect(screen.getByText('Secret Chambers')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Gundren' });
    expect(link).toHaveAttribute('href', '/entities/npc-1');
  });

  it('renders safe inline images and leaves unsafe schemes as literal text', () => {
    const markdown =
      '![Harbor](/users/u1/harbor.png)\n\n![Bad](javascript:alert(1))';
    render(<MarkdownBody source={markdown} />);

    const img = screen.getByRole('img', { name: 'Harbor' });
    expect(img).toHaveAttribute('src', '/users/u1/harbor.png');
    expect(screen.queryByRole('img', { name: 'Bad' })).toBeNull();
    expect(screen.getByText('![Bad](javascript:alert(1))')).toBeInTheDocument();
  });
});
