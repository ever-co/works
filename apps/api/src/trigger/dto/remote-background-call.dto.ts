import { IsUUID } from 'class-validator';
import { RemoteCallDto } from './remote-call.dto';

export class RemoteBackgroundCallDto extends RemoteCallDto {
    /** One call of one job. Asked with again, it says how the same work stands. */
    @IsUUID()
    callId: string;
}
