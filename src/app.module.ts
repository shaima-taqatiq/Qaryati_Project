
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CulturalElementModule } from './cultural-element/cultural-element.module';
import { VillageModule } from './village/village.module';
import { SourceModule } from './source/source.module';
import { AuthModule } from './auth/auth.module';
import { VerificationModule } from './verification/verification.module';

import { AppController } from './app.controller';
import { AppService } from './app.service';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';

import './common/config/postgres-types';

import { CreateTables1700000000000 } from './database/migrations/1700000000000-CreateTables';
import { SeedGovernorates1700000000001 } from './database/migrations/1700000000001-SeedGovernorates';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),

    TypeOrmModule.forRoot({
      migrationsRun: true,
      type: 'postgres',
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      username: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_DATABASE,
      autoLoadEntities: true,
      synchronize: false,
      migrations: [
        CreateTables1700000000000,
        SeedGovernorates1700000000001,
      ],
    }),

    CulturalElementModule,
    VillageModule,
    SourceModule,
    AuthModule,
    VerificationModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
