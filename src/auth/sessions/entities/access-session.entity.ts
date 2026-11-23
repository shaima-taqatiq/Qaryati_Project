import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
export type SessionTransport = 'bearer' | 'browser';
@Entity('auth_session')
@Index('idx_auth_session_user', ['userId'])
@Index('idx_auth_session_expiry', ['expiresAt'])
export class AccessSession {
  @PrimaryColumn({ type: 'uuid' }) id: string;
  @Column({ name: 'user_id', type: 'bigint' }) userId: string;
  @Column({ type: 'varchar', length: 7 }) transport: SessionTransport;
  @Column({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @Column({ name: 'expires_at', type: 'timestamptz' }) expiresAt: Date;
  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt: Date | null;
}
