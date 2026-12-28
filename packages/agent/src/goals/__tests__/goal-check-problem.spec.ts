import { ConflictException, NotFoundException } from '@nestjs/common';
import { BudgetExceededException } from '../../budgets/budget-exceeded.exception';
import { ProviderNotFoundError } from '../../facades/base.facade';
import { MetricsFacadeError } from '../../facades/metrics.facade';
import { goalCheckProblemOf } from '../goal-check-problem';

/** As the facade hands a plugin's error on. */
function fromPlugin(details: Record<string, unknown>): Error {
    const cause = Object.assign(new Error('raw text of the source'), details);
    return new MetricsFacadeError('metrics read failed', 'getMetricValue', 'shop', cause);
}

function unreachable(): Error {
    const socket = Object.assign(new Error('connect'), { code: 'ECONNREFUSED' });
    return fromPlugin({ cause: socket });
}

function overTheLimit(): Error {
    return Object.create(BudgetExceededException.prototype) as BudgetExceededException;
}

it.each<[string, unknown, string]>([
    ['a refused key', fromPlugin({ code: 'http_error', status: 401 }), 'keyRefused'],
    ['a refused key with another status name', fromPlugin({ statusCode: 403 }), 'keyRefused'],
    ['a refused service account', fromPlugin({ code: 'auth_error' }), 'keyRefused'],
    ['a source that is down', fromPlugin({ code: 'http_error', status: 503 }), 'notReachable'],
    ['a source without an answer', fromPlugin({ code: 'http_error' }), 'notReachable'],
    ['a refused connection two causes deep', unreachable(), 'notReachable'],
    ['an answer without the number', fromPlugin({ code: 'value_not_found' }), 'numberMissing'],
    ['a used up spending limit', overTheLimit(), 'capReached'],
    ['a plugin that is gone', new ProviderNotFoundError('shop', 'metrics'), 'notConnected'],
    ['an empty setting', fromPlugin({ code: 'invalid_settings' }), 'settingsMissing'],
    [
        'a Work without analytics',
        new ConflictException({ code: 'analyticsNotConnected', message: 'Connect analytics.' }),
        'notConnected',
    ],
    ['a refusal of our own without a code', new NotFoundException('gone'), 'noAnswer'],
    ['anything else', new Error('Unexpected token <'), 'noAnswer'],
    ['something that is no error', 'broken', 'noAnswer'],
])('names %s', (_name, error, problem) => {
    expect(goalCheckProblemOf(error)).toBe(problem);
});
