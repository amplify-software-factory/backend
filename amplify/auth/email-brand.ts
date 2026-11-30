import { projectConfig } from '../config/project-config'

// Colours shared by every email the user pool sends. They mirror the web app's brand tokens (`--brand`,
// `--brand-strong`) so an email and the app it opens look like one product.
export const EMAIL_BRAND = {
  accent: '#2563c9',
  accentStrong: '#1e4fa3',
  productName: projectConfig.displayName,
  // What the product does, as the invitation email says it after "invited you to work together on <product>".
  productPitch: {
    en: 'where your team plans and tracks its work',
    zh: '你的团队在这里规划并跟进每一项工作。',
  },
} as const
