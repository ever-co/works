import { fireEvent, screen } from '@testing-library/react';
import messages from '../../../messages/en.json';

/** What a person reads when no answer of a server action arrived. */
export const { noAnswer, noAnswerToChange } = messages.api.errors;

/** What the promise of a server action ends with when the connection dropped. */
export const lostConnection = () => new TypeError('Failed to fetch');

export function press(name: string | RegExp) {
    fireEvent.click(screen.getByRole('button', { name }));
}

export function type(field: HTMLElement, value: string) {
    fireEvent.change(field, { target: { value } });
}
