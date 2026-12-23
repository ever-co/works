import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthLayout } from './AuthLayout';

vi.mock('next-intl', () => ({
    useTranslations: (namespace: string) => (key: string) => `${namespace}.${key}`,
}));
vi.mock('next/image', () => ({ default: () => null }));
vi.mock('../ui/DotLottiePlayer', () => ({ default: () => null }));

const PHYSICAL_SIDE = /(?:^|:)-?(?:left|right|ml|mr)-/;

function classesUpTo(element: HTMLElement, root: HTMLElement): string[] {
    const classes: string[] = [];
    for (let node = element; node !== root && node.parentElement; node = node.parentElement) {
        classes.push(...node.classList);
    }
    return classes;
}

describe('AuthLayout', () => {
    it('puts the picture panel opposite the form in both reading directions', () => {
        const { container } = render(
            <AuthLayout title="Sign in" subtitle="">
                <form aria-label="sign-in" />
            </AuthLayout>,
        );
        const panel = classesUpTo(screen.getByText('layout.auth.feature.title'), container);
        const form = classesUpTo(screen.getByRole('form'), container);

        expect(panel).toContain('lg:end-0');
        expect(panel.filter((name) => PHYSICAL_SIDE.test(name))).toEqual([]);
        expect(form.filter((name) => PHYSICAL_SIDE.test(name))).toEqual([]);
    });
});
