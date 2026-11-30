/**
 * The pure rules the consent actions share. Each refuses with a catalog code (`apiError`).
 */
import { LEGAL_DOCUMENT_TYPES, type LegalDocumentType } from '../../data/enum-values'
import { apiError, argumentRequired } from '../shared/api-error'
import { isOneOf } from '../shared/is-one-of'

/** What both consent actions return: the row they appended. */
export interface LegalAcceptanceReceipt {
  documentType: LegalDocumentType
  legalAcceptanceId: string
  version: string
}

/** The document type, or the refusal for a missing one or one this platform does not record. */
export function readDocumentType(documentType: string | null | undefined): LegalDocumentType {
  const value = documentType?.trim()
  if (!value) {
    throw argumentRequired('documentType')
  }
  if (!isOneOf(LEGAL_DOCUMENT_TYPES, value)) {
    throw apiError('LEGAL_DOCUMENT_UNKNOWN')
  }
  return value
}
