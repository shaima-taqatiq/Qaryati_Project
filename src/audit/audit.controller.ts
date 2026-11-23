import { Controller, Get, Query } from '@nestjs/common';
import { Roles } from '../common/auth/roles.decorator';
import { Role } from '../common/auth/role.enum';
import { AuditReaderService } from './audit-reader.service';
import { AuditQueryDto } from './dto/audit-query.dto';

@Controller('api/v1/audit-logs')
@Roles(Role.ADMIN)
export class AuditController {
  constructor(private readonly reader: AuditReaderService) {}
  @Get()
  findAll(@Query() query: AuditQueryDto) {
    return this.reader.findAll(query);
  }
}
