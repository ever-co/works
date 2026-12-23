import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    type HttpException,
} from '@nestjs/common';
import { taskRefusal } from '../task-refusal';

const MESSAGE = 'Cannot transition Task from backlog to done.';

describe('taskRefusal', () => {
    it.each([
        ['BadRequestException', BadRequestException, 400, 'Bad Request'],
        ['ConflictException', ConflictException, 409, 'Conflict'],
        ['ForbiddenException', ForbiddenException, 403, 'Forbidden'],
    ] as const)(
        'answers the body a %s answered before, with the code added',
        (
            _name,
            Exception: new (response: string | Record<string, unknown>) => HttpException,
            statusCode,
            error,
        ) => {
            const before = new Exception(MESSAGE);

            const refusal = taskRefusal(Exception, 'TASK_MOVE_NOT_ALLOWED', MESSAGE);

            expect(refusal).toBeInstanceOf(Exception);
            expect(refusal.getStatus()).toBe(before.getStatus());
            expect(refusal.message).toBe(before.message);
            expect(refusal.getResponse()).toEqual({
                ...(before.getResponse() as Record<string, unknown>),
                code: 'TASK_MOVE_NOT_ALLOWED',
            });
            expect(refusal.getResponse()).toEqual({
                statusCode,
                error,
                message: MESSAGE,
                code: 'TASK_MOVE_NOT_ALLOWED',
            });
        },
    );
});
