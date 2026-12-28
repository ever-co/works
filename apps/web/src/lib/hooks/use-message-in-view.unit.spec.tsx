import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMessageInView } from './use-message-in-view';

const scrolled = vi.fn();
const original = Element.prototype.scrollIntoView;

function Form({ message }: { message: string | null }) {
    const boxRef = useMessageInView<HTMLDivElement>(message);
    return (
        <form>
            {message && <div ref={boxRef}>{message}</div>}
            <button type="submit">Send</button>
        </form>
    );
}

describe('useMessageInView', () => {
    beforeEach(() => {
        scrolled.mockClear();
        Element.prototype.scrollIntoView = function scrollIntoView(options) {
            scrolled(this.textContent, options);
        };
    });

    afterEach(() => {
        cleanup();
        Element.prototype.scrollIntoView = original;
    });

    it('brings a message into view when it appears', () => {
        const { rerender } = render(<Form message={null} />);
        expect(scrolled).not.toHaveBeenCalled();

        rerender(<Form message="The server did not answer." />);

        expect(screen.getByText('The server did not answer.')).toBeInTheDocument();
        expect(scrolled).toHaveBeenCalledExactlyOnceWith('The server did not answer.', {
            block: 'nearest',
        });
    });

    it('leaves the page where it is while the same message stays', () => {
        const { rerender } = render(<Form message="The server did not answer." />);
        rerender(<Form message="The server did not answer." />);

        expect(scrolled).toHaveBeenCalledTimes(1);
    });
});
