import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { EditedAcceptanceCheck } from '@/lib/tasks/acceptance-checks-for-save.shared';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';

vi.mock('next-intl', () => ({
    useLocale: () => 'de',
    useTranslations: () => (key: string) => key,
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { ChecksEditor } from './ChecksEditor';

const CHECK: EditedAcceptanceCheck = {
    id: 'unit-tests',
    name: 'Unit tests',
    kind: 'test',
    command: 'pnpm test',
    required: true,
};

const onChange = vi.fn();

function Editor({ checks }: { checks: EditedAcceptanceCheck[] }) {
    const [value, setValue] = useState(checks);
    const change = (next: EditedAcceptanceCheck[]) => {
        onChange(next);
        setValue(next);
    };
    return <ChecksEditor value={value} onChange={change} />;
}

const timeouts = () => screen.getAllByTestId('checks-editor-timeout');

function typeTimeout(text: string) {
    const [field] = timeouts();
    fireEvent.change(field!, { target: { value: text } });
    fireEvent.blur(field!);
    return field;
}

describe('ChecksEditor, the timeout of a check on a German page', () => {
    it.each([
        ['1.200', 1200, '1200'],
        ['90', 90, '90'],
        ['', undefined, ''],
        ['1,5', new UnreadableNumber('1,5'), '1,5'],
    ])('hands over "%s"', (typed, timeoutSec, shown) => {
        render(<Editor checks={[{ ...CHECK, timeoutSec: 600 }]} />);
        expect(typeTimeout(typed)).toHaveDisplayValue(shown);
        expect(onChange).toHaveBeenLastCalledWith([{ ...CHECK, timeoutSec }]);
    });

    it('moves up with its check when the one above is removed', () => {
        render(
            <Editor
                checks={[
                    { ...CHECK, timeoutSec: 600 },
                    { ...CHECK, id: 'lint', timeoutSec: 30 },
                ]}
            />,
        );
        typeTimeout('1,5');
        fireEvent.click(screen.getAllByTestId('checks-editor-remove')[0]!);
        expect(timeouts()).toHaveLength(1);
        expect(timeouts()[0]).toHaveDisplayValue('30');
    });
});
