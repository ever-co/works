import { HttpException } from '@nestjs/common';

/** The HTTP exception a call is refused with; the test fails when the call goes through. */
export async function httpRefusalOf(call: Promise<unknown>): Promise<HttpException> {
    try {
        await call;
    } catch (error) {
        if (error instanceof HttpException) {
            return error;
        }
        throw error;
    }
    throw new Error('Expected the call to be refused.');
}
