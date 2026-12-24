import { expect, it, vi } from 'vitest';

const serverMutation = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
    headers: async () => new Headers({ 'x-forwarded-for': '198.51.100.7' }),
}));
vi.mock('./server-api', () => ({ serverMutation }));

import { worksAPI } from './works';

it("creates a Work under the visitor's address, not the web server's", async () => {
    await worksAPI.quickCreate({
        slug: 'bakery',
        name: 'Bakery',
        description: 'A bakery',
        prompt: 'a bakery',
    });

    expect(serverMutation).toHaveBeenCalledWith(
        expect.objectContaining({
            endpoint: '/works/quick-create',
            headers: { 'X-Forwarded-For': '198.51.100.7' },
        }),
    );
});
