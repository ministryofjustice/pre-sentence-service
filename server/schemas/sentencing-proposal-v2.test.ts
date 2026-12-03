import { LONG_TEXT_MAX, PROPOSED_SENTENCE_MAX } from '../utils/validation'
import {
  isProposedSentenceComplete,
  isProposedSentenceRationaleComplete,
  isSentenceImpactComplete,
  sentencingProposalModelV2,
} from './sentencing-proposal-v2'

const validBase = {
  proposedSentence: 'Community order',
  proposedSentenceRationale: 'Rationale',
  custodialSentenceConsideration: 'not-threshold',
  custodialSentenceImpact: '',
}

const errorsFor = (data: Record<string, unknown>): Record<string, string> => {
  const result = sentencingProposalModelV2.safeParse(data)
  if (result.success) return {}
  return Object.fromEntries(result.error.issues.map(i => [String(i.path[0]), i.message]))
}

describe('sentencingProposalModelV2', () => {
  it('accepts valid data', () => {
    expect(errorsFor(validBase)).toEqual({})
  })

  describe('required fields', () => {
    it.each([
      ['proposedSentence', 'Enter the proposed sentence'],
      ['proposedSentenceRationale', 'Explain your rationale for the proposed sentence'],
      ['custodialSentenceConsideration', 'Select whether a custodial sentence is being considered or not'],
    ])('requires %s', (field, expectedMessage) => {
      const data = { ...validBase, [field]: '' }
      expect(errorsFor(data)).toEqual({ [field]: expectedMessage })
    })
  })
  describe('proposed sentence length', () => {
    it('accepts a proposed sentence at the 4,000 character limit', () => {
      const errors = errorsFor({ ...validBase, proposedSentence: 'a'.repeat(PROPOSED_SENTENCE_MAX) })
      expect(errors.proposedSentence).toBeUndefined()
    })
    it('rejects a proposed sentence over the 4,000 character limit', () => {
      const errors = errorsFor({ ...validBase, proposedSentence: 'a'.repeat(PROPOSED_SENTENCE_MAX + 1) })
      expect(errors.proposedSentence).toBe('Proposed sentence must be 4,000 characters or less')
    })
  })
  describe('custodial sentence impact', () => {
    it('accepts the impact when a custodial sentence is possible it is filled in', () => {
      const errors = errorsFor({
        ...validBase,
        custodialSentenceConsideration: 'possible',
        custodialSentenceImpact: 'The sentence would affect the defendant and their dependants.',
      })

      expect(errors.custodialSentenceImpact).toBeUndefined()
    })

    it('does not require the impact when a custodial sentence is not possible', () => {
      const errors = errorsFor({
        ...validBase,
        custodialSentenceConsideration: 'not-threshold',
        custodialSentenceImpact: '',
      })

      expect(errors.custodialSentenceImpact).toBeUndefined()
    })

    it('does not validate impact length when a custodial sentence is not possible', () => {
      const errors = errorsFor({
        ...validBase,
        custodialSentenceConsideration: 'not-threshold',
        custodialSentenceImpact: 'a'.repeat(LONG_TEXT_MAX + 1),
      })

      expect(errors.custodialSentenceImpact).toBeUndefined()
    })

    it('rejects impact over 20,000 characters when a custodial sentence is possible', () => {
      const errors = errorsFor({
        ...validBase,
        custodialSentenceConsideration: 'possible',
        custodialSentenceImpact: 'a'.repeat(LONG_TEXT_MAX + 1),
      })

      expect(errors.custodialSentenceImpact).toBe('Impact of a custodial sentence must be 20,000 characters or less')
    })

    it('does not keep an alternative sentence optional value', () => {
      const result = sentencingProposalModelV2.safeParse({
        ...validBase,
        alternativeSentencingOptions: 'Alternative option',
      })

      expect(result.success).toBe(true)
    })

    it('treat an impact of only spaces as missing', () => {
      const errors = errorsFor({
        ...validBase,
        custodialSentenceConsideration: 'possible',
        custodialSentenceImpact: '   ',
      })

      expect(errors.custodialSentenceImpact).toBe('Explain the impact of a custodial sentence')
    })

    it('requires the impact when a custodial sentence is possible', () => {
      const errors = errorsFor({
        ...validBase,
        custodialSentenceConsideration: 'possible',
        custodialSentenceImpact: '',
      })

      expect(errors.custodialSentenceImpact).toBe('Explain the impact of a custodial sentence')
    })
  })
  describe('sentencing proposal v2 completion helpers', () => {
    describe('isProposedSentenceComplete', () => {
      it('is true when the proposed sentence is filled in', () => {
        expect(isProposedSentenceComplete(validBase)).toBe(true)
      })

      it('is false when the proposed sentence is not filled in', () => {
        expect(isProposedSentenceComplete({ ...validBase, proposedSentence: '' })).toBe(false)
      })
    })

    describe('isProposedSentenceRationaleComplete', () => {
      it('is true when the rationale is filled in', () => {
        expect(isProposedSentenceRationaleComplete(validBase)).toBe(true)
      })

      it('is false when the rationale is not filled in', () => {
        expect(isProposedSentenceRationaleComplete({ ...validBase, proposedSentenceRationale: '' })).toBe(false)
      })
    })

    describe('isSentenceImpactComplete', () => {
      it('is true when custodial sentence is not possible', () => {
        expect(
          isSentenceImpactComplete({
            ...validBase,
            custodialSentenceConsideration: 'not-threshold',
            custodialSentenceImpact: '',
          })
        ).toBe(true)
      })

      it('is true when custodial sentence is possible and the impact is completed', () => {
        expect(
          isSentenceImpactComplete({
            ...validBase,
            custodialSentenceConsideration: 'possible',
            custodialSentenceImpact: 'The sentence will affect the defendant and dependants.',
          })
        ).toBe(true)
      })

      it('is false when custodial sentence is possible and the impact is empty', () => {
        expect(
          isSentenceImpactComplete({
            ...validBase,
            custodialSentenceConsideration: 'possible',
            custodialSentenceImpact: '',
          })
        ).toBe(false)
      })

      it('is false when custodial sentence is not answered', () => {
        expect(
          isSentenceImpactComplete({
            ...validBase,
            custodialSentenceConsideration: '',
          })
        ).toBe(false)
      })

      it('is false when the impact is missing even if the other fields are not answered', () => {
        expect(
          isSentenceImpactComplete({
            proposedSentence: '',
            proposedSentenceRationale: '',
            custodialSentenceConsideration: 'possible',
            custodialSentenceImpact: '',
          })
        ).toBe(false)
      })
    })
  })
})
