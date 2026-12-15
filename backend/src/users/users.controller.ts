import { Body, Controller, Get, Post } from '@nestjs/common';
import { IsEmail, IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import type { UserRole } from '../database/entities/user.entity';
import { UsersService } from './users.service';

export class CreateUserDto {
  @IsEmail() @MaxLength(255) email!: string;
  @IsString() @MinLength(10) @MaxLength(128) password!: string;
  @IsIn(['admin', 'user']) role!: UserRole;
}

@Controller('users')
@Roles('admin')
export class UsersController {
  constructor(private readonly users: UsersService, private readonly audit: AuditService) {}

  @Get()
  list() {
    return this.users.list();
  }

  @Post()
  async create(@Body() dto: CreateUserDto, @CurrentUser() actor: AuthUser) {
    const user = await this.users.create(dto.email, dto.password, dto.role);
    await this.audit.record(actor.id, 'create', 'user', user.id, { role: user.role });
    return user;
  }
}
