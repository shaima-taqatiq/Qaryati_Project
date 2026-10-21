
import {
  Body,
  Controller,
  Param,
  Patch,
  Req,
} from '@nestjs/common';

import { Roles } from '../common/auth/roles.decorator';
import { Role } from '../common/auth/role.enum';
import { UpdateVerificationStatusDto } from './dto/update-verification-status.dto';
import { VerificationService } from './verification.service';

@Controller('api/v1/verification')
@Roles(Role.ADMIN, Role.VERIFIER)
export class VerificationController {
  constructor(
    private readonly verificationService: VerificationService,
  ) {}

  @Patch('village-names/:id/status')
  async updateVillageNameStatus(
    @Param('id') id: string,
    @Body() dto: UpdateVerificationStatusDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.verificationService.verifyVillageName(
      id,
      dto.status,
      request.user.id,
    );
  }

  @Patch('name-origins/:id/status')
  async updateNameOriginStatus(
    @Param('id') id: string,
    @Body() dto: UpdateVerificationStatusDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.verificationService.verifyNameOrigin(
      id,
      dto.status,
      request.user.id,
    );
  }
}
