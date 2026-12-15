import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from '../database/entities';

@Injectable()
export class AuditService {
  constructor(@InjectRepository(AuditLog) private readonly repo: Repository<AuditLog>) {}

  record(userId: string | null, action: string, entity: string, entityId: string | null, details?: Record<string, unknown>) {
    return this.repo.insert({ userId, action, entity, entityId, details: (details ?? null) as any });
  }
}
