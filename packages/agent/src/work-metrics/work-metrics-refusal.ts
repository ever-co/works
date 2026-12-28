import {
    BadRequestException,
    ConflictException,
    NotFoundException,
    type HttpException,
} from '@nestjs/common';
import {
    WORK_METRICS_SOURCE_METRIC_IDS,
    type WorkMetricsSourceProblem,
} from '@ever-works/contracts';
import type { MetricQuery } from '@ever-works/plugin';

/** The analytics plugin that counts a metric for a Work, and the windows it can count over. */
export interface WorkMetricAnalytics {
    readonly pluginId: string;
    readonly name: string;
    readonly supportedWindows: readonly string[];
}

/**
 * The refusal of a Goal whose Work number can't be read. No sample is written for it. `code` tells
 * a client which problem it is; the text says what to do.
 */
export function workMetricsRefusal(
    problem: WorkMetricsSourceProblem,
    query: Pick<MetricQuery, 'metricId' | 'window'>,
    analytics: WorkMetricAnalytics | null,
): HttpException {
    switch (problem) {
        case 'analyticsNotConnected':
            return new ConflictException({
                code: problem,
                message:
                    `Connect analytics to measure ${query.metricId}. Enable a metrics plugin that ` +
                    `counts ${query.metricId} on the Work and fill in its settings.`,
            });
        case 'windowNotSupported':
            return new BadRequestException({
                code: problem,
                message:
                    `${analytics?.name ?? 'The metrics plugin'} can't count ${query.metricId} for ` +
                    `the window '${query.window}'. Use one of: ` +
                    `${(analytics?.supportedWindows ?? []).join(', ')}.`,
            });
        case 'workMissing':
            return new BadRequestException({
                code: problem,
                message:
                    'This Goal does not say which Work it measures. Choose a Work on the Goal, or ' +
                    'set metricSource.params.workId.',
            });
        case 'workUnavailable':
            return new NotFoundException({
                code: problem,
                message: 'The Work this Goal measures was not found.',
            });
        case 'metricUnknown':
            return new BadRequestException({
                code: problem,
                message:
                    `A Work has no number '${query.metricId}'. Use one of: ` +
                    `${WORK_METRICS_SOURCE_METRIC_IDS.join(', ')}.`,
            });
    }
}
