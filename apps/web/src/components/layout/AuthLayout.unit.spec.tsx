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

    it('gives the form the width of a phone and keeps the wide margins for larger screens', () => {
        const { container } = render(
            <AuthLayout title="Sign in" subtitle="">
                <form aria-label="sign-in" />
            </AuthLayout>,
        );
        const form = classesUpTo(screen.getByRole('form'), container);

        expect(form.filter((name) => name.startsWith('px-'))).toEqual(['px-6']);
        expect(form).toEqual(expect.arrayContaining(['sm:px-8', 'sm:px-12']));
    });

    it('places the four steps around the picture by the reading direction', () => {
        render(
            <AuthLayout title="Sign in" subtitle="">
                <form />
            </AuthLayout>,
        );
        const places = ['step1', 'step2', 'step3', 'step4'].map((step) => {
            const label = screen.getByText(`layout.auth.feature.howItWorks.${step}`);
            return label.closest<HTMLElement>('.absolute')?.getAttribute('style');
        });

        expect(places[0]).toContain('inset-inline-end: calc(80%)');
        expect(places[1]).toContain('inset-inline-start: calc(80%)');
        expect(places[2]).toContain('inset-inline-end: calc(80%)');
        expect(places[3]).toContain('inset-inline-start: calc(80%)');
    });
});
