import { BadRequestException } from '@nestjs/common';

/** New approvals use whole Unix seconds with a four-digit UTC year.
 * Keep historical signed grants on their original reader and digest. */
const firstExpandedYear = Date.UTC(10000, 0, 1) / 1000;

export function publicationSecond(value: number) {
    return Number.isSafeInteger(value) && value > 0 && value < firstExpandedYear;
}

export const wrongDateUnit = () =>
    new BadRequestException(
        'Work SI dates must be Unix seconds up to the year 9999. Correct the binding, then review it again.',
    );
