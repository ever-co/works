import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
    ArrayMaxSize,
    ArrayMinSize,
    IsArray,
    IsNotEmpty,
    IsOptional,
    IsString,
    MaxLength,
    ValidateNested,
} from 'class-validator';
import { FILES_NOTE_MAX_FILES } from '../files-note.service';

export class UploadedFileDto {
    @ApiProperty({ description: '`uploadId` of the multipart answer, or `key` of the presign one' })
    @IsString()
    @IsNotEmpty()
    @MaxLength(512)
    uploadId!: string;

    @ApiProperty({ description: 'Original filename' })
    @IsString()
    @IsNotEmpty()
    @MaxLength(256)
    name!: string;

    @ApiPropertyOptional({ description: 'Content-Type the browser gave the file' })
    @IsOptional()
    @IsString()
    @MaxLength(128)
    mimeType?: string;
}

/** Body of `POST /api/uploads/files-note`. */
export class CreateFilesNoteDto {
    @ApiProperty({ type: [UploadedFileDto], maxItems: FILES_NOTE_MAX_FILES })
    @IsArray()
    @ArrayMinSize(1)
    @ArrayMaxSize(FILES_NOTE_MAX_FILES)
    @ValidateNested({ each: true })
    @Type(() => UploadedFileDto)
    files!: UploadedFileDto[];
}
