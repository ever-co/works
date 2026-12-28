import { BadRequestException, ConflictException } from '@nestjs/common';

/** Says what is wrong with a refused workflow template, so a page can explain it in the person's language. */
export type TaskTemplateRefusalCode =
    | 'task_template_slug_taken'
    | 'task_template_step_agent'
    | 'task_template_step_work'
    | 'task_template_step_repository';

export type TaskTemplateStepRefusalCode = Exclude<
    TaskTemplateRefusalCode,
    'task_template_slug_taken'
>;

export function taskTemplateSlugTaken(slug: string): ConflictException {
    return new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: `A task template with slug '${slug}' already exists.`,
        code: 'task_template_slug_taken' satisfies TaskTemplateRefusalCode,
    });
}

/** `step` is the 0-based position of the step that has to change. */
export function taskTemplateStepRefused(
    code: TaskTemplateStepRefusalCode,
    step: number,
    message: string,
): BadRequestException {
    return new BadRequestException({ statusCode: 400, error: 'Bad Request', message, code, step });
}
