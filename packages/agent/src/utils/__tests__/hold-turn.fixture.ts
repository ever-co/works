import { inTurnOnSharedCheckout } from '../shared-checkout.utils';

type Checkout = Parameters<typeof inTurnOnSharedCheckout>[0];

/** Time enough for a reader that waits for nobody to pull. */
const NOT_WAITING_MS = 200;

/** Takes the turn on a shared copy, as a save does, and keeps it until `release` is called. */
export function holdTurn(checkout: Checkout) {
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
        letGo = resolve;
    });
    const turn = inTurnOnSharedCheckout(checkout, () => held);
    const release = async () => {
        letGo();
        await turn;
    };
    return { release };
}

/** Starts `read` while a save holds the copy, and expects its pull only after that save. */
export async function expectPullAfterTheSave(
    checkout: Checkout,
    pull: jest.Mock,
    read: () => Promise<unknown>,
): Promise<void> {
    const save = holdTurn(checkout);
    const reading = Promise.allSettled([read()]);
    await new Promise((resolve) => setTimeout(resolve, NOT_WAITING_MS));
    const pullsDuringTheSave = pull.mock.calls.length;
    await save.release();
    await reading;

    expect(pullsDuringTheSave).toBe(0);
    expect(pull).toHaveBeenCalled();
}
