import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictPt } from '@web/i18n/dict-pt';
import { ContentSection } from '../ContentSection';

const copy = dictPt.catalog.topicPage;

// jsdom lays nothing out: every `scrollHeight` is 0. The component clamps to
// six lines of 24 px (144 px), so the full height of the text is mocked.
const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');

function mockScrollHeight(px: number) {
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => px });
}

function renderSection(content: string | null) {
  return render(
    <DictProvider value={dictPt}>
      <ContentSection content={content} />
    </DictProvider>,
  );
}

describe('ContentSection text clamp', () => {
  afterEach(() => {
    if (original) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', original);
    else delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
  });

  it('clamps a long text behind a button that exposes and toggles its state', () => {
    mockScrollHeight(600);
    renderSection('A long topic text.');

    const more = screen.getByRole('button', { name: copy.readMore });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    const body = document.getElementById(more.getAttribute('aria-controls') ?? '');
    expect(body).not.toBeNull();
    expect(body).toHaveTextContent('A long topic text.');
    expect(body?.style.maxHeight).toBe('144px');

    fireEvent.click(more);
    const less = screen.getByRole('button', { name: copy.readLess });
    expect(less).toHaveAttribute('aria-expanded', 'true');
    expect(body?.style.maxHeight).toBe('');

    fireEvent.click(less);
    expect(screen.getByRole('button', { name: copy.readMore })).toHaveAttribute('aria-expanded', 'false');
    expect(body?.style.maxHeight).toBe('144px');
  });

  it('renders a short text in full, with no control', () => {
    mockScrollHeight(72);
    renderSection('A short topic text.');

    expect(screen.getByText('A short topic text.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('re-measures on resize: the control appears once the text wraps past the clamp', () => {
    mockScrollHeight(100);
    renderSection('A topic text.');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();

    mockScrollHeight(400);
    fireEvent(window, new Event('resize'));
    expect(screen.getByRole('button', { name: copy.readMore })).toBeInTheDocument();
  });

  it('renders nothing without text', () => {
    const { container } = renderSection('   ');
    expect(container).toBeEmptyDOMElement();
  });
});
