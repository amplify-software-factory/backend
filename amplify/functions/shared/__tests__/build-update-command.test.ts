import { describe, expect, it } from 'vitest'
import { buildUpdateCommand } from '../build-update-command'

describe('buildUpdateCommand', () => {
  it("uses the caller's updatedAt once instead of adding a second one", () => {
    const { input } = buildUpdateCommand({
      attributes: { status: 'INVITED', updatedAt: '2026-01-01T00:00:00.000Z' },
      condition: 'EXISTS',
      id: 'row-1',
      tableName: 'Table',
    })
    expect(input.UpdateExpression).toBe('SET #updatedAt = :updatedAt, #status = :status')
    expect(input.ExpressionAttributeValues?.[':updatedAt']).toBe('2026-01-01T00:00:00.000Z')
  })

  it('stamps updatedAt itself when the caller gives none', () => {
    const { input } = buildUpdateCommand({
      attributes: { status: 'ACTIVE' },
      condition: { existingStatus: 'INVITED' },
      id: 'row-1',
      tableName: 'Table',
    })
    expect(input.UpdateExpression).toBe('SET #updatedAt = :updatedAt, #status = :status')
    expect(typeof input.ExpressionAttributeValues?.[':updatedAt']).toBe('string')
  })
})
