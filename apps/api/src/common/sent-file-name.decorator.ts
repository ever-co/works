import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { replaceNameDisguisingCharacters } from './uploaded-file-name';

/** As long as the name of an upload can be. */
const SENT_FILE_NAME_MAX = 512;

/** The same clean-up the name of an upload gets. Anything but a string is left to the validator. */
function withoutDisguise(name: unknown): unknown {
    if (typeof name !== 'string') return name;
    return replaceNameDisguisingCharacters(name);
}

/**
 * The optional name of a file on the sender's device, next to the id of its upload. The upload
 * keeps the name its content first came with, so the two can differ.
 */
export function SentFileName(): PropertyDecorator {
    return applyDecorators(
        ApiProperty({
            type: String,
            required: false,
            nullable: true,
            maxLength: SENT_FILE_NAME_MAX,
            description: "The name of the file on the sender's device.",
        }),
        IsOptional(),
        Transform(({ value }) => withoutDisguise(value)),
        IsString(),
        MaxLength(SENT_FILE_NAME_MAX),
    );
}
