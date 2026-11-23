import { Module } from '@nestjs/common';
import { AccessSessionService } from './access-session.service';
@Module({ providers: [AccessSessionService], exports: [AccessSessionService] })
export class AccessSessionModule {}
