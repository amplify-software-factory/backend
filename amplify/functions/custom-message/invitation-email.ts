import { EMAIL_BRAND } from '../../auth/email-brand'
import {
  buildEmailLayout,
  EMAIL_FONT,
  EMAIL_MONO,
  emailNote,
  emailParagraph,
  escapeHtml,
  SELECT_ALL,
} from '../../auth/email-layout'
import type { InvitationEmailContext, InvitationLocale } from '../shared/invitation-email-metadata'

export interface InvitationEmailInput extends InvitationEmailContext {
  // Cognito's own literals (`{username}`, `{####}`): it fills them in after the trigger returns, and refuses an
  // invitation message that lacks either.
  codePlaceholder: string
  signInUrl: string
  usernamePlaceholder: string
}

export interface InvitationEmail {
  html: string
  subject: string
}

interface InvitationCopy {
  button: string
  emailLabel: string
  eyebrow: string
  footer: (names: Names) => string
  heading: (names: Names) => string
  intro: (names: Names) => string
  linkFallback: string
  note: string
  passwordLabel: string
  preheader: string
  subject: (names: Names) => string
}

interface Names {
  inviter: string
  organization: string
}

const PRODUCT = EMAIL_BRAND.productName
const MAX_SUBJECT_LENGTH = 140

// Blank names (an unnamed organization, an inviter with no name) get wording that does not need them.
const COPY: Record<InvitationLocale, InvitationCopy> = {
  en: {
    button: 'Accept invitation',
    emailLabel: 'Email',
    eyebrow: 'Invitation',
    footer: ({ inviter, organization }) =>
      inviter && organization
        ? `You received this because ${inviter} added this address to ${organization}. If you didn't expect it, you can ignore this email.`
        : `You received this because someone added this address to a team on ${PRODUCT}. If you didn't expect it, you can ignore this email.`,
    heading: ({ organization }) =>
      organization ? `Join ${organization} on ${PRODUCT}` : `Join your team on ${PRODUCT}`,
    intro: ({ inviter }) =>
      `${inviter || 'Your team'} invited you to work together on ${PRODUCT}, ${EMAIL_BRAND.productPitch.en}.`,
    linkFallback: 'Button not working? Copy this link into your browser:',
    note: "The temporary password works for 7 days. When you first sign in, you'll choose your own.",
    passwordLabel: 'Temporary password',
    preheader: 'Your temporary password is inside. It works for 7 days.',
    subject: ({ inviter, organization }) => {
      if (inviter && organization) {
        return `${inviter} invited you to ${organization} on ${PRODUCT}`
      }
      return organization
        ? `You're invited to ${organization} on ${PRODUCT}`
        : `You're invited to ${PRODUCT}`
    },
  },
  'zh-Hans': {
    button: '接受邀请',
    emailLabel: '邮箱',
    eyebrow: '邀请',
    footer: ({ inviter, organization }) =>
      inviter && organization
        ? `你收到这封邮件，是因为 ${inviter} 将此邮箱添加到了 ${organization}。如果这不是你预期的，可以忽略此邮件。`
        : `你收到这封邮件，是因为有人将此邮箱添加到了 ${PRODUCT} 上的一个团队。如果这不是你预期的，可以忽略此邮件。`,
    heading: ({ organization }) =>
      organization ? `加入 ${PRODUCT} 上的 ${organization}` : `加入你在 ${PRODUCT} 上的团队`,
    intro: ({ inviter }) =>
      `${inviter || '你的团队'} 邀请你在 ${PRODUCT} 上一起工作。${EMAIL_BRAND.productPitch.zh}`,
    linkFallback: '按钮无法使用？请将此链接复制到浏览器：',
    note: '临时密码 7 天内有效。首次登录时，你需要设置自己的密码。',
    passwordLabel: '临时密码',
    preheader: '邮件中有你的临时密码，7 天内有效。',
    subject: ({ inviter, organization }) => {
      if (inviter && organization) {
        return `${inviter} 邀请你加入 ${PRODUCT} 上的 ${organization}`
      }
      return organization ? `邀请你加入 ${PRODUCT} 上的 ${organization}` : `邀请你加入 ${PRODUCT}`
    },
  },
}

export function buildInvitationEmail(input: InvitationEmailInput): InvitationEmail {
  const copy = COPY[input.locale]
  const names = { inviter: input.inviterName, organization: input.organizationName }
  const escapedNames = {
    inviter: escapeHtml(names.inviter),
    organization: escapeHtml(names.organization),
  }
  const url = escapeHtml(input.signInUrl)
  const bodyHtml = `${emailParagraph(copy.intro(escapedNames))}
<table role="presentation" class="panel" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f7f9fc; border:1px solid #e4e8ee; border-radius:10px;">
<tr><td style="padding:16px 18px 6px 18px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${credentialRow(copy.emailLabel, input.usernamePlaceholder, EMAIL_FONT, 'font-size:14px; word-break:break-all;')}
${credentialRow(copy.passwordLabel, input.codePlaceholder, EMAIL_MONO, 'font-size:15px; letter-spacing:0.5px;')}
</table>
</td></tr>
</table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 24px 0;">
<tr><td align="center" bgcolor="${EMAIL_BRAND.accent}" style="border-radius:10px;">
<a href="${url}" target="_blank" style="display:inline-block; padding:13px 26px; font-family:${EMAIL_FONT}; font-size:15px; font-weight:600; color:#ffffff; text-decoration:none; border-radius:10px;">${escapeHtml(copy.button)}</a>
</td></tr>
</table>
${emailNote(escapeHtml(copy.note))}
<p class="text-muted" style="margin:16px 0 0 0; font-family:${EMAIL_FONT}; font-size:12px; line-height:18px; color:#6b7280;">${escapeHtml(copy.linkFallback)}<br><a href="${url}" style="color:${EMAIL_BRAND.accent}; text-decoration:underline; word-break:break-all;">${url}</a></p>`
  const html = buildEmailLayout({
    bodyHtml,
    eyebrow: copy.eyebrow,
    footerHtml: copy.footer(escapedNames),
    heading: copy.heading(names),
    lang: input.locale,
    preheader: copy.preheader,
  })
  return { html, subject: fitSubject(copy.subject(names)) }
}

// Cognito refuses a subject longer than 140 characters, which two long names can reach.
function fitSubject(subject: string): string {
  return subject.length <= MAX_SUBJECT_LENGTH
    ? subject
    : `${subject.slice(0, MAX_SUBJECT_LENGTH - 1)}…`
}

// `value` is one of Cognito's placeholders, so it is inserted as is.
function credentialRow(label: string, value: string, font: string, valueStyle: string): string {
  return `<tr>
<td class="stack text-muted" width="45%" style="padding:0 0 10px 0; font-family:${EMAIL_FONT}; font-size:13px; color:#6b7280;">${escapeHtml(label)}</td>
<td class="stack text-strong" align="right" style="padding:0 0 10px 0; font-family:${font}; ${valueStyle} font-weight:600; color:#111827; ${SELECT_ALL}">${value}</td>
</tr>`
}

// The inviter's origin when this environment lists it, else the environment's first origin.
export function pickWebAppOrigin(allowedList: string | undefined, requested: string): string {
  const allowed = (allowedList ?? '').split(' ').filter(Boolean)
  const fallback = allowed[0]
  if (!fallback) {
    throw new Error('WEB_APP_ORIGINS is not set')
  }
  return allowed.includes(requested) ? requested : fallback
}
export function buildSignInUrl(webAppUrl: string, email: string): string {
  const url = new URL('/signin', webAppUrl)
  if (email) {
    url.searchParams.set('email', email)
  }
  return url.toString()
}
