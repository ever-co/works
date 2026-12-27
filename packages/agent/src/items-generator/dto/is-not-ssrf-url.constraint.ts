import { ValidatorConstraint, type ValidatorConstraintInterface } from 'class-validator';
import { isSafeWebhookUrl } from '../../utils/ssrf-guard';

// Security (SSRF): `@IsUrl` only enforces http(s) + a TLD, so it still accepts
// URLs whose host is a literal private/loopback/link-local IP (e.g.
// http://169.254.169.254/... AWS/GCP/Azure IMDS) or a cloud-metadata hostname
// (metadata.google.internal). `source_url`, `brand_logo_url`, and `images` are
// persisted to the work's YAML and later fetched server-side (content-extractor
// / screenshot / image-capture facades), so reject those hosts at the DTO
// boundary too — a lexical mirror of the guard `WorkGenerationService` already
// applies before fetching. Public URLs are unaffected; full DNS-rebinding
// defense still lives in the fetching plugins. Mirrors `ExtractItemDetailsDto`.
@ValidatorConstraint({ name: 'isNotSsrfUrl', async: false })
export class IsNotSsrfUrlConstraint implements ValidatorConstraintInterface {
    validate(value: unknown): boolean {
        return typeof value === 'string' && isSafeWebhookUrl(value);
    }

    defaultMessage(): string {
        return 'URL is not allowed';
    }
}
