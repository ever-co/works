import { describe, it, expect, vi } from 'vitest';
import {
    THIS_BOUND_LOGGER_LEVELS,
    UNBOUND_LOGGER_CALL_MESSAGE,
    createThisBoundLogger,
} from './helpers/this-bound-logger';

/**
 * The logger double the task specs use in place of the Trigger.dev SDK logger.
 * It exists to fail a spec whose task calls a logger method without the logger,
 * so its own behaviour is pinned: a double that stopped throwing would let that
 * bug through again, quietly.
 */
describe('createThisBoundLogger', () => {
    it.each(THIS_BOUND_LOGGER_LEVELS)(
        'forwards %s to its sink when called on the logger',
        (level) => {
            const sink = vi.fn(() => 'sunk');
            const logger = createThisBoundLogger({ [level]: sink });

            expect(logger[level]('message', { a: 1 })).toBe('sunk');
            expect(sink).toHaveBeenCalledWith('message', { a: 1 });
        },
    );

    it.each(THIS_BOUND_LOGGER_LEVELS)(
        'throws the SDK’s own error when %s is taken off the logger and called bare',
        (level) => {
            const sink = vi.fn();
            const logger = createThisBoundLogger({ [level]: sink });
            const bare = logger[level];

            expect(() => bare('message')).toThrow(UNBOUND_LOGGER_CALL_MESSAGE);
            expect(sink).not.toHaveBeenCalled();
        },
    );

    it('throws when a method is called on another object', () => {
        const logger = createThisBoundLogger();
        const other = { info: logger.info };

        expect(() => other.info('message')).toThrow(TypeError);
    });

    it('accepts a level with no sink', () => {
        const logger = createThisBoundLogger();

        expect(logger.debug('message')).toBeUndefined();
    });
});
