/**
 * `readRoute` picks a Lambda's route from `event.fieldName` at the top level, which is what Amplify sends. The
 * first case is written from the deployed resolver's payload rather than from the SDK's types: `read-field-name.ts`
 * carries the account of how a nested `info.fieldName` passed every test and failed every deployed call.
 */
import { describe, expect, it } from 'vitest'
import { readRoute } from '../read-route'

const routes = {
  manageThing: 'manage',
  updateThing: 'update',
} as const

describe('readRoute', () => {
  it('reads the top-level fieldName Amplify actually sends', () => {
    const event = {
      arguments: { action: 'ARCHIVE' },
      fieldName: 'manageThing',
      identity: { sub: 'user-1' },
      request: { headers: {} },
      source: null,
      typeName: 'Mutation',
    }
    expect(readRoute(event, routes, 'manage-thing')).toEqual({
      fieldName: 'manageThing',
      route: 'manage',
    })
  })

  it('still reads the nested form the SDK type promises', () => {
    expect(readRoute({ info: { fieldName: 'updateThing' } }, routes, 'manage-thing').route).toBe(
      'update',
    )
  })

  it('prefers the top-level field when both are present', () => {
    const event = { fieldName: 'updateThing', info: { fieldName: 'manageThing' } }
    expect(readRoute(event, routes, 'manage-thing').fieldName).toBe('updateThing')
  })

  it('throws, naming the field, when the Lambda has no route for it', () => {
    expect(() => readRoute({ fieldName: 'deleteThing' }, routes, 'manage-thing')).toThrow(
      'manage-thing has no route for deleteThing',
    )
  })

  it('does not route a field name that is an Object.prototype member', () => {
    expect(() => readRoute({ fieldName: 'constructor' }, routes, 'manage-thing')).toThrow(
      'manage-thing has no route for constructor',
    )
  })

  it.each([
    ['no field name at all', {}],
    ['an empty top-level field name', { fieldName: '' }],
    ['an empty nested field name', { info: { fieldName: '' } }],
    ['a non-string field name', { fieldName: 42 }],
    ['null', null],
    ['a string', 'manageThing'],
  ])('throws, naming the Lambda, for %s', (_label, event) => {
    // Thrown rather than defaulted: routing to whichever operation sorts first would run the wrong mutation
    // against a real account.
    expect(() => readRoute(event, routes, 'manage-thing')).toThrow('manage-thing')
  })
})
