import { SourceResponseDto } from '../dto/source-response.dto';
import { Source } from '../entities/source.entity';

export class SourceMapper {
  static toResponse(source: Source): SourceResponseDto {
    return {
      id: source.id,
      title: source.title,
      sourceType: source.sourceType,
      author: source.author,
      publisher: source.publisher,
      publicationYear: source.publicationYear,
      url: source.url,
      createdAt: source.createdAt,
      updatedAt: source.updatedAt,
      version: source.version,
    };
  }
}
