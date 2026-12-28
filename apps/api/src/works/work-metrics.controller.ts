import {
    Controller,
    ForbiddenException,
    Get,
    HttpCode,
    HttpStatus,
    NotFoundException,
    Param,
    ParseUUIDPipe,
    UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { WorkMetricsResponse } from '@ever-works/contracts';
import { WorkMetricsService } from '@ever-works/agent/work-metrics';
import { AuthSessionGuard, CurrentUser } from '../auth';
import type { AuthenticatedUser } from '../auth/types/auth.types';

/**
 * `GET /api/works/:id/metrics`: the numbers on the tiles of a Work's Overview that the platform
 * counts from its own tables.
 *
 * Access: view, like reading the Work. A missing Work and somebody else's Work are one 404, so the
 * answer never tells that a Work exists.
 */
@ApiTags('Works')
@ApiBearerAuth('JWT-auth')
@Controller('api/works')
@UseGuards(AuthSessionGuard)
export class WorkMetricsController {
    constructor(private readonly metrics: WorkMetricsService) {}

    @Get(':id/metrics')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'The numbers of a Work the platform counts itself',
        description:
            "Team members, Agents, open Tasks, the Works of a company's Organization: the ones this kind of Work shows. A number that could not be read has the state `error`, never the value 0.",
    })
    @ApiParam({ name: 'id', description: 'Work ID' })
    @ApiResponse({
        status: 200,
        description: 'One entry for each number, in the order of the tiles',
    })
    @ApiResponse({ status: 404, description: 'Work not found' })
    async getMetrics(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
    ): Promise<WorkMetricsResponse> {
        try {
            return await this.metrics.readForWork(id, auth.userId);
        } catch (error) {
            const isRefusal =
                error instanceof NotFoundException || error instanceof ForbiddenException;
            if (!isRefusal) throw error;
            throw new NotFoundException({
                status: 'error',
                code: 'not_found',
                message: `Work ${id} not found.`,
            });
        }
    }
}
