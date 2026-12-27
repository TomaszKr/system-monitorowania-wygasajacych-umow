import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import type { UserRole } from '../database/entities/user.entity';
import { MfaService } from '../mfa/mfa.service';
import { UsersService } from './users.service';

export class CreateUserDto {
  @IsEmail() @MaxLength(255) email!: string;
  @IsString() @MinLength(10) @MaxLength(128) password!: string;
  @IsIn(['admin', 'user']) role!: UserRole;
  @IsOptional() @IsBoolean() mfaRequired?: boolean;
}

export class MfaRequirementDto {
  @IsBoolean() required!: boolean;
}

@Controller('users')
@Roles('admin')
export class UsersController {
  constructor(private readonly users: UsersService, private readonly mfa: MfaService, private readonly audit: AuditService) {}

  @Get()
  list() {
    return this.users.list();
  }

  @Post()
  async create(@Body() dto: CreateUserDto, @CurrentUser() actor: AuthUser) {
    const user = await this.users.create(dto.email, dto.password, dto.role, dto.mfaRequired);
    await this.audit.record(actor.id, 'create', 'user', user.id, { role: user.role });
    return user;
  }

  private async getOr404(id: string) {
    const user = await this.users.findById(id);
    if (!user) throw new NotFoundException('Nie znaleziono użytkownika');
    return user;
  }

  /** Turns the 2FA requirement on or off for one account. A method that is already set up stays active. */
  @Patch(':id/2fa')
  async setMfaRequired(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MfaRequirementDto, @CurrentUser() actor: AuthUser) {
    await this.getOr404(id);
    await this.users.setMfaRequired(id, dto.required);
    await this.audit.record(actor.id, '2fa_requirement', 'user', id, { required: dto.required });
    return this.getOr404(id);
  }

  /** Lost phone: removes the user's second factor. Own account excluded, its settings ask for the password. */
  @Delete(':id/2fa') @HttpCode(204)
  async resetMfa(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser) {
    if (id === actor.id) throw new BadRequestException('Własne logowanie dwuetapowe zmienisz w Ustawieniach');
    await this.getOr404(id);
    await this.mfa.clear(id, actor.id, '2fa_reset');
  }
}
