import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { NotificationSettings, User } from '../database/entities';
import type { UserRole } from '../database/entities/user.entity';

const BCRYPT_ROUNDS = 12;

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(NotificationSettings) private readonly settings: Repository<NotificationSettings>,
  ) {}

  count() {
    return this.users.count();
  }

  findById(id: string) {
    return this.users.findOne({ where: { id } });
  }

  findByEmailWithHash(email: string) {
    return this.users.createQueryBuilder('u').addSelect('u.passwordHash').where('u.email = :email', { email: email.toLowerCase() }).getOne();
  }

  list() {
    return this.users.find({ order: { createdAt: 'ASC' } });
  }

  async create(email: string, password: string, role: UserRole, mfaRequired = true): Promise<User> {
    const normalized = email.toLowerCase();
    if (await this.users.exists({ where: { email: normalized } })) throw new ConflictException('Użytkownik o tym adresie już istnieje');
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user = await this.users.save(this.users.create({ email: normalized, passwordHash, role, mfaRequired }));
    await this.settings.insert({ userId: user.id });
    return this.users.findOneOrFail({ where: { id: user.id } });
  }

  setMfaRequired(id: string, mfaRequired: boolean) {
    return this.users.update(id, { mfaRequired });
  }

  verifyPassword(plain: string, hash: string) {
    return bcrypt.compare(plain, hash);
  }
}
