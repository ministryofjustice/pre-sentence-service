import { schemaVersionOf, pageVersion, initialVersionedPage } from './pageSchemaVersion'

describe('pageSchemaVersion', () => {
  describe('schemaVersionOf', () => {
    it('treats a missing version as 1', () => {
      expect(schemaVersionOf({})).toBe('1')
    })
    it('treats null version as 1', () => {
      expect(schemaVersionOf({ schemaVersion: null })).toBe('1')
    })
    it('returns the stored version', () => {
      expect(schemaVersionOf({ schemaVersion: '2' })).toBe('2')
    })
  })
})

describe('pageVersion', () => {
  it('returns 1 for an existing page with no version', () => {
    expect(pageVersion([{ name: 'sentencing-proposal' }], 'sentencing-proposal')).toBe('1')
  })
  it('returns 2 for an existing page with a stored version', () => {
    expect(pageVersion([{ name: 'sentencing-proposal', schemaVersion: '2' }], 'sentencing-proposal')).toBe('2')
  })
  it('returns 1 when no page is present', () => {
    expect(pageVersion([], 'sentencing-proposal')).toBe('1')
    expect(pageVersion(undefined, 'sentencing-proposal')).toBe('1')
  })
})

describe('initialVersionedPage', () => {
  it('creates the sentencing proposal page at version 2', () => {
    expect(initialVersionedPage()).toEqual([
      {
        name: 'sentencing-proposal',
        schemaVersion: '2',
        questions: [],
      },
    ])
  })
})
