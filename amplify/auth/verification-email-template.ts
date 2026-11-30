import { EMAIL_BRAND } from './email-brand'
import {
  buildEmailLayout,
  EMAIL_MONO,
  emailNote,
  emailParagraph,
  escapeHtml,
  SELECT_ALL,
} from './email-layout'

// The code email for sign-up confirmation and password reset, in the invitation email's frame. Cognito replaces
// `{####}` with the code, so the literal must reach the HTML unchanged.
//
// TODO: English only. The pool holds one static template; a localized one needs the `custom-message` trigger, which
// today handles invitations only.
const CODE_PLACEHOLDER = '{####}'

const codeBox = `<table role="presentation" class="panel" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f7f9fc; border:1px solid #e4e8ee; border-radius:10px; margin:0 0 24px 0;">
<tr><td align="center" style="padding:20px 18px;">
<span class="text-strong" style="font-family:${EMAIL_MONO}; font-size:32px; line-height:40px; font-weight:700; letter-spacing:8px; color:${EMAIL_BRAND.accentStrong}; ${SELECT_ALL}">${CODE_PLACEHOLDER}</span>
</td></tr>
</table>`

export const verificationEmailTemplate = buildEmailLayout({
  bodyHtml: `${emailParagraph(escapeHtml(`Enter this code in ${EMAIL_BRAND.productName} to confirm your email address or reset your password.`))}
${codeBox}
${emailNote(escapeHtml('For your security, the code works only for a short time. If it has expired, ask for a new one on the same screen.'))}`,
  eyebrow: 'Verification',
  footerHtml: escapeHtml(
    "If you didn't ask for this code, you can ignore this email. Someone may have typed your address by mistake.",
  ),
  heading: 'Your verification code',
  lang: 'en',
  preheader: `Your ${EMAIL_BRAND.productName} verification code is inside.`,
})

export const verificationEmailSubject = `Your ${EMAIL_BRAND.productName} verification code`
