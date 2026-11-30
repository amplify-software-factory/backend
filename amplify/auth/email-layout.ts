import { EMAIL_BRAND } from './email-brand'

// The frame every email shares: wordmark, white card, footer, dark-mode and narrow-screen styles. Email clients are
// not browsers (Outlook renders with Word, Gmail drops external CSS), so layout is nested tables with inline styles;
// the `<style>` block only adds dark mode and the narrow layout where a client supports it.
export const EMAIL_FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
export const EMAIL_MONO = "'SF Mono', Menlo, Consolas, 'Courier New', monospace"
// One tap or click selects the whole value, where the mail app allows it; scripts (a copy button) never run in email.
export const SELECT_ALL = '-webkit-user-select:all; user-select:all;'

export interface EmailLayoutInput {
  // Already escaped HTML: the card's content below the heading.
  bodyHtml: string
  eyebrow: string
  // Already escaped HTML.
  footerHtml: string
  heading: string
  lang: string
  preheader: string
}

export function buildEmailLayout(input: EmailLayoutInput): string {
  return `<!doctype html>
<html lang="${input.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<style>
  @media (prefers-color-scheme: dark) {
    .page { background-color: #0f1115 !important; }
    .card { background-color: #181b21 !important; border-color: #2a2f38 !important; }
    .text-strong { color: #f3f4f6 !important; }
    .text-body { color: #c4c9d2 !important; }
    .text-muted { color: #8b93a1 !important; }
    .panel { background-color: #11141a !important; border-color: #2a2f38 !important; }
    .wordmark { color: #7aa6ee !important; }
  }
  @media (max-width: 480px) {
    .card-pad { padding: 28px 22px !important; }
    .stack { display: block !important; width: 100% !important; text-align: left !important; }
  }
</style>
</head>
<body style="margin:0; padding:0; background-color:#f4f6f9;">
<div style="display:none; max-height:0; overflow:hidden; opacity:0;">${escapeHtml(input.preheader)}</div>
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f6f9;">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
<tr><td style="padding:0 4px 20px 4px;">
<span class="wordmark" style="font-family:${EMAIL_FONT}; font-size:20px; font-weight:700; letter-spacing:-0.3px; color:${EMAIL_BRAND.accent};">${EMAIL_BRAND.productName}</span>
</td></tr>
<tr><td class="card card-pad" style="background-color:#ffffff; border:1px solid #e4e8ee; border-radius:14px; padding:36px 36px 32px 36px;">
<p class="text-muted" style="margin:0 0 6px 0; font-family:${EMAIL_FONT}; font-size:13px; font-weight:600; letter-spacing:0.4px; text-transform:uppercase; color:#6b7280;">${escapeHtml(input.eyebrow)}</p>
<h1 class="text-strong" style="margin:0 0 14px 0; font-family:${EMAIL_FONT}; font-size:24px; line-height:32px; font-weight:700; letter-spacing:-0.3px; color:#111827;">${escapeHtml(input.heading)}</h1>
${input.bodyHtml}
</td></tr>
<tr><td style="padding:20px 4px 0 4px;">
<p class="text-muted" style="margin:0 0 4px 0; font-family:${EMAIL_FONT}; font-size:12px; line-height:18px; color:#9ca3af;">${input.footerHtml}</p>
<p class="text-muted" style="margin:0; font-family:${EMAIL_FONT}; font-size:12px; line-height:18px; color:#9ca3af;">© ${new Date().getFullYear()} ${EMAIL_BRAND.productName}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`
}

export function emailParagraph(html: string, { last = false } = {}): string {
  return `<p class="text-body" style="margin:0 0 ${last ? 0 : 24}px 0; font-family:${EMAIL_FONT}; font-size:15px; line-height:24px; color:#374151;">${html}</p>`
}

export function emailNote(html: string): string {
  return `<p class="text-body" style="margin:0; font-family:${EMAIL_FONT}; font-size:14px; line-height:22px; color:#4b5563;">${html}</p>`
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
