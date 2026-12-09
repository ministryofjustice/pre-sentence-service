import { editOffencesModel } from './edit-offences'

describe('editOffencesModel', () => {
  it('rejects an empty main offence', () => {
    const result = editOffencesModel.safeParse({
      mainOffence: '',
      additionalOffences: 'Theft - 02/01/2024',
    })

    expect(result.success).toBe(false)

    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'custom',
            path: ['mainOffence'],
            message: 'You must include a main offence',
          }),
        ])
      )
    }
  })

  it('rejects a whitespace-only main offence', () => {
    const result = editOffencesModel.safeParse({
      mainOffence: '   ',
      additionalOffences: '',
    })

    expect(result.success).toBe(false)

    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'custom',
            path: ['mainOffence'],
            message: 'You must include a main offence',
          }),
        ])
      )
    }
  })

  it('accepts a non-empty main offence', () => {
    const result = editOffencesModel.safeParse({
      mainOffence: 'Criminal damage to property - 12/04/2024',
      additionalOffences: 'Theft - 02/01/2024\nCommon assault',
    })

    expect(result.success).toBe(true)
  })

  it('accepts a missing additional offences field', () => {
    const result = editOffencesModel.safeParse({
      mainOffence: 'Criminal damage to property',
    })

    expect(result.success).toBe(true)
  })
})
