import type { WorkKnowledgeUpload } from '../entities/work-knowledge-upload.entity';
import {
    RECORDING_MAX_BYTES,
    convertedFilename,
    needsConversion,
    recordingFilename,
    recordingKindOf,
    recordingSourceOf,
} from './kb-recording';

const SMALL = 1024;

describe('kb-recording', () => {
    const saved = process.env.KB_MEDIA_NORMALIZE;

    afterEach(() => {
        if (saved === undefined) delete process.env.KB_MEDIA_NORMALIZE;
        else process.env.KB_MEDIA_NORMALIZE = saved;
    });

    it.each([
        ['call.mp3', 'audio/mpeg'],
        ['call.m4a', 'audio/x-m4a'],
        ['call.mp4', 'video/mp4'],
        ['call.wav', 'audio/wav'],
        ['call.webm', 'video/webm'],
        ['call.ogg', 'audio/ogg'],
        ['call.flac', 'audio/flac'],
        ['call', 'audio/mpeg; codecs=mp3'],
    ])('sends %s (%s) to the provider as it is', (filename, mimeType) => {
        expect(needsConversion({ filename, mimeType, bytes: SMALL })).toBe(false);
    });

    it.each([
        ['a type no provider reads', 'call.mov', 'video/quicktime', SMALL],
        ['a file above the limit', 'call.mp4', 'video/mp4', RECORDING_MAX_BYTES + 1],
    ])('converts %s', (_case, filename, mimeType, bytes) => {
        expect(needsConversion({ filename, mimeType, bytes })).toBe(true);
    });

    it('never converts when the operator switched it off', () => {
        process.env.KB_MEDIA_NORMALIZE = 'false';

        const file = { filename: 'call.mov', mimeType: 'video/quicktime', bytes: SMALL };
        expect(needsConversion(file)).toBe(false);
    });

    it('names the bytes by what they are', () => {
        expect(recordingFilename('call.mp3', 'audio/mpeg')).toBe('call.mp3');
        expect(recordingFilename('Call of 3.12', 'audio/mpeg')).toBe('Call of 3.mp3');
        expect(convertedFilename('call.mov', 'audio/mpeg')).toBe('call.mp3');
    });

    it('takes the converted sound once there is one', () => {
        const upload = {
            storagePath: 'kb-originals/freeform/a.mov',
            mimeType: 'video/quicktime',
            fileSize: '90000000' as unknown as number,
            metadata: null,
        } as WorkKnowledgeUpload;

        expect(recordingSourceOf(upload)).toEqual({
            storagePath: 'kb-originals/freeform/a.mov',
            mimeType: 'video/quicktime',
            bytes: 90_000_000,
        });

        upload.metadata = {
            normalizedStoragePath: 'kb-originals/normalized/b.mp3',
            normalizedMimeType: 'audio/mpeg',
            normalizedBytes: 4_000,
        };
        expect(recordingSourceOf(upload)).toEqual({
            storagePath: 'kb-originals/normalized/b.mp3',
            mimeType: 'audio/mpeg',
            bytes: 4_000,
        });
    });

    it('tells recordings from other files', () => {
        expect(recordingKindOf('Video/MP4')).toBe('video');
        expect(recordingKindOf('audio/mpeg; rate=8000')).toBe('audio');
        expect(recordingKindOf('image/png')).toBeNull();
    });
});
