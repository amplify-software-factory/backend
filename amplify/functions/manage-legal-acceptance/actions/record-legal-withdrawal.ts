/**
 * `recordLegalWithdrawal`: append a withdrawal of the caller's latest acceptance of one document. The new row copies
 * the version and content hash from that acceptance, so a withdrawal never names its own version. Nothing is updated
 * or deleted.
 */
import { randomUUID } from 'node:crypto'
import type { Actor } from '../../shared/actor'
import { apiError } from '../../shared/api-error'
import { readViewerCountry } from '../../shared/read-viewer-country'
import type { RouteRequest } from '../../shared/serve-route'
import { getLatestLegalAcceptance, putLegalAcceptance } from '../legal-acceptance-store'
import { type LegalAcceptanceReceipt, readDocumentType } from '../legal-policy'

interface RecordLegalWithdrawalArgs {
  documentType?: string | null
}

export async function recordLegalWithdrawal(
  actor: Actor,
  args: RecordLegalWithdrawalArgs,
  request: RouteRequest,
): Promise<LegalAcceptanceReceipt> {
  const documentType = readDocumentType(args.documentType)
  const latest = await getLatestLegalAcceptance(actor.userId, documentType)
  if (!latest) {
    throw apiError('LEGAL_ACCEPTANCE_NOT_FOUND')
  }
  if (latest.withdrawnAt) {
    throw apiError('LEGAL_ACCEPTANCE_ALREADY_WITHDRAWN')
  }
  const country = readViewerCountry(request.headers)
  const now = new Date().toISOString()
  const legalAcceptanceId = randomUUID()
  await putLegalAcceptance({
    acceptedAt: latest.acceptedAt,
    contentHash: latest.contentHash,
    createdAt: now,
    documentType,
    id: legalAcceptanceId,
    userId: actor.userId,
    version: latest.version,
    withdrawnAt: now,
    ...(typeof latest.locale === 'string' ? { locale: latest.locale } : {}),
    ...(country ? { ipCountry: country } : {}),
  })
  return { documentType, legalAcceptanceId, version: String(latest.version) }
}
