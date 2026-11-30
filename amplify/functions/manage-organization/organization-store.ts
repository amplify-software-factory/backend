/**
 * The `Organization` table: the only file that names it. Every write is a transaction item for `transact.ts`, so an
 * act and its audit entry land together.
 */
import { GetCommand } from '@aws-sdk/lib-dynamodb'
import type { OnboardingStatus, OnboardingStep, OrganizationStatus } from '../../data/enum-values'
import { buildUpdateCommand } from '../shared/build-update-command'
import { documentClient } from './document-client'
import { env } from './env'
import type { TransactItem } from './transact'

export interface OnboardingProgressRecord {
  completedAt?: string
  furthestStep?: OnboardingStep
  lastSkippedAt?: string
  startedAt?: string
  status: OnboardingStatus
}

export interface SecurityPolicyRecord {
  autoSignOutMinutes?: number | null
  singleSignOnEnabled: boolean
  twoFactorRequired: boolean
}

export interface OrganizationRecord {
  createdAt: string
  dataResidencyRegion?: string | null
  id: string
  logo?: { uri?: string }
  name?: string
  onboardingProgress?: OnboardingProgressRecord
  ownerUserId: string
  securityPolicy?: SecurityPolicyRecord
  status: OrganizationStatus
  updatedAt: string
  websiteUrl?: string | null
}

/** One organization, strongly consistent, or undefined when none exists. */
export async function getOrganization(
  organizationId: string,
): Promise<OrganizationRecord | undefined> {
  const response = await documentClient.send(
    new GetCommand({
      ConsistentRead: true,
      Key: { id: organizationId },
      TableName: env.ORGANIZATION_TABLE_NAME,
    }),
  )
  return response.Item as OrganizationRecord | undefined
}

/** Create a new organization, only if the id is free. */
export function buildOrganizationCreate(record: OrganizationRecord): TransactItem {
  return {
    Put: {
      ConditionExpression: 'attribute_not_exists(id)',
      Item: record,
      TableName: env.ORGANIZATION_TABLE_NAME,
    },
  }
}

/** Hand ownership to another person. Refuses if the owner changed since the caller read the row. */
export function buildOwnershipTransfer(
  organizationId: string,
  fromOwnerId: string,
  toOwnerId: string,
  now: string,
): TransactItem {
  return {
    Update: {
      ConditionExpression: 'attribute_exists(id) AND ownerUserId = :fromOwner',
      ExpressionAttributeNames: { '#ownerUserId': 'ownerUserId', '#updatedAt': 'updatedAt' },
      ExpressionAttributeValues: { ':fromOwner': fromOwnerId, ':now': now, ':toOwner': toOwnerId },
      Key: { id: organizationId },
      TableName: env.ORGANIZATION_TABLE_NAME,
      UpdateExpression: 'SET #ownerUserId = :toOwner, #updatedAt = :now',
    },
  }
}

/** Move the status from `from` to `to`, only if it is still `from`. */
export function buildOrganizationStatusChange(
  organizationId: string,
  from: OrganizationStatus,
  to: OrganizationStatus,
): TransactItem {
  const command = buildUpdateCommand({
    attributes: { status: to },
    condition: { existingStatus: from },
    id: organizationId,
    tableName: env.ORGANIZATION_TABLE_NAME,
  })
  return { Update: command.input as NonNullable<TransactItem['Update']> }
}

/** Set fields on one organization, only while it is `ACTIVE`. */
export function buildOrganizationUpdate(
  organizationId: string,
  attributes: Partial<OrganizationRecord>,
): TransactItem {
  const command = buildUpdateCommand({
    attributes,
    condition: { existingStatus: 'ACTIVE' },
    id: organizationId,
    tableName: env.ORGANIZATION_TABLE_NAME,
  })
  return { Update: command.input as NonNullable<TransactItem['Update']> }
}
