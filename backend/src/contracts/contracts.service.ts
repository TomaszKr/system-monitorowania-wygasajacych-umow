import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { AuditService } from '../common/audit.service';
import { addDays, contractStatus, daysBetween, isIsoDate, todayIso } from '../common/dates';
import { AuthUser } from '../common/decorators';
import { Contract } from '../database/entities';
import { CreateContractDto, ListContractsQuery, UpdateContractDto } from './contracts.dto';

export type ContractView = Contract & { daysLeft: number; status: ReturnType<typeof contractStatus> };

@Injectable()
export class ContractsService {
  private readonly tz: string;

  constructor(
    @InjectRepository(Contract) private readonly repo: Repository<Contract>,
    private readonly audit: AuditService,
    config: ConfigService,
  ) {
    this.tz = config.get<string>('TZ') ?? 'UTC';
  }

  today() {
    return todayIso(this.tz);
  }

  private view(c: Contract): ContractView {
    const daysLeft = daysBetween(this.today(), c.endDate);
    return Object.assign(c, { daysLeft, status: contractStatus(daysLeft) });
  }

  private scoped(user: AuthUser): SelectQueryBuilder<Contract> {
    const qb = this.repo.createQueryBuilder('c');
    return user.role === 'admin' ? qb.where('1=1') : qb.where('c.ownerId = :uid', { uid: user.id });
  }

  private validateDates(startDate: string | null | undefined, endDate: string | undefined, mustBeFuture: boolean) {
    for (const d of [startDate, endDate]) {
      if (d && !isIsoDate(d)) throw new BadRequestException('Nieprawidłowa data kalendarzowa');
    }
    if (mustBeFuture && endDate && daysBetween(this.today(), endDate) <= 0) {
      throw new BadRequestException('Data wygaśnięcia musi być w przyszłości');
    }
    if (startDate && endDate && startDate > endDate) {
      throw new BadRequestException('Data rozpoczęcia nie może być późniejsza niż data wygaśnięcia');
    }
  }

  async create(dto: CreateContractDto, user: AuthUser): Promise<ContractView> {
    this.validateDates(dto.startDate, dto.endDate, true);
    const saved = await this.repo.save(
      this.repo.create({
        title: dto.title,
        counterparty: dto.counterparty,
        description: dto.description ?? null,
        startDate: dto.startDate ?? null,
        endDate: dto.endDate,
        responsiblePerson: dto.responsiblePerson,
        responsibleEmail: dto.responsibleEmail ?? null,
        ownerId: user.id,
      }),
    );
    await this.audit.record(user.id, 'create', 'contract', saved.id);
    return this.view(saved);
  }

  async list(query: ListContractsQuery, user: AuthUser): Promise<ContractView[]> {
    const qb = this.scoped(user);
    const today = this.today();
    const cond = (sql: string, params: Record<string, unknown> = {}) => qb.andWhere(sql, params);
    if (query.q) cond('(c.title ILIKE :q OR c.counterparty ILIKE :q OR c.responsiblePerson ILIKE :q)', { q: `%${query.q.replace(/[%_\\]/g, '\\$&')}%` });
    if (query.expiringInDays !== undefined) cond('c.endDate >= :today AND c.endDate <= :until', { today, until: addDays(today, query.expiringInDays) });
    switch (query.status) {
      case 'expired': cond('c.endDate < :today', { today }); break;
      case 'critical': cond('c.endDate >= :today AND c.endDate <= :d7', { today, d7: addDays(today, 7) }); break;
      case 'warning': cond('c.endDate > :d7 AND c.endDate <= :d30', { d7: addDays(today, 7), d30: addDays(today, 30) }); break;
      case 'active': cond('c.endDate > :d30', { d30: addDays(today, 30) }); break;
    }
    const rows = await qb.orderBy('c.endDate', 'ASC').addOrderBy('c.title', 'ASC').getMany();
    return rows.map((r) => this.view(r));
  }

  async get(id: string, user: AuthUser): Promise<ContractView> {
    return this.view(await this.find(id, user));
  }

  private async find(id: string, user: AuthUser): Promise<Contract> {
    const c = await this.repo.findOne({ where: { id } });
    if (!c || (user.role !== 'admin' && c.ownerId !== user.id)) throw new NotFoundException('Nie znaleziono umowy');
    return c;
  }

  async update(id: string, dto: UpdateContractDto, user: AuthUser): Promise<ContractView> {
    const c = await this.find(id, user);
    const endChanged = dto.endDate !== undefined && dto.endDate !== c.endDate;
    const nextStart = dto.startDate === undefined ? c.startDate : dto.startDate;
    this.validateDates(nextStart, dto.endDate ?? c.endDate, endChanged);
    Object.assign(c, Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)));
    const saved = await this.repo.save(c);
    await this.audit.record(user.id, 'update', 'contract', id, { fields: Object.keys(dto) });
    return this.view(saved);
  }

  async remove(id: string, user: AuthUser): Promise<void> {
    const c = await this.find(id, user);
    await this.repo.remove(c);
    await this.audit.record(user.id, 'delete', 'contract', id, { title: c.title });
  }

  async stats(user: AuthUser) {
    const today = this.today();
    const row = await this.scoped(user)
      .select('COUNT(*)', 'total')
      .addSelect('COUNT(*) FILTER (WHERE c.endDate < :today)', 'expired')
      .addSelect('COUNT(*) FILTER (WHERE c.endDate >= :today AND c.endDate <= :d7)', 'critical')
      .addSelect('COUNT(*) FILTER (WHERE c.endDate > :d7 AND c.endDate <= :d30)', 'warning')
      .addSelect('COUNT(*) FILTER (WHERE c.endDate > :d30)', 'active')
      .setParameters({ today, d7: addDays(today, 7), d30: addDays(today, 30) })
      .getRawOne();
    const n = (v: string) => Number(v ?? 0);
    return { total: n(row.total), expired: n(row.expired), critical: n(row.critical), warning: n(row.warning), active: n(row.active) };
  }
}
