import { PartialType } from '@nestjs/mapped-types';

import { CreateLocalAuthorityDto } from './create-local-authority.dto';

export class UpdateLocalAuthorityDto extends PartialType(
  CreateLocalAuthorityDto,
  { skipNullProperties: false },
) {}
