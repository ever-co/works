import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/user.decorator';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { CreateFilesNoteDto } from './dto/create-files-note.dto';
import { FilesNoteService, type NotedFile } from './files-note.service';
import { typeOfUpload } from './type-of-upload';
import { UploadsService } from './uploads.service';

const MAX_NAME_LENGTH = 120;

@ApiTags('Uploads')
@ApiBearerAuth('JWT-auth')
@Controller('api/uploads')
export class FilesNoteController {
    constructor(
        private readonly uploads: UploadsService,
        private readonly notes: FilesNoteService,
    ) {}

    @Post('files-note')
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 20, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Let a start take over files you uploaded',
        description:
            'Returns a signed note, valid for one hour, that `POST /api/works/quick-create` accepts as `filesNote`: the files are then added to the Knowledge Base of the new Work, whoever owns it. `left` names the files the note does not hold: not an upload of the caller, or of a type that is not accepted.',
    })
    @ApiResponse({ status: 200, description: 'Returns { filesNote, expiresAt, left }' })
    async create(
        @CurrentUser() auth: AuthenticatedUser,
        @Body() body: CreateFilesNoteDto,
    ): Promise<{ filesNote: string | null; expiresAt: string | null; left: string[] }> {
        const files: NotedFile[] = [];
        const left: string[] = [];
        for (const file of body.files) {
            const stored = await this.uploads.ownUploadFilename(auth.userId, file.uploadId);
            const type = typeOfUpload(file.name, file.mimeType);
            const isAccepted = this.uploads.acceptsSaveFileMime(type);
            if (stored && isAccepted) {
                files.push({ stored, name: file.name.slice(-MAX_NAME_LENGTH), type });
            } else {
                left.push(file.name);
            }
        }
        if (files.length === 0) {
            return { filesNote: null, expiresAt: null, left };
        }
        return { ...this.notes.mint(auth.userId, files), left };
    }
}
