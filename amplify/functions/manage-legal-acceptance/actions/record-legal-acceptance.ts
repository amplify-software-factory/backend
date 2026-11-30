/**
 * `recordLegalAcceptance`: append the caller's acceptance of one version of one legal document.
 *
 * The row is keyed on the token's subject, never an argument, and `acceptedAt` and `createdAt` are one server
 * instant: there is no timestamp argument, so a client cannot backdate its own consent.
 */
import { randomUUID } from 'node:crypto'
import type { Actor } from '../../shared/actor'
import { argumentRequired } from '../../shared/api-error'
import { readViewerCountry } from '../../shared/read-viewer-country'
import type { RouteRequest } from '../../shared/serve-route'
import { putLegalAcceptance } from '../legal-acceptance-store'
import { type LegalAcceptanceReceipt, readDocumentType } from '../legal-policy'

interface RecordLegalAcceptanceArgs {
  contentHash?: string | null
  documentType?: string | null
  locale?: string | null
  version?: string | null
}

export async function recordLegalAcceptance(
  actor: Actor,
  args: RecordLegalAcceptanceArgs,
  request: RouteRequest,
): Promise<LegalAcceptanceReceipt> {
  const documentType = readDocumentType(args.documentType)
  const version = args.version?.trim()
  const contentHash = args.contentHash?.trim()
  if (!version) {
    throw argumentRequired('version')
  }
  if (!contentHash) {
    throw argumentRequired('contentHash')
  }
  const country = readViewerCountry(request.headers)
  const locale = args.locale?.trim()
  const now = new Date().toISOString()
  const legalAcceptanceId = randomUUID()
  await putLegalAcceptance({
    acceptedAt: now,
    contentHash,
    createdAt: now,
    documentType,
    id: legalAcceptanceId,
    userId: actor.userId,
    version,
    ...(locale ? { locale } : {}),
    ...(country ? { ipCountry: country } : {}),
  })
  return { documentType, legalAcceptanceId, version }
}
