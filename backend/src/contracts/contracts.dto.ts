import { Transform, Type } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

const DATE_MSG = 'Data musi mieć format RRRR-MM-DD';
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const emptyToNull = ({ value }: { value: unknown }) => (value === '' ? null : value);

export class CreateContractDto {
  @IsString() @MaxLength(200) title!: string;
  @IsString() @MaxLength(200) counterparty!: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string | null;
  @IsOptional() @Transform(emptyToNull) @Matches(ISO, { message: DATE_MSG }) startDate?: string | null;
  @Matches(ISO, { message: DATE_MSG }) endDate!: string;
  @IsString() @MaxLength(200) responsiblePerson!: string;
  @IsOptional() @Transform(emptyToNull) @IsEmail() @MaxLength(255) responsibleEmail?: string | null;
}

export class UpdateContractDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(200) counterparty?: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string | null;
  @IsOptional() @Transform(emptyToNull) @Matches(ISO, { message: DATE_MSG }) startDate?: string | null;
  @IsOptional() @Matches(ISO, { message: DATE_MSG }) endDate?: string;
  @IsOptional() @IsString() @MaxLength(200) responsiblePerson?: string;
  @IsOptional() @Transform(emptyToNull) @IsEmail() @MaxLength(255) responsibleEmail?: string | null;
}

export class ListContractsQuery {
  @IsOptional() @IsString() @MaxLength(200) q?: string;
  @IsOptional() @IsIn(['active', 'warning', 'critical', 'expired']) status?: 'active' | 'warning' | 'critical' | 'expired';
  /** Contracts ending within N days from today (inclusive), not yet expired. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(3650) expiringInDays?: number;
}
