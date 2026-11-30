/**
 * The two staff audiences every `allow.groups` rule in this schema picks between.
 *
 * | Audience | Who | What it may read |
 * |---|---|---|
 * | `STAFF_READERS` | `admin`, `moderator`, `support` | The default. Anything a support conversation needs |
 * | `MODERATION_STAFF` | `admin`, `moderator` | The narrower audience, for a moderation signal (a report or block count, a classifier severity), identity PII (an attestation's legal name), and evidence (a consent record, a retained licence) |
 *
 * Use the narrow audience when knowing the field would let somebody game the system, or when the field is PII.
 *
 * WARNING: **a group may appear in only ONE `allow.groups` rule per `.authorization` block.** A model that needs
 * "support reads, admin and moderator also write" unions the verbs per group by hand.
 *
 * WARNING: **`auth/resource.ts` declares the same group names and cannot import them from here.** `auth/` and `data/`
 * are separate nested stacks, and an import between them closes a CloudFormation cycle. Keep the two lists in step by review.
 */
/** Moderation and admin only: a signal somebody could game, PII, or evidence. */
export const MODERATION_STAFF = ['admin', 'moderator']
/** Every staff tier. The default for anything a support conversation needs. */
export const STAFF_READERS = ['admin', 'moderator', 'support']
