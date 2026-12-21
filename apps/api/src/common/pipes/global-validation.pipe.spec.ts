import { readFileSync } from 'fs';
import { join } from 'path';
import { ArgumentMetadata, BadRequestException } from '@nestjs/common';
import { IsString } from 'class-validator';
import { AcceptsUnknownFields, GlobalValidationPipe } from './global-validation.pipe';

class StrictBodyDto {
    @IsString()
    name: string;
}

@AcceptsUnknownFields()
class LenientBodyDto {
    @IsString()
    name: string;
}

function bodyOf(metatype: ArgumentMetadata['metatype']): ArgumentMetadata {
    return { type: 'body', metatype, data: '' };
}

const pipe = new GlobalValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
});

describe('GlobalValidationPipe', () => {
    it('refuses a field an ordinary request class does not declare', async () => {
        const body = { name: 'Site', extra: true };

        await expect(pipe.transform(body, bodyOf(StrictBodyDto))).rejects.toBeInstanceOf(
            BadRequestException,
        );
    });

    it('strips the undeclared fields of a class marked @AcceptsUnknownFields()', async () => {
        const body = { name: 'Site', extra: true };

        const result = (await pipe.transform(body, bodyOf(LenientBodyDto))) as LenientBodyDto &
            Record<string, unknown>;

        expect(result).toBeInstanceOf(LenientBodyDto);
        expect(result.name).toBe('Site');
        expect(result.extra).toBeUndefined();
    });

    it('still validates the declared fields of a marked class', async () => {
        const body = { name: 42, extra: true };

        await expect(pipe.transform(body, bodyOf(LenientBodyDto))).rejects.toBeInstanceOf(
            BadRequestException,
        );
    });
});

describe('main.ts wiring', () => {
    const source = readFileSync(join(__dirname, '..', '..', 'main.ts'), 'utf8');

    it('installs GlobalValidationPipe as the global pipe', () => {
        expect(source).toContain('new GlobalValidationPipe({');
        expect(source).not.toContain('new ValidationPipe(');
    });
});
