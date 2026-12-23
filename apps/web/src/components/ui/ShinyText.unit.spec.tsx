import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ShinyText } from './ShinyText';

afterEach(cleanup);

function shiningBoxes(text: string): string[] {
    const { container } = render(<ShinyText text={text} />);
    return [...container.querySelectorAll('.shiny-letter')].map((box) => box.textContent);
}

describe('ShinyText', () => {
    it('keeps Arabic in one piece so letters join and numbers keep their order', () => {
        expect(shiningBoxes('تم إنشاء 27 عنصرًا')).toEqual(['تم إنشاء 27 عنصرًا']);
    });

    it('keeps Hindi and Thai in one piece so their marks stay on their letters', () => {
        expect(shiningBoxes('जनरेट हो रहा है')).toEqual(['जनरेट हो रहा है']);
        expect(shiningBoxes('กำลังสร้าง')).toEqual(['กำลังสร้าง']);
    });

    it('still shines letter by letter in English', () => {
        expect(shiningBoxes('Generating')).toEqual([
            'G',
            'e',
            'n',
            'e',
            'r',
            'a',
            't',
            'i',
            'n',
            'g',
        ]);
    });

    it('keeps the order of the letters on a right-to-left page', () => {
        render(<ShinyText text="collect" />);

        expect(screen.getByLabelText('collect')).toHaveAttribute('dir', 'ltr');
    });

    it('still shines letter by letter in Cyrillic and Greek', () => {
        expect(shiningBoxes('Готово')).toEqual(['Г', 'о', 'т', 'о', 'в', 'о']);
        expect(shiningBoxes('Έτοιμο')).toEqual(['Έ', 'τ', 'ο', 'ι', 'μ', 'ο']);
    });

    it('keeps an emoji whole instead of splitting it into two broken halves', () => {
        expect(shiningBoxes('Ready 🚀')).toEqual(['Ready 🚀']);
    });
});
