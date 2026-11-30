// What `manage-organization` tells the `custom-message` trigger about an invitation, through `AdminCreateUser`'s
// `ClientMetadata`. Only `AdminCreateUser` (an IAM call) fires the invitation message, so the values come from our
// own function. `webAppOrigin` is the inviter's browser `Origin` header; the trigger uses it only when it is one of
// its own environment's web app origins.
const INVITATION_LOCALES = ['en', 'zh-Hans'] as const
export type InvitationLocale = (typeof INVITATION_LOCALES)[number]
export interface InvitationEmailContext {
  inviterName: string
  locale: InvitationLocale
  organizationName: string
  webAppOrigin: string
}
const MAX_NAME_LENGTH = 120
export function toInvitationClientMetadata(
  context: InvitationEmailContext,
): Record<string, string> {
  return {
    inviterName: context.inviterName,
    locale: context.locale,
    organizationName: context.organizationName,
    webAppOrigin: context.webAppOrigin,
  }
}
export function readInvitationClientMetadata(
  metadata: Record<string, string> | undefined,
): InvitationEmailContext {
  const locale = INVITATION_LOCALES.find((candidate) => candidate === metadata?.locale) ?? 'en'
  return {
    inviterName: readName(metadata?.inviterName),
    locale,
    organizationName: readName(metadata?.organizationName),
    webAppOrigin: metadata?.webAppOrigin ?? '',
  }
}
function readName(raw: string | undefined): string {
  return (raw ?? '').trim().slice(0, MAX_NAME_LENGTH)
}
