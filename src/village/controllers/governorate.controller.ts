import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ParseSafeIdPipe } from '../../common/utils/safe-integer';
import { GovernorateService } from '../services/governorate.service';
import { CreateGovernorateDto } from '../dto/create-governorate.dto';
import { UpdateGovernorateDto } from '../dto/update-governorate.dto';
import { GovernorateResponseDto } from '../dto/governorate-response.dto';
import { Roles } from '../../common/auth/roles.decorator';
import { Role } from '../../common/auth/role.enum';

@Controller('governorates')
export class GovernorateController {
  constructor(private readonly governorateService: GovernorateService) {}

  @Get()
  async findAll(): Promise<GovernorateResponseDto[]> {
    return this.governorateService.findAll();
  }

  @Get(':id')
  async findOne(
    @Param('id', ParseSafeIdPipe) id: string | number,
  ): Promise<GovernorateResponseDto> {
    return this.governorateService.findOne(Number(id));
  }

  @Post()
  @Roles(Role.ADMIN)
  async create(
    @Body() dto: CreateGovernorateDto,
  ): Promise<GovernorateResponseDto> {
    return this.governorateService.create(dto);
  }

  @Put(':id')
  @Roles(Role.ADMIN)
  async update(
    @Param('id', ParseSafeIdPipe) id: string | number,
    @Body() dto: UpdateGovernorateDto,
  ): Promise<GovernorateResponseDto> {
    return this.governorateService.update(Number(id), dto);
  }
}
