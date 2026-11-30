import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { CreateGovernorateDto } from '../dto/create-governorate.dto';
import { UpdateGovernorateDto } from '../dto/update-governorate.dto';
import { Governorate } from '../entities/governorate.entity';
import { GovernorateMapper } from '../mappers/governorate.mapper';
import { uniqueViolation } from '../../common/errors/db-errors';

@Injectable()
export class GovernorateService {
  constructor(
    @InjectRepository(Governorate)
    private readonly governorateRepository: Repository<Governorate>,
  ) {}

  async findAll() {
    const governorates =
      await this.governorateRepository.find({
        order: { nameEn: 'ASC' },
      });

    return GovernorateMapper.toResponseList(governorates);
  }

  async findOne(id: number) {
    const governorate =
      await this.governorateRepository.findOne({
        where: { id },
      });

    if (!governorate) {
      throw new NotFoundException('Governorate not found');
    }

    return GovernorateMapper.toResponse(governorate);
  }

  async create(dto: CreateGovernorateDto) {
    const existing =
      await this.governorateRepository.findOne({
        where: [
          { nameAr: dto.nameAr },
          { nameEn: dto.nameEn },
        ],
      });

    if (existing) {
      throw this.duplicateName(
        existing.nameAr === dto.nameAr ? dto.nameAr : dto.nameEn,
      );
    }

    const governorate =
      this.governorateRepository.create(dto);

    const saved = await this.save(governorate);

    return GovernorateMapper.toResponse(saved);
  }

  async update(
    id: number,
    dto: UpdateGovernorateDto,
  ) {
    const governorate =
      await this.governorateRepository.findOne({
        where: { id },
      });

    if (!governorate) {
      throw new NotFoundException('Governorate not found');
    }

    Object.assign(governorate, dto);

    await this.save(governorate);

    return GovernorateMapper.toResponse(governorate);
  }

  private duplicateName(name: string): ConflictException {
    return new ConflictException(
      `Governorate name ${JSON.stringify(name)} already exists`,
    );
  }

  private async save(governorate: Governorate): Promise<Governorate> {
    try {
      return await this.governorateRepository.save(governorate);
    } catch (error) {
      const constraint = uniqueViolation(error)?.constraint;
      if (constraint === 'governorate_name_ar_key') {
        throw this.duplicateName(governorate.nameAr);
      }
      if (constraint === 'governorate_name_en_key') {
        throw this.duplicateName(governorate.nameEn);
      }
      throw error;
    }
  }
}
