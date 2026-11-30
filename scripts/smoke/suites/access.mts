import type { Human } from '../kit/actors.mts'
import { check, checkError, checkUnauthorized, dataOf } from '../kit/checks.mts'
import type { Ledger } from '../kit/ledger.mts'
import { createOrganizationFor, listRoles } from '../kit/organizations.mts'
import {
  getObject,
  listZone,
  putObject,
  removeObject,
  type StorageActor,
  s3Outcome,
  storageActorFor,
  zoneKey,
} from '../kit/storage.mts'
import { defineSuite, type SuiteContext } from '../kit/suite.mts'

/** Every organization operation a stranger can aim at an organization id, and the refusal each must give. */
const STRANGER_CALLS: readonly { label: string; query: string }[] = [
  {
    label: 'readOrganization',
    query:
      'query ($organizationId: ID) { readOrganization(organizationId: $organizationId) { organizationId } }',
  },
  {
    label: 'listOrganizationMembers',
    query:
      'query ($organizationId: ID!) { listOrganizationMembers(organizationId: $organizationId) { userId } }',
  },
  {
    label: 'listOrganizationRoles',
    query:
      'query ($organizationId: ID!) { listOrganizationRoles(organizationId: $organizationId) { id } }',
  },
  {
    label: 'updateOrganization',
    query:
      'mutation ($organizationId: ID!) { updateOrganization(name: "Taken", organizationId: $organizationId) { outcome } }',
  },
  {
    label: 'createOrganizationRole',
    query:
      'mutation ($organizationId: ID!) { createOrganizationRole(baseLevel: ADMIN, featureAccess: [], name: "Mine", organizationId: $organizationId) { roleId } }',
  },
]

/** Generated operations the schema must not offer: a table scan or a write that skips its Lambda. */
const REMOVED_OPERATIONS: readonly string[] = [
  'query { listOrganizations { items { id } } }',
  'query { listOrganizationMemberships { items { id } } }',
  'mutation { createOrganization(input: { name: "Direct" }) { id } }',
  'mutation { deleteUser(input: { id: "x" }) { id } }',
]

async function checkStrangerCalls(
  context: SuiteContext,
  owner: Human,
  stranger: Human,
  organizationId: string,
): Promise<void> {
  for (const { label, query } of STRANGER_CALLS) {
    checkError(
      `a stranger calling ${label}`,
      await context.gql(stranger.jwt, query, { organizationId }),
      'ORGANIZATION_NOT_FOUND',
      'NOT_FOUND',
    )
  }
  const strangerMember = await context.gql(
    stranger.jwt,
    'mutation ($organizationId: ID!, $userId: ID!) { manageOrganizationMember(action: SUSPEND, organizationId: $organizationId, userId: $userId) { outcome } }',
    { organizationId, userId: owner.userId },
  )
  checkError(
    'a stranger suspending the owner',
    strangerMember,
    'ORGANIZATION_NOT_FOUND',
    'NOT_FOUND',
  )
}

async function checkStrangerRoles(
  context: SuiteContext,
  owner: Human,
  stranger: Human,
  organizationId: string,
): Promise<void> {
  const viewerRoleId = (await listRoles(context, owner, organizationId)).find(
    (role) => role.defaultRoleKey === 'VIEWER',
  )?.id
  checkError(
    "a stranger renaming another organization's role",
    await context.gql(
      stranger.jwt,
      'mutation ($roleId: ID!) { updateOrganizationRole(name: "Mine", roleId: $roleId) { outcome } }',
      {
        roleId: viewerRoleId,
      },
    ),
    'ORGANIZATION_ROLE_NOT_FOUND',
    'NOT_FOUND',
  )
  checkError(
    "a stranger deleting another organization's role",
    await context.gql(
      stranger.jwt,
      'mutation ($roleId: ID!) { manageOrganizationRole(action: DELETE, roleId: $roleId) { outcome } }',
      {
        roleId: viewerRoleId,
      },
    ),
    'ORGANIZATION_ROLE_NOT_FOUND',
    'NOT_FOUND',
  )
}

async function checkRowReads(
  context: SuiteContext,
  owner: Human,
  stranger: Human,
  organizationId: string,
): Promise<void> {
  const { gql } = context
  const organizationRow = await gql<{ getOrganization: unknown }>(
    stranger.jwt,
    'query ($id: ID!) { getOrganization(id: $id) { id name } }',
    { id: organizationId },
  )
  check(
    'a signed-in user who is not staff cannot get an Organization row',
    !organizationRow.data?.getOrganization,
    organizationRow,
  )
  const ownerRow = await gql<{ getUser: unknown }>(
    stranger.jwt,
    'query ($id: ID!) { getUser(id: $id) { id email } }',
    {
      id: owner.userId,
    },
  )
  check("a stranger cannot read another user's row", !ownerRow.data?.getUser, ownerRow)
  const ownRow = dataOf(
    'getUser, own row',
    await gql<{ getUser: { id: string } | null }>(
      owner.jwt,
      'query ($id: ID!) { getUser(id: $id) { id } }',
      {
        id: owner.userId,
      },
    ),
  )
  check('the owner reads their own row', ownRow?.getUser?.id === owner.userId, ownRow)
}

async function checkListedUsers(context: SuiteContext, owner: Human): Promise<void> {
  const listedUsers = dataOf(
    'listUsers as the owner',
    await context.gql<{ listUsers: { items: { id: string }[] } }>(
      owner.jwt,
      'query { listUsers { items { id } } }',
    ),
  )
  check(
    'listUsers is held to the caller by the owner rule',
    listedUsers?.listUsers.items.every((item) => item.id === owner.userId) === true,
    listedUsers,
  )
}

async function checkRemovedOperations(context: SuiteContext, owner: Human): Promise<void> {
  for (const query of REMOVED_OPERATIONS) {
    const result = await context.gql(owner.jwt, query)
    check(
      `the schema does not offer: ${query}`,
      (result.errors?.length ?? 0) > 0 && !result.data,
      result,
    )
  }
}

export interface MatrixIds {
  organizationId: string
  ownerId: string
  viewerRoleId: string
}

export interface MatrixCall {
  label: string
  /** The refusal a member without the authority gets (`PERMISSION_DENIED`), or none when that member may call. */
  member?: string
  query: string
  /** The refusal a suspended member gets (`NOT_FOUND`), or none when the call is for the caller's own record. */
  suspended?: string
  variables: (ids: MatrixIds) => Record<string, unknown>
}

const byOrganization = ({ organizationId }: MatrixIds) => ({ organizationId })
const NO_VARIABLES = () => ({})

/** Every operation of the schema, with the refusal for each kind of caller that is refused. */
const MATRIX: readonly MatrixCall[] = [
  {
    label: 'readOrganization',
    query:
      'query ($organizationId: ID) { readOrganization(organizationId: $organizationId) { organizationId } }',
    variables: byOrganization,
  },
  {
    label: 'listOrganizationMembers',
    query:
      'query ($organizationId: ID!) { listOrganizationMembers(organizationId: $organizationId) { userId } }',
    suspended: 'ORGANIZATION_NOT_FOUND',
    variables: byOrganization,
  },
  {
    label: 'listOrganizationRoles',
    member: 'ORGANIZATION_ADMIN_REQUIRED',
    query:
      'query ($organizationId: ID!) { listOrganizationRoles(organizationId: $organizationId) { id } }',
    suspended: 'ORGANIZATION_NOT_FOUND',
    variables: byOrganization,
  },
  {
    label: 'updateOrganization',
    member: 'ORGANIZATION_ADMIN_REQUIRED',
    query:
      'mutation ($organizationId: ID!) { updateOrganization(name: "Mine", organizationId: $organizationId) { outcome } }',
    suspended: 'ORGANIZATION_NOT_FOUND',
    variables: byOrganization,
  },
  {
    label: 'manageOrganization TRANSFER_OWNERSHIP',
    member: 'ORGANIZATION_OWNER_REQUIRED',
    query:
      'mutation ($newOwnerUserId: ID, $organizationId: ID!) { manageOrganization(action: TRANSFER_OWNERSHIP, newOwnerUserId: $newOwnerUserId, organizationId: $organizationId) { outcome } }',
    suspended: 'ORGANIZATION_NOT_FOUND',
    variables: ({ organizationId, ownerId }) => ({ newOwnerUserId: ownerId, organizationId }),
  },
  {
    label: 'createOrganization',
    query: 'mutation { createOrganization(name: "Mine") { organizationId } }',
    variables: NO_VARIABLES,
  },
  {
    label: 'createOrganizationRole',
    member: 'ORGANIZATION_ADMIN_REQUIRED',
    query:
      'mutation ($organizationId: ID!) { createOrganizationRole(baseLevel: ADMIN, featureAccess: [], name: "Mine", organizationId: $organizationId) { roleId } }',
    suspended: 'ORGANIZATION_NOT_FOUND',
    variables: byOrganization,
  },
  {
    label: 'updateOrganizationRole',
    member: 'ORGANIZATION_ADMIN_REQUIRED',
    query:
      'mutation ($roleId: ID!) { updateOrganizationRole(name: "Mine", roleId: $roleId) { outcome } }',
    suspended: 'ORGANIZATION_ROLE_NOT_FOUND',
    variables: ({ viewerRoleId }) => ({ roleId: viewerRoleId }),
  },
  {
    label: 'manageOrganizationRole DELETE',
    member: 'ORGANIZATION_ADMIN_REQUIRED',
    query:
      'mutation ($roleId: ID!) { manageOrganizationRole(action: DELETE, roleId: $roleId) { outcome } }',
    suspended: 'ORGANIZATION_ROLE_NOT_FOUND',
    variables: ({ viewerRoleId }) => ({ roleId: viewerRoleId }),
  },
  {
    label: 'manageOrganizationMember SUSPEND the owner',
    member: 'ORGANIZATION_ADMIN_REQUIRED',
    query:
      'mutation ($organizationId: ID!, $userId: ID!) { manageOrganizationMember(action: SUSPEND, organizationId: $organizationId, userId: $userId) { outcome } }',
    suspended: 'ORGANIZATION_NOT_FOUND',
    variables: ({ organizationId, ownerId }) => ({ organizationId, userId: ownerId }),
  },
  {
    label: 'updateProfile',
    query: 'mutation { updateProfile(fullName: "Mine") { fullName } }',
    variables: NO_VARIABLES,
  },
  {
    label: 'recordLegalAcceptance',
    query:
      'mutation { recordLegalAcceptance(contentHash: "x", documentType: TERMS_OF_USE) { version } }',
    variables: NO_VARIABLES,
  },
  {
    label: 'recordLegalWithdrawal',
    query: 'mutation { recordLegalWithdrawal(documentType: TERMS_OF_USE) { version } }',
    variables: NO_VARIABLES,
  },
  {
    label: 'ensureUserRecord',
    query: 'mutation { ensureUserRecord { userId } }',
    variables: NO_VARIABLES,
  },
]

const INVITE_EXISTING_ACCOUNT = `mutation ($email: String, $organizationId: ID!, $roleId: ID) {
  manageOrganization(action: INVITE_MEMBER, email: $email, fullName: "Smoke Viewer", organizationId: $organizationId, roleId: $roleId) {
    membershipStatus outcome
  }
}`

/** A signed-in account with no organization, invited as a Viewer, becomes a member at its first `ensureUserRecord`. */
async function joinAsViewer(
  context: SuiteContext,
  owner: Human,
  organizationId: string,
  viewerRoleId: string,
  viewer: Human,
): Promise<boolean> {
  const invited = dataOf(
    'INVITE_MEMBER of a signed-in account',
    await context.gql<{ manageOrganization: { membershipStatus: string } }>(
      owner.jwt,
      INVITE_EXISTING_ACCOUNT,
      { email: viewer.email, organizationId, roleId: viewerRoleId },
    ),
  )
  check(
    'the owner invites a signed-in account, as INVITED',
    invited?.manageOrganization.membershipStatus === 'INVITED',
    invited,
  )
  const accepted = dataOf(
    'ensureUserRecord as the viewer',
    await context.gql<{ ensureUserRecord: { organizationId: string | null } }>(
      viewer.jwt,
      'mutation { ensureUserRecord { organizationId } }',
    ),
  )
  const joined = accepted?.ensureUserRecord.organizationId === organizationId
  check('the first sign-in makes the invitee a member of the organization', joined, accepted)
  return joined
}

async function suspendViewer(
  context: SuiteContext,
  owner: Human,
  organizationId: string,
  viewer: Human,
): Promise<void> {
  const suspended = dataOf(
    'SUSPEND the viewer',
    await context.gql<{ manageOrganizationMember: { membershipStatus: string } }>(
      owner.jwt,
      'mutation ($organizationId: ID!, $userId: ID!) { manageOrganizationMember(action: SUSPEND, organizationId: $organizationId, userId: $userId) { membershipStatus } }',
      { organizationId, userId: viewer.userId },
    ),
  )
  check(
    'the owner suspends the viewer',
    suspended?.manageOrganizationMember.membershipStatus === 'SUSPENDED',
    suspended,
  )
}

/** A member without the authority, or a suspended member, is refused each call the matrix marks for that kind. */
async function checkMemberMatrix(
  context: SuiteContext,
  ids: MatrixIds,
  caller: Human,
  kind: 'member' | 'suspended' | 'outsider',
): Promise<void> {
  // A suspended member and a member of another organization both have no authority here, so both get the same refusal.
  const column = kind === 'member' ? 'member' : 'suspended'
  const who = {
    member: 'a member without the authority',
    outsider: 'a member of another organization',
    suspended: 'a suspended member',
  }[kind]
  for (const call of MATRIX) {
    const code = call[column]
    if (!code) {
      continue
    }
    checkError(
      `${who} calling ${call.label}`,
      await context.gql(caller.jwt, call.query, call.variables(ids)),
      code,
      column === 'member' ? 'PERMISSION_DENIED' : 'NOT_FOUND',
    )
  }
}

/** Every operation refuses a guest before its Lambda runs. */
async function checkGuestMatrix(context: SuiteContext, ids: MatrixIds): Promise<void> {
  for (const call of MATRIX) {
    checkUnauthorized(
      `a guest calling ${call.label}`,
      await context.gql(null, call.query, call.variables(ids)),
    )
  }
}

/** Removes an object the check wrote, through the actor that wrote it. */
function deleteAtCleanup(ledger: Ledger, actor: StorageActor, key: string): void {
  ledger.onCleanup(`object ${key}`, () => removeObject(actor, key))
}

/** The owner's own zones: written, and the document read back. Their keys let the refusals aim at them. */
async function checkOwnZones(
  ledger: Ledger,
  owner: StorageActor,
): Promise<{ documentKey: string; profileKey: string }> {
  const documentKey = zoneKey('documents', owner.identityId, 'owner')
  const profileKey = zoneKey('profiles', owner.identityId, 'owner')
  deleteAtCleanup(ledger, owner, documentKey)
  deleteAtCleanup(ledger, owner, profileKey)
  check(
    'the owner writes under their documents prefix',
    (await s3Outcome(() => putObject(owner, documentKey))) === null,
  )
  check(
    'the owner reads their own document back',
    (await s3Outcome(() => getObject(owner, documentKey))) === null,
  )
  check(
    'the owner writes under their profiles prefix',
    (await s3Outcome(() => putObject(owner, profileKey))) === null,
  )
  return { documentKey, profileKey }
}

/**
 * Another account and a guest are refused under the owner's prefixes. The stranger first writes under their own
 * prefix, so a broken credential cannot pass the refusals below by failing everywhere.
 */
async function checkOutsideZones(
  ledger: Ledger,
  stranger: StorageActor,
  guest: StorageActor | null,
  keys: { documentKey: string; profileKey: string },
  owner: StorageActor,
): Promise<void> {
  const ownStrangerKey = zoneKey('documents', stranger.identityId, 'stranger')
  deleteAtCleanup(ledger, stranger, ownStrangerKey)
  check(
    'a stranger writes under their own documents prefix (their credentials work)',
    (await s3Outcome(() => putObject(stranger, ownStrangerKey))) === null,
  )
  // A write that wrongly succeeds lands under the owner's prefix: the owner's credentials clean it up.
  const intrudeDocumentKey = zoneKey('documents', owner.identityId, 'intrude')
  const intrudeProfileKey = zoneKey('profiles', owner.identityId, 'intrude')
  deleteAtCleanup(ledger, owner, intrudeDocumentKey)
  deleteAtCleanup(ledger, owner, intrudeProfileKey)
  const attempts: [string, () => Promise<unknown>][] = [
    ["read the owner's document", () => getObject(stranger, keys.documentKey)],
    ["list the owner's documents", () => listZone(stranger, `documents/${owner.identityId}/`)],
    ["write under the owner's documents", () => putObject(stranger, intrudeDocumentKey)],
    ["write under the owner's profiles", () => putObject(stranger, intrudeProfileKey)],
  ]
  for (const [label, call] of attempts) {
    check(`a stranger cannot ${label}`, (await s3Outcome(call)) === 'AccessDenied')
  }
  // The pool issued a guest no identity or no credentials: no zone is reachable, and the S3 checks below cannot run.
  if (!guest) {
    check('a guest gets no identity-pool credentials, so no zone is reachable', true)
    return
  }
  check(
    "a guest cannot read the owner's document",
    (await s3Outcome(() => getObject(guest, keys.documentKey))) === 'AccessDenied',
  )
  check(
    "a guest cannot write under the owner's profiles",
    (await s3Outcome(() => putObject(guest, keys.profileKey))) === 'AccessDenied',
  )
}

/** SEC2: the owner reaches their own zones, and nobody else reaches them. */
async function checkStorageZones(
  context: SuiteContext,
  owner: Human,
  stranger: Human,
): Promise<void> {
  const { ledger, target } = context
  const ownerActor = await storageActorFor(target, owner.idToken)
  const strangerActor = await storageActorFor(target, stranger.idToken)
  check(
    'a signed-in person gets identity-pool credentials',
    ownerActor !== null && strangerActor !== null,
  )
  if (!ownerActor || !strangerActor) {
    return
  }
  const keys = await checkOwnZones(ledger, ownerActor)
  await checkOutsideZones(
    ledger,
    strangerActor,
    await storageActorFor(target, null),
    keys,
    ownerActor,
  )
}

export const suite = defineSuite({
  name: 'access',
  run: async (context) => {
    const owner = await context.createHuman('access-owner')
    const stranger = await context.createHuman('access-stranger')
    const organizationId = await createOrganizationFor(context, owner, 'Smoke Access')
    if (!organizationId) {
      return
    }
    await checkStrangerCalls(context, owner, stranger, organizationId)
    await checkStrangerRoles(context, owner, stranger, organizationId)
    await checkRowReads(context, owner, stranger, organizationId)
    await checkListedUsers(context, owner)
    await checkRemovedOperations(context, owner)
    await checkStorageZones(context, owner, stranger)
    const viewerRoleId = (await listRoles(context, owner, organizationId)).find(
      (role) => role.defaultRoleKey === 'VIEWER',
    )?.id
    check('the new organization has a Viewer role', viewerRoleId !== undefined)
    if (!viewerRoleId) {
      return
    }
    // Before the invite below, which sends an email and stops the suite when it fails.
    await checkGuestMatrix(context, { organizationId, ownerId: owner.userId, viewerRoleId })
    // A member of another organization: their own organization is created, which sends no email.
    const outsider = await context.createHuman('access-outsider')
    if (!(await createOrganizationFor(context, outsider, 'Smoke Access Outsider'))) {
      return
    }
    await checkMemberMatrix(
      context,
      { organizationId, ownerId: owner.userId, viewerRoleId },
      outsider,
      'outsider',
    )
    const viewer = await context.createHuman('access-viewer')
    // Without a member, the member and suspended rows would pass as a stranger's NOT_FOUND: stop instead.
    if (!(await joinAsViewer(context, owner, organizationId, viewerRoleId, viewer))) {
      return
    }
    const ids = { organizationId, ownerId: owner.userId, viewerRoleId }
    await checkMemberMatrix(context, ids, viewer, 'member')
    await suspendViewer(context, owner, organizationId, viewer)
    await checkMemberMatrix(context, ids, viewer, 'suspended')
  },
})
