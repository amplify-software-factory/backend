/**
 * Every error code the API can return, with the fixed text a caller sees.
 *
 * - A code is `[SUBJECT]_[CONDITION]`, specific, and stable once shipped. The subject is the model the condition is
 *   about (`ORGANIZATION_MEMBERSHIP_NOT_FOUND`), or the field for a check several models share (`FULL_NAME_TOO_LONG`).
 *   Reuse one only where the meaning and the next action are identical.
 * - `message` is one sentence of fixed text: never interpolate user content, ids or secrets (details carry
 *   values). It reaches a screen, so it follows `product.md`: easy, welcoming, polite, not confronting.
 * - `hint` names the next action, the exact operation and argument where there is one.
 * - `retryable` is true only when the same call can succeed unchanged.
 * - Keys sort A–Z (Biome's `useSortedKeys` keeps them so); `api-error-catalog.test.ts` fails a code without a
 *   category, message or hint.
 */

/** The coarse branch a caller takes when it does not know the code. Closed set. */
export type ApiErrorCategory =
  | 'CONFLICT'
  | 'INTERNAL'
  | 'INVALID_ARGUMENT'
  | 'NOT_FOUND'
  | 'PERMISSION_DENIED'
  | 'RATE_LIMITED'
  | 'UNAUTHENTICATED'
  | 'UNAVAILABLE'

/** What a caller should do for each category, published beside the codes so a client can act on an unknown one. */
export const API_ERROR_CATEGORIES = {
  CONFLICT: 'The record is not in a state that allows this; read it, then decide.',
  INTERNAL: 'A fault on our side; quote requestId when you report it.',
  INVALID_ARGUMENT: 'Fix the arguments named in fieldErrors; the same call fails again unchanged.',
  NOT_FOUND: 'No record you can see has that id; a private one answers the same as a missing one.',
  PERMISSION_DENIED: 'Your account may not do this; a retry will not change that.',
  RATE_LIMITED: 'Wait retryAfterSeconds, then retry the same call.',
  UNAUTHENTICATED: 'Sign in, then retry.',
  UNAVAILABLE: 'The service did not answer in time; retry with backoff.',
} as const satisfies Record<ApiErrorCategory, string>

export interface ApiErrorDefinition {
  category: ApiErrorCategory
  hint: string
  message: string
  retryable: boolean
}

export const API_ERRORS = {
  ACTION_ARGUMENT_NOT_ACCEPTED: {
    category: 'INVALID_ARGUMENT',
    hint: 'Send only the arguments this action takes; fieldErrors names the extra ones.',
    message: 'This action does not take one of the details that came with it.',
    retryable: false,
  },
  ACTION_UNKNOWN: {
    category: 'INVALID_ARGUMENT',
    hint: 'details.allowedActions lists the actions this operation takes.',
    message: 'That action is not one this operation knows.',
    retryable: false,
  },
  ARGUMENT_INVALID: {
    category: 'INVALID_ARGUMENT',
    hint: 'fieldErrors names the argument; correct it and send the call again.',
    message: 'One of the details is not in a form we can use.',
    retryable: false,
  },
  ARGUMENT_REQUIRED: {
    category: 'INVALID_ARGUMENT',
    hint: 'fieldErrors names the missing argument; add it and send the call again.',
    message: 'One of the details this needs is missing.',
    retryable: false,
  },
  AUTHENTICATION_REQUIRED: {
    category: 'UNAUTHENTICATED',
    hint: 'Sign in, then send the call again.',
    message: 'Please sign in to continue.',
    retryable: false,
  },
  CALLER_TYPE_NOT_ALLOWED: {
    category: 'PERMISSION_DENIED',
    hint: 'details.allowedCallers lists who can make this call.',
    message: 'This is not available to this account.',
    retryable: false,
  },
  FULL_NAME_RESERVED: {
    category: 'INVALID_ARGUMENT',
    hint: 'Send a different full name.',
    message: 'That full name is reserved and cannot be used.',
    retryable: false,
  },
  FULL_NAME_TOO_LONG: {
    category: 'INVALID_ARGUMENT',
    hint: 'Shorten it to details.maxLength characters or fewer.',
    message: 'That name is a little too long.',
    retryable: false,
  },
  INTERNAL: {
    category: 'INTERNAL',
    hint: 'Try again in a moment; quote requestId if it keeps happening.',
    message: 'Something went wrong on our side.',
    retryable: true,
  },
  JOB_TITLE_TOO_LONG: {
    category: 'INVALID_ARGUMENT',
    hint: 'Shorten it to details.maxLength characters or fewer.',
    message: 'That job title is a little too long.',
    retryable: false,
  },
  LEGAL_ACCEPTANCE_ALREADY_WITHDRAWN: {
    category: 'CONFLICT',
    hint: 'Nothing more to do; the latest record is already a withdrawal.',
    message: 'That consent has already been withdrawn.',
    retryable: false,
  },
  LEGAL_ACCEPTANCE_NOT_FOUND: {
    category: 'NOT_FOUND',
    hint: 'Nothing more to do; there is no acceptance on record.',
    message: 'There is nothing to withdraw for that document.',
    retryable: false,
  },
  LEGAL_DOCUMENT_UNKNOWN: {
    category: 'INVALID_ARGUMENT',
    hint: 'Send one of the LegalDocumentType values.',
    message: 'That is not a document we ask anyone to accept.',
    retryable: false,
  },
  ORGANIZATION_ADMIN_REQUIRED: {
    category: 'PERMISSION_DENIED',
    hint: 'Ask an owner or an admin of the organization.',
    message: 'Only an owner or an admin of this organization can do that.',
    retryable: false,
  },
  ORGANIZATION_MEMBERSHIP_ALREADY_EXISTS: {
    category: 'CONFLICT',
    hint: 'Nothing more to do.',
    message: 'That person is already in this organization.',
    retryable: false,
  },
  ORGANIZATION_MEMBERSHIP_CHANGED: {
    category: 'CONFLICT',
    hint: 'Reload it, then try again.',
    message: 'That membership changed while this was happening.',
    retryable: false,
  },
  ORGANIZATION_MEMBERSHIP_LIMIT_REACHED: {
    category: 'CONFLICT',
    hint: 'details.maxMemberships is the limit, removed members included.',
    message: 'This organization has reached the most members it can hold for now.',
    retryable: false,
  },
  ORGANIZATION_MEMBERSHIP_NOT_ACTIVE: {
    category: 'CONFLICT',
    hint: 'Only an active member can take this part.',
    message: 'That membership is not active.',
    retryable: false,
  },
  ORGANIZATION_MEMBERSHIP_NOT_FOUND: {
    category: 'NOT_FOUND',
    hint: 'Check the user id.',
    message: 'That person is not in this organization.',
    retryable: false,
  },
  ORGANIZATION_MEMBERSHIP_NOT_INVITED: {
    category: 'CONFLICT',
    hint: 'Nothing to resend: the member has already set a password.',
    message: 'That invitation is no longer waiting for a password.',
    retryable: false,
  },
  ORGANIZATION_NAME_RESERVED: {
    category: 'INVALID_ARGUMENT',
    hint: 'Choose a different organization name.',
    message: 'That organization name is reserved and cannot be used.',
    retryable: false,
  },
  ORGANIZATION_NOT_ACTIVE: {
    category: 'CONFLICT',
    hint: 'Ask the owner to reactivate the organization.',
    message: 'This organization is not active right now.',
    retryable: false,
  },
  ORGANIZATION_NOT_FOUND: {
    category: 'NOT_FOUND',
    hint: 'Check the organization id; one you do not belong to answers the same as one that does not exist.',
    message: 'We could not find that organization.',
    retryable: false,
  },
  ORGANIZATION_OWNER_PROTECTED: {
    category: 'PERMISSION_DENIED',
    hint: 'Transfer ownership first, then make this change.',
    message: 'The owner of this organization cannot be changed this way.',
    retryable: false,
  },
  ORGANIZATION_OWNER_REQUIRED: {
    category: 'PERMISSION_DENIED',
    hint: "Ask the organization's owner.",
    message: 'Only the owner of this organization can do that.',
    retryable: false,
  },
  ORGANIZATION_ROLE_FEATURE_ACCESS_INVALID: {
    category: 'INVALID_ARGUMENT',
    hint: 'Send each feature exactly once, with one access level each.',
    message: 'That role does not have a valid set of permissions.',
    retryable: false,
  },
  ORGANIZATION_ROLE_IN_USE: {
    category: 'CONFLICT',
    hint: 'Move the members who hold this role to another role first.',
    message: 'Members still have this role.',
    retryable: false,
  },
  ORGANIZATION_ROLE_NAME_TOO_LONG: {
    category: 'INVALID_ARGUMENT',
    hint: 'Shorten it to details.maxLength characters or fewer.',
    message: 'That role name is a little too long.',
    retryable: false,
  },
  ORGANIZATION_ROLE_NOT_FOUND: {
    category: 'NOT_FOUND',
    hint: 'Check the role id for this organization.',
    message: 'We could not find that role.',
    retryable: false,
  },
  ORGANIZATION_ROLE_PROTECTED: {
    category: 'PERMISSION_DENIED',
    hint: 'The Admin role keeps its base level and cannot be deleted.',
    message: 'That role cannot be changed this way.',
    retryable: false,
  },
  ORGANIZATION_SELF_PROTECTED: {
    category: 'PERMISSION_DENIED',
    hint: 'Ask another admin or the owner to make this change.',
    message: 'You cannot change, suspend or remove your own membership.',
    retryable: false,
  },
  ORGANIZATION_SINGLE_SIGN_ON_NOT_AVAILABLE: {
    category: 'CONFLICT',
    hint: 'Leave single sign-on off for now.',
    message: 'Single sign-on is not available yet.',
    retryable: false,
  },
  ORGANIZATION_WEBSITE_URL_INVALID: {
    category: 'INVALID_ARGUMENT',
    hint: 'Use a full http or https address, and shorten it to details.maxLength characters or fewer.',
    message: 'That website address is not valid.',
    retryable: false,
  },
  PHONE_NUMBER_INVALID: {
    category: 'INVALID_ARGUMENT',
    hint: 'Send the number in international form, starting with +, or an empty string to clear it.',
    message: 'That phone number is not in a form we can use.',
    retryable: false,
  },
  UNAVAILABLE: {
    category: 'UNAVAILABLE',
    hint: 'Try again in a moment.',
    message: 'The service is temporarily unavailable.',
    retryable: true,
  },
  USER_ALREADY_IN_ORGANIZATION: {
    category: 'CONFLICT',
    hint: 'An admin of the current organization can remove the person first.',
    message: 'This account already belongs to an organization.',
    retryable: false,
  },
  USER_EMAIL_IN_USE: {
    category: 'CONFLICT',
    hint: 'Ask the person to sign in, or use a different email address.',
    message: 'An account already exists for that email address.',
    retryable: false,
  },
  USER_NOT_ACTIVE: {
    category: 'CONFLICT',
    hint: 'Nothing to change until the user is active again.',
    message: 'This account cannot change its profile right now.',
    retryable: false,
  },
  USER_NOT_FOUND: {
    category: 'NOT_FOUND',
    hint: 'For your own record, call ensureUserRecord, then try again.',
    message: 'We could not find that account.',
    retryable: false,
  },
} as const satisfies Record<string, ApiErrorDefinition>

export type ApiErrorCode = keyof typeof API_ERRORS
