import type { InvitationEmailContext } from '../shared/invitation-email-metadata'
import type { RouteRequest } from '../shared/serve-route'
import type { OrganizationRecord } from './organization-store'
import { getUser } from './user-store'
// The invitation email names the organization and the person inviting, in the inviter's language, and links back to
// the web app the inviter used.
export async function readInvitationContext(
  organization: OrganizationRecord,
  inviterId: string,
  request: RouteRequest,
): Promise<InvitationEmailContext> {
  const inviter = await getUser(inviterId)
  return {
    inviterName: inviter?.fullName ?? '',
    locale: inviter?.preferredLanguage === 'zh-Hans' ? 'zh-Hans' : 'en',
    organizationName: organization.name ?? '',
    webAppOrigin: request.headers.origin ?? '',
  }
}
