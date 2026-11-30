/**
 * The shape of every `AuditLog` entry and the one registry of their event codes.
 *
 * Every code lives in `AUDIT_EVENT_CODES`, so a reader can grep the whole trail from one place. A Lambda puts the
 * built entry into the same transaction as the change it records, so the trail and the change land together.
 *
 * - **`visibility` is `PRIVATE`, and `ownerVisibleUserId` is never set here.** Entries are read by staff only.
 * - **Append only.** Each entry gets a fresh `id`, and no code path updates one.
 *
 * WARNING: a new code goes in `AUDIT_EVENT_CODES`, never inline at a call site.
 */
import type { AuditAuthorType } from '../../data/enum-values'

/** Each value is `[MODEL]_[PAST_PARTICIPLE]`, named for the model the entry is about. */
export const AUDIT_EVENT_CODES = {
  ORGANIZATION_CREATED: 'ORGANIZATION_CREATED',
  ORGANIZATION_DEACTIVATED: 'ORGANIZATION_DEACTIVATED',
  ORGANIZATION_DELETED: 'ORGANIZATION_DELETED',
  ORGANIZATION_MEMBERSHIP_INVITATION_ACCEPTED: 'ORGANIZATION_MEMBERSHIP_INVITATION_ACCEPTED',
  ORGANIZATION_MEMBERSHIP_INVITATION_RESENT: 'ORGANIZATION_MEMBERSHIP_INVITATION_RESENT',
  ORGANIZATION_MEMBERSHIP_INVITED: 'ORGANIZATION_MEMBERSHIP_INVITED',
  ORGANIZATION_MEMBERSHIP_REMOVED: 'ORGANIZATION_MEMBERSHIP_REMOVED',
  ORGANIZATION_MEMBERSHIP_ROLE_CHANGED: 'ORGANIZATION_MEMBERSHIP_ROLE_CHANGED',
  ORGANIZATION_MEMBERSHIP_SUSPENDED: 'ORGANIZATION_MEMBERSHIP_SUSPENDED',
  ORGANIZATION_MEMBERSHIP_UNSUSPENDED: 'ORGANIZATION_MEMBERSHIP_UNSUSPENDED',
  ORGANIZATION_ONBOARDING_COMPLETED: 'ORGANIZATION_ONBOARDING_COMPLETED',
  ORGANIZATION_ONBOARDING_SKIPPED: 'ORGANIZATION_ONBOARDING_SKIPPED',
  ORGANIZATION_OWNERSHIP_TRANSFERRED: 'ORGANIZATION_OWNERSHIP_TRANSFERRED',
  ORGANIZATION_REACTIVATED: 'ORGANIZATION_REACTIVATED',
  ORGANIZATION_ROLE_CREATED: 'ORGANIZATION_ROLE_CREATED',
  ORGANIZATION_ROLE_DELETED: 'ORGANIZATION_ROLE_DELETED',
  ORGANIZATION_ROLE_UPDATED: 'ORGANIZATION_ROLE_UPDATED',
  ORGANIZATION_SECURITY_POLICY_CHANGED: 'ORGANIZATION_SECURITY_POLICY_CHANGED',
  ORGANIZATION_UPDATED: 'ORGANIZATION_UPDATED',
} as const

export type AuditEventCode = (typeof AUDIT_EVENT_CODES)[keyof typeof AUDIT_EVENT_CODES]

/** The models an entry can be about. Open by design in the schema; closed here so a typo fails the build. */
export type AuditTargetRecordType = 'Organization' | 'OrganizationMembership' | 'OrganizationRole'

export interface AuditEntryProps {
  authorType: AuditAuthorType
  /** Undefined for a `SYSTEM` entry: there is no id to record. */
  authorUserId: string | undefined
  createdAt: string
  eventCode: AuditEventCode
  /** Optional staff explanation. Stored on the immutable entry, never only on the mutable target row. */
  message?: string
  newId: () => string
  newValue?: string
  previousValue?: string
  targetRecordId: string
  /** Set only when the target's key has a sort key. */
  targetRecordSortKey?: string
  targetRecordType: AuditTargetRecordType
}

export function buildAuditEntryItem({
  authorType,
  authorUserId,
  createdAt,
  eventCode,
  message,
  newId,
  newValue,
  previousValue,
  targetRecordId,
  targetRecordSortKey,
  targetRecordType,
}: AuditEntryProps): Record<string, unknown> {
  return {
    authorType,
    createdAt,
    eventCode,
    id: newId(),
    targetRecordId,
    targetRecordType,
    visibility: 'PRIVATE',
    ...(authorUserId === undefined ? {} : { authorUserId }),
    ...(message === undefined ? {} : { message }),
    ...(newValue === undefined ? {} : { newValue }),
    ...(previousValue === undefined ? {} : { previousValue }),
    ...(targetRecordSortKey === undefined ? {} : { targetRecordSortKey }),
  }
}
