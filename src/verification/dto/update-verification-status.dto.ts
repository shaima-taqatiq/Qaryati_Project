import { IsEnum } from 'class-validator';
import { DataStatus } from '../../common/verification/data-status.enum';

export class UpdateVerificationStatusDto {
  @IsEnum(DataStatus, {
    message:
      'Status must be PENDING, VERIFIED, DISPUTED, or REJECTED',
  })
  status: DataStatus;
}