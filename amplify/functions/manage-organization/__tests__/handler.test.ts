/**
 * Dispatch and authority, end to end through the route table. Each action's own rules are in `actions/`.
 */
import { describe, expect, it, vi } from 'vitest'
import { response } from '../../../data/invoke-lambda-resolver.js'
import {
  ADMIN_ROLE,
  ORG,
  OWNER,
  seedMember,
  seedOrganization,
  sentTransactions,
  useOrganizationHarness,
  VIEWER_ROLE,
} from './organization-harness'

vi.mock('@aws-appsync/utils', () => ({
  util: {
    error: (message: string, errorType: string, data: unknown, errorInfo: unknown) => {
      throw Object.assign(new Error(message), { data, errorInfo, errorType })
    },
  },
}))

/** What a client receives for a Lambda answer: the resolver raises the envelope as a GraphQL error. */
function clientErrorFor(result: unknown): { errorInfo: unknown; errorType: string } {
  try {
    response({ result } as never)
  } catch (error) {
    return error as { errorInfo: unknown; errorType: string }
  }
  throw new Error('the resolver did not raise an error')
}

describe('manage-organization handler', () => {
  const harness = useOrganizationHarness()

  it('answers a stranger with ORGANIZATION_NOT_FOUND, never confirming the organization exists', async () => {
    seedOrganization()
    await expect(
      harness.refusal('listOrganizationRoles', { organizationId: ORG }, 'stranger-1'),
    ).resolves.toMatchObject({ category: 'NOT_FOUND', code: 'ORGANIZATION_NOT_FOUND' })
    await expect(
      harness.refusal('listOrganizationRoles', { organizationId: 'no-such-org' }, 'stranger-1'),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_NOT_FOUND' })
  })

  it('refuses a plain member an owner-or-admin act', async () => {
    seedOrganization()
    seedMember('viewer-1', VIEWER_ROLE)
    await expect(
      harness.refusal('updateOrganization', { name: 'Acme 2', organizationId: ORG }, 'viewer-1'),
    ).resolves.toMatchObject({ category: 'PERMISSION_DENIED', code: 'ORGANIZATION_ADMIN_REQUIRED' })
  })

  it('refuses an admin an owner-only act', async () => {
    seedOrganization()
    seedMember('admin-1', ADMIN_ROLE)
    await expect(
      harness.refusal(
        'manageOrganization',
        { action: 'TRANSFER_OWNERSHIP', newOwnerUserId: 'admin-1', organizationId: ORG },
        'admin-1',
      ),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_OWNER_REQUIRED' })
  })

  it('refuses a suspended owner, whose membership carries no authority', async () => {
    seedOrganization()
    seedMember(OWNER, ADMIN_ROLE, 'SUSPENDED')
    await expect(
      harness.refusal('updateOrganization', { name: 'Acme 2', organizationId: ORG }, OWNER),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_NOT_FOUND' })
  })

  it('refuses an edit on a deactivated organization', async () => {
    seedOrganization({ status: 'DEACTIVATED' })
    await expect(
      harness.refusal('updateOrganization', { name: 'Acme 2', organizationId: ORG }, OWNER),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_NOT_ACTIVE' })
  })

  it('lets the owner reactivate a deactivated organization, with its audit entry', async () => {
    seedOrganization({ status: 'DEACTIVATED' })
    await expect(
      harness.call('manageOrganization', { action: 'REACTIVATE', organizationId: ORG }, OWNER),
    ).resolves.toMatchObject({ action: 'REACTIVATE', outcome: 'APPLIED' })
    const [transaction] = sentTransactions()
    expect(transaction?.[1]?.Put?.Item).toMatchObject({ eventCode: 'ORGANIZATION_REACTIVATED' })
  })

  it('refuses an argument that belongs to another action', async () => {
    seedOrganization()
    await expect(
      harness.refusal(
        'manageOrganization',
        { action: 'DEACTIVATE', newOwnerUserId: 'user-2', organizationId: ORG },
        OWNER,
      ),
    ).resolves.toMatchObject({ code: 'ACTION_ARGUMENT_NOT_ACCEPTED' })
  })

  it('refuses an admin who targets the owner through a member action', async () => {
    seedOrganization()
    seedMember('admin-1', ADMIN_ROLE)
    await expect(
      harness.refusal(
        'manageOrganizationMember',
        { action: 'SUSPEND', organizationId: ORG, userId: OWNER },
        'admin-1',
      ),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_OWNER_PROTECTED' })
  })

  it.each(['CHANGE_ROLE', 'REMOVE', 'SUSPEND'] as const)(
    'refuses an admin who targets themselves with %s',
    async (action) => {
      seedOrganization()
      seedMember('admin-1', ADMIN_ROLE)
      await expect(
        harness.refusal(
          'manageOrganizationMember',
          {
            action,
            organizationId: ORG,
            userId: 'admin-1',
            ...(action === 'CHANGE_ROLE' ? { roleId: VIEWER_ROLE } : {}),
          },
          'admin-1',
        ),
      ).resolves.toMatchObject({ code: 'ORGANIZATION_SELF_PROTECTED' })
      expect(sentTransactions()).toHaveLength(0)
    },
  )
})

describe('api errors on the wire', () => {
  const harness = useOrganizationHarness()

  it('reaches the client of manageOrganization with errorType equal to the code', async () => {
    seedOrganization()
    seedMember('member-1', 'role-viewer')
    const envelope = await harness.envelope(
      'manageOrganization',
      { action: 'DEACTIVATE', organizationId: ORG },
      'member-1',
    )
    const error = clientErrorFor(envelope)
    expect(error.errorType).toBe(envelope.error?.errorType)
    expect(error.errorType).toMatch(/^[A-Z][A-Z_]+$/)
    expect(error.errorInfo).toMatchObject({ category: expect.any(String) })
  })

  it('reaches the client of updateOrganization with errorType equal to the code', async () => {
    seedOrganization()
    const envelope = await harness.envelope(
      'updateOrganization',
      { organizationId: ORG, websiteUrl: 'ftp://acme.test' },
      OWNER,
    )
    expect(clientErrorFor(envelope).errorType).toBe('ORGANIZATION_WEBSITE_URL_INVALID')
  })
})
