import type { KbUploadExtractionStatus } from './kb-document-class.js';

/**
 * Why a recording did not become text. Kept on the upload row as
 * `metadata.recordingProblem`, next to the English sentence in `extractionError`.
 */
export type KbRecordingProblem =
	/** No AI provider that turns speech into text is set up. */
	| 'no-provider'
	/** More bytes than one transcription takes, also after a conversion. */
	| 'too-large'
	/** The file type needs a conversion and the job worker has no ffmpeg. */
	| 'no-converter'
	/** The file holds no sound, or ffmpeg cannot read it. */
	| 'no-sound'
	/** The provider heard no speech. */
	| 'no-speech'
	/** Every try failed. */
	| 'failed';

export interface KbUploadDto {
	id: string;
	workId: string;
	storageProvider: string;
	storagePath: string;
	originalFilename: string;
	mimeType: string;
	fileSize: number;
	sha256: string;
	normalizedFormat: string | null;
	extractionStatus: KbUploadExtractionStatus;
	extractionPluginId: string | null;
	extractionError: string | null;
	extractedDocumentId: string | null;
	uploadedById: string | null;
	tags: string[];
	categories: string[];
	metadata?: (Record<string, unknown> & { recordingProblem?: KbRecordingProblem }) | null;
	/**
	 * A retry can make a document out of the file: there is a reader for its
	 * type here. Missing in the answer of an older API.
	 */
	canBeRead?: boolean;
	createdAt: string;
	updatedAt: string;
}
