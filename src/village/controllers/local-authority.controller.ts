import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ParseSafeIdPipe } from '../../common/utils/safe-integer';
import { LocalAuthorityService } from '../services/local-authority.service';
import { CreateLocalAuthorityDto } from '../dto/create-local-authority.dto';
import { UpdateLocalAuthorityDto } from '../dto/update-local-authority.dto';
import { LocalAuthorityResponseDto } from '../dto/local-authority-response.dto';
import { Roles } from '../../common/auth/roles.decorator';
import { Role } from '../../common/auth/role.enum';

@Controller('local-authorities')
export class LocalAuthorityController {
  constructor(private readonly localAuthorityService: LocalAuthorityService) {}

  @Get()
  async findAll(
    @Query('governorateId') governorateId?: string,
  ): Promise<LocalAuthorityResponseDto[]> {
    const parsedGovernorateId =
      governorateId === undefined
        ? undefined
        : new ParseSafeIdPipe().transform(governorateId);

    return this.localAuthorityService.findAll(parsedGovernorateId);
  }

  @Get(':id')
  async findOne(
    @Param('id', ParseSafeIdPipe) id: string | number,
  ): Promise<LocalAuthorityResponseDto> {
    return this.localAuthorityService.findOne(Number(id));
  }

  @Post()
  @Roles(Role.ADMIN)
  async create(
    @Body() dto: CreateLocalAuthorityDto,
  ): Promise<LocalAuthorityResponseDto> {
    return this.localAuthorityService.create(dto);
  }

  @Put(':id')
  @Roles(Role.ADMIN)
  async update(
    @Param('id', ParseSafeIdPipe) id: string | number,
    @Body() dto: UpdateLocalAuthorityDto,
  ): Promise<LocalAuthorityResponseDto> {
    return this.localAuthorityService.update(Number(id), dto);
  }
}
