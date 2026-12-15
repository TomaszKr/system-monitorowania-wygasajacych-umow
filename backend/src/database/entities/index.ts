import { AuditLog } from './audit-log.entity';
import { Contract } from './contract.entity';
import { NotificationLog } from './notification-log.entity';
import { NotificationSettings } from './notification-settings.entity';
import { User } from './user.entity';

export { AuditLog, Contract, NotificationLog, NotificationSettings, User };
export const ENTITIES = [User, Contract, NotificationSettings, NotificationLog, AuditLog];
