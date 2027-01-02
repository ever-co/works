import { BadRequestException } from '@nestjs/common';
import { assertNoSecrets } from '../utils/secret-scan';

const MAX_CHAT_BYTES = 16 * 1024;

/**
 * Refuses a Task comment that is empty, longer than the cap or carries a secret. A comment with
 * files may come without a text (`hasFiles`).
 */
export function assertTaskChatBody(body: string, hasFiles = false): void {
    const isEmpty = !body || body.trim().length === 0;
    if (isEmpty && !hasFiles) {
        throw new BadRequestException('Chat body is required.');
    }
    // Review 2026-10-17 F40: counted in characters (code points), as the integration
    // DTO (`@Length`) and the contract (`maxLength`) count them: an emoji is one, not
    // two UTF-16 units. A body within the cap in UTF-16 units is within it in
    // characters too, so only a longer one is counted.
    const length = body.length <= MAX_CHAT_BYTES ? body.length : [...body].length;
    if (length > MAX_CHAT_BYTES) {
        throw new BadRequestException(`Chat body exceeds max ${MAX_CHAT_BYTES} characters.`);
    }
    assertNoSecrets(body, 'task.chat.body');
}
