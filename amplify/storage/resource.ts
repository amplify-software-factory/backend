import { defineStorage } from '@aws-amplify/backend'
import { IS_PRODUCTION } from '../config/deploy-env'
import { projectConfig } from '../config/project-config'

/**
 * S3 storage zones.
 *
 * - `profiles/{entity_id}/*`: avatars and organization logos. The owner reads and writes. Everybody reads through the
 *   CDN, because other people see these images.
 * - `documents/{entity_id}/*`: private uploads. The owner reads and writes. Staff read. Never public.
 *
 * `public/*` has no rule. No client reaches it directly, and an S3 prefix needs no declaration to exist.
 */
export const storage = defineStorage({
  access: (allow) => ({
    // Private uploads. Owner and staff only, never guests or other authenticated users.
    'documents/{entity_id}/*': [
      allow.entity('identity').to(['read', 'write']),
      allow.groups(['admin', 'moderator', 'support']).to(['read']),
    ],
    // A user's avatar, and an organization's logo. Public content, read through the CDN.
    'profiles/{entity_id}/*': [allow.entity('identity').to(['read', 'write'])],
  }),
  // RETAIN on prod, DESTROY elsewhere. Amplify derives both the removal policy and `autoDeleteObjects` from it.
  //
  // WARNING: a sandbox deletes the bucket and its objects regardless of this value, and Amplify warns only when it
  // was `true`. `ampx sandbox delete` is always destructive here.
  keepOnDelete: IS_PRODUCTION,
  // `[project]-[what it holds]`, kebab-case, no dots. S3's naming constraints decide this.
  //
  // WARNING: effectively immutable. The name reaches the physical bucket name, so changing it replaces the bucket.
  name: `${projectConfig.identifier}-assets`,
})
