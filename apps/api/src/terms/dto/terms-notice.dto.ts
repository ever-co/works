import { ApiProperty, PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, ValidateNested } from 'class-validator';
import { TermsAcceptanceClaimDto } from '../../auth/dto/auth.dto';

/** Far above the handful of documents one product publishes. */
const MAX_DOCUMENTS = 20;

/** `POST /api/terms/seen` body. The person and the moment are the server's to know. */
export class TermsNoticeSeenDto extends PickType(TermsAcceptanceClaimDto, [
    'documentId',
    'version',
] as const) {}

/** `POST /api/terms/accept` body: the documents as they were shown. The person comes from the session. */
export class AcceptTermsDto {
    @ApiProperty({ type: () => [TermsAcceptanceClaimDto] })
    @IsArray()
    @ArrayNotEmpty({ message: 'Terms acceptance must list at least one document' })
    @ArrayMaxSize(MAX_DOCUMENTS)
    @ValidateNested({ each: true })
    @Type(() => TermsAcceptanceClaimDto)
    terms: TermsAcceptanceClaimDto[];
}
