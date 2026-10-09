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

    if (!governorate) {
      throw new NotFoundException(
        'Governorate not found',
      );
    }

    const existing =
      await this.localAuthorityRepository.findOne({
        where: {
          nameAr: dto.nameAr,
          governorateId: dto.governorateId,
        },
      });

    if (existing) {
      throw new ConflictException(
        'Local authority with the same name already exists in this governorate',
      );
    }

    const localAuthority =
      this.localAuthorityRepository.create(dto);

    const saved =
      await this.localAuthorityRepository.save(
        localAuthority,
      );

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

      if (!governorate) {
        throw new NotFoundException(
          'Governorate not found',
        );
      }
    }

    Object.assign(localAuthority, dto);

    await this.localAuthorityRepository.save(
      localAuthority,
    );

    return LocalAuthorityMapper.toResponse(
      localAuthority,
    );
  }
}