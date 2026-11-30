import { describe, expect, it } from 'vitest'
import { AUDIT_EVENT_CODES, buildAuditEntryItem } from '../audit-entry'

describe('buildAuditEntryItem', () => {
  it('builds a private append-only staff entry with the caller-supplied time and id', () => {
    expect(
      buildAuditEntryItem({
        authorType: 'STAFF',
        authorUserId: 'staff-2',
        createdAt: '2026-09-15T12:00:00.000Z',
        eventCode: AUDIT_EVENT_CODES.ORGANIZATION_UPDATED,
        message: 'Corrected the legal name on request',
        newId: () => 'audit-1',
        newValue: '{"name":"Acme GmbH"}',
        previousValue: '{"name":"Acme"}',
        targetRecordId: 'organization-1',
        targetRecordType: 'Organization',
      }),
    ).toEqual({
      authorType: 'STAFF',
      authorUserId: 'staff-2',
      createdAt: '2026-09-15T12:00:00.000Z',
      eventCode: 'ORGANIZATION_UPDATED',
      id: 'audit-1',
      message: 'Corrected the legal name on request',
      newValue: '{"name":"Acme GmbH"}',
      previousValue: '{"name":"Acme"}',
      targetRecordId: 'organization-1',
      targetRecordType: 'Organization',
      visibility: 'PRIVATE',
    })
  })

  it('leaves out every optional field it was not given', () => {
    expect(
      buildAuditEntryItem({
        authorType: 'SYSTEM',
        authorUserId: undefined,
        createdAt: '2026-09-15T12:00:00.000Z',
        eventCode: AUDIT_EVENT_CODES.ORGANIZATION_CREATED,
        newId: () => 'audit-2',
        targetRecordId: 'organization-1',
        targetRecordType: 'Organization',
      }),
    ).toEqual({
      authorType: 'SYSTEM',
      createdAt: '2026-09-15T12:00:00.000Z',
      eventCode: 'ORGANIZATION_CREATED',
      id: 'audit-2',
      targetRecordId: 'organization-1',
      targetRecordType: 'Organization',
      visibility: 'PRIVATE',
    })
  })
})
