/**
 * The audit entry for this Lambda's acts, as a transaction item. Every act puts it in the same transaction as the
 * change it records, so the trail and the change land together or not at all.
 */
import { randomUUID } from 'node:crypto'
import {
  type AuditEventCode,
  type AuditTargetRecordType,
  buildAuditEntryItem,
} from '../shared/audit-entry'
import { env } from './env'
import type { TransactItem } from './transact'

export interface AuditDetails {
  authorUserId: string
  eventCode: AuditEventCode
  newValue?: string
  previousValue?: string
  targetRecordId: string
  targetRecordType: AuditTargetRecordType
}

export function buildAuditTransactItem(details: AuditDetails, createdAt: string): TransactItem {
  return {
    Put: {
      Item: buildAuditEntryItem({ ...details, authorType: 'USER', createdAt, newId: randomUUID }),
      TableName: env.AUDIT_LOG_TABLE_NAME,
    },
  }
}
