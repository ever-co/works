import {
    BadRequestException,
    ConflictException,
    UnprocessableEntityException,
} from '@nestjs/common';

/** Says what is wrong with a refused Skill, so a page can explain it in the person's language. */
export type SkillRefusalCode =
    | 'skill_slug_taken'
    | 'skill_command_invalid'
    | 'skill_command_taken'
    | 'skill_changed_meanwhile'
    | 'skill_up_to_date'
    | 'skill_already_attached';

export function skillConflict(code: SkillRefusalCode, message: string): ConflictException {
    return new ConflictException({ statusCode: 409, error: 'Conflict', message, code });
}

export function skillBadRequest(code: SkillRefusalCode, message: string): BadRequestException {
    return new BadRequestException({ statusCode: 400, error: 'Bad Request', message, code });
}

/** Why a run cannot be saved as a Skill, or a draft cannot be accepted. */
export type SkillCaptureRefusalCode = 'runNotCompleted' | 'notProposed' | 'stillDrafting';

export function skillCaptureRefused(
    code: SkillCaptureRefusalCode,
    message: string,
    status?: string,
): UnprocessableEntityException {
    const body = { statusCode: 422, error: 'Unprocessable Entity', message, code };
    if (status === undefined) return new UnprocessableEntityException(body);
    return new UnprocessableEntityException({ ...body, status });
}

/** Why a Skill was not repaired the way it was asked for. */
export type SkillRepairRefusalCode = 'bindingExists' | 'repairInProgress' | 'nothingToRepair';

/** `details` names what is in the way, so a page can link to it. */
export function skillRepairConflict(
    code: Exclude<SkillRepairRefusalCode, 'nothingToRepair'>,
    message: string,
    details: Record<string, unknown>,
): ConflictException {
    return new ConflictException({
        ...details,
        statusCode: 409,
        error: 'Conflict',
        message,
        code,
    });
}

export function nothingToRepair(cardState: string): UnprocessableEntityException {
    const code: SkillRepairRefusalCode = 'nothingToRepair';
    return new UnprocessableEntityException({
        statusCode: 422,
        error: 'Unprocessable Entity',
        message: 'There is nothing about this Skill an Agent could fix right now.',
        code,
        cardState,
    });
}
