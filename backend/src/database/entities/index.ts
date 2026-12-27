import { AuditLog } from './audit-log.entity';
import { Contract } from './contract.entity';
import { NotificationLog } from './notification-log.entity';
import { NotificationSettings } from './notification-settings.entity';
import { UserMfa } from './user-mfa.entity';
import { User } from './user.entity';

export { AuditLog, Contract, NotificationLog, NotificationSettings, User, UserMfa };
export const ENTITIES = [User, UserMfa, Contract, NotificationSettings, NotificationLog, AuditLog];
