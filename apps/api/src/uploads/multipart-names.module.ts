import { Global, Module } from '@nestjs/common';
import { MulterModule, type MulterModuleOptions } from '@nestjs/platform-express';
import { readUploadedFileName } from '../common/uploaded-file-name';

const MULTIPART_DEFAULTS: MulterModuleOptions = {
    fileFilter(_request, file, accept) {
        file.originalname = readUploadedFileName(file.originalname);
        accept(null, true);
    },
};

/**
 * One reading of uploaded file names for every multipart route of the API.
 *
 * `FileInterceptor` takes its defaults from the options of `MulterModule`, and the options at the
 * route win over them, key by key. `@Global()` hands the defaults to every feature module, so a
 * new upload route is covered without asking for it. A route with a `fileFilter` of its own would
 * lose the reading: `multipart-names.http.spec.ts` fails when one appears.
 *
 * The library's own `defParamCharset: 'utf8'` is no replacement: it reads the names of clients
 * that write Latin-1, which are right today, with a replacement character for every accent.
 */
@Global()
@Module({
    imports: [MulterModule.register(MULTIPART_DEFAULTS)],
    exports: [MulterModule],
})
export class MultipartNamesModule {}
