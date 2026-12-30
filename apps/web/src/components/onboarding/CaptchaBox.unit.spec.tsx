import { createRef } from 'react';
import { screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { englishTexts, renderInEnglish } from '@/lib/__tests__/english-texts';
import { CaptchaBox } from './CaptchaBox';

const texts = englishTexts('onboarding.setup.captcha');
const scrollIntoView = vi.fn();

afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

it('says nothing and takes no room while nothing is asked', () => {
    const hostRef = createRef<HTMLDivElement>();

    renderInEnglish(<CaptchaBox box={{ hostRef, asking: false }} className="mt-6" />);

    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.getByTestId('captcha-box')).not.toHaveClass('mt-6');
    expect(screen.getByTestId('captcha-box')).toContainElement(hostRef.current);
});

it('says what to do and comes into sight when Cloudflare asks', () => {
    Element.prototype.scrollIntoView = scrollIntoView;
    const hostRef = createRef<HTMLDivElement>();

    renderInEnglish(<CaptchaBox box={{ hostRef, asking: true }} className="mt-6" />);

    expect(screen.getByRole('status')).toHaveTextContent(texts('ask'));
    expect(screen.getByTestId('captcha-box')).toHaveClass('mt-6');
    expect(scrollIntoView).toHaveBeenCalled();
});
