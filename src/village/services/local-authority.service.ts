import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { LocalAuthority } from '../entities/local-authority.entity';
import { Governorate } from '../entities/governorate.entity';
import { CreateLocalAuthorityDto } from '../dto/create-local-authority.dto';
import { UpdateLocalAuthorityDto } from '../dto/update-local-authority.dto';
import { LocalAuthorityMapper } from '../mappers/local-authority.mapper';
import { uniqueViolation } from '../../common/errors/db-errors';
import { VillagePolicy } from '../policies/village.policy';

@Injectable()
export class LocalAuthorityService {
  constructor(
    @InjectRepository(LocalAuthority)
    private readonly localAuthorityRepository: Repository<LocalAuthority>,

    @InjectRepository(Governorate)
    private readonly governorateRepository: Repository<Governorate>,
  ) {}

  async findAll(governorateId?: number) {
    const localAuthorities =
      await this.localAuthorityRepository.find({
        where: governorateId ? { governorateId } : {},
        order: { nameEn: 'ASC' },
      });

    return LocalAuthorityMapper.toResponseList(
      localAuthorities,
    );
  }

  async findOne(id: number) {
    const localAuthority =
      await this.localAuthorityRepository.findOne({
        where: { id },
      });

    if (!localAuthority) {
      throw new NotFoundException(
        'Local authority not found',
      );
    }

    return LocalAuthorityMapper.toResponse(
      localAuthority,
    );
  }

  async create(dto: CreateLocalAuthorityDto) {
    const governorate =
      await this.governorateRepository.findOne({
        where: { id: dto.governorateId },
      });

    VillagePolicy.assertGovernorateExists(governorate);

    const existing =
      await this.localAuthorityRepository.findOne({
        where: {
          nameAr: dto.nameAr,
          governorateId: dto.governorateId,
        },
      });

    if (existing) {
      throw this.duplicateName(dto.nameAr, dto.governorateId);
    }

    const localAuthority =
      this.localAuthorityRepository.create(dto);

    const saved = await this.save(localAuthority);

    return LocalAuthorityMapper.toResponse(saved);
  }

  async update(
    id: number,
    dto: UpdateLocalAuthorityDto,
  ) {
    const localAuthority =
      await this.localAuthorityRepository.findOne({
        where: { id },
      });

    if (!localAuthority) {
      throw new NotFoundException(
        'Local authority not found',
      );
    }

    if (dto.governorateId !== undefined) {
      const governorate =
        await this.governorateRepository.findOne({
          where: { id: dto.governorateId },
        });

      VillagePolicy.assertGovernorateExists(governorate);
    }

    Object.assign(localAuthority, dto);

    await this.save(localAuthority);

    return LocalAuthorityMapper.toResponse(
      localAuthority,
    );
  }

  private duplicateName(name: string, governorateId: number): ConflictException {
    return new ConflictException(
      `Local authority name ${JSON.stringify(name)} already exists in governorate ${governorateId}`,
    );
  }

  private async save(authority: LocalAuthority): Promise<LocalAuthority> {
    try {
      return await this.localAuthorityRepository.save(authority);
    } catch (error) {
      if (
        uniqueViolation(error)?.constraint === 'local_authority_governorate_id_name_ar_key'
      ) {
        throw this.duplicateName(authority.nameAr, authority.governorateId);
      }
      throw error;
    }
  }
}
