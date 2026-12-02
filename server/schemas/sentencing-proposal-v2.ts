import * as z from 'zod'
import { PROPOSED_SENTENCE_MAX, longText } from '../utils/validation'

export const sentencingProposalModelV2 = z
  .object({
    custodialSentenceConsideration: z.preprocess(
      val => val ?? '',
      z.enum(['possible', 'not-threshold'], {
        message: 'Select whether a custodial sentence is being considered or not',
      })
    ),
    proposedSentenceRationale: longText({
      label: 'Rationale for the proposed sentence',
      requiredMessage: 'Explain your rationale for the proposed sentence',
    }),
    custodialSentenceImpact: longText({ label: 'Impact of a custodial sentence' }),
    proposedSentence: longText({
      label: 'Proposed sentence',
      requiredMessage: 'Enter the proposed sentence',
      max: PROPOSED_SENTENCE_MAX,
    }),
  })
  .superRefine((data, ctx) => {
    if (data.custodialSentenceConsideration === 'possible') {
      if (!data.custodialSentenceImpact || data.custodialSentenceImpact.trim() === '') {
        ctx.addIssue({
          code: 'custom',
          message: 'Explain the impact of a custodial sentence',
          path: ['custodialSentenceImpact'],
        })
      }
    }
  })

export const sentencingErrorOrderV2 = [
  'custodialSentenceConsideration',
  'custodialSentenceImpact',
  'proposedSentenceRationale',
  'proposedSentence',
]

const issuesFor = (data: Record<string, unknown>): string[] => {
  const result = sentencingProposalModelV2.safeParse({
    proposedSentence: (data.proposedSentence as string | undefined) ?? '',
    proposedSentenceRationale:
      (data.proposedSentenceRationale as string | undefined) ??
      (data.rationaleForProposedSentence as string | undefined) ??
      '',
    custodialSentenceConsideration: (data.custodialSentenceConsideration as string | undefined) ?? '',
    custodialSentenceImpact: data.custodialSentenceImpact as string | undefined,
  })
  if (result.success) return []
  return result.error.issues.map(i => String(i.path[0])).filter(Boolean)
}

export const isProposedSentenceComplete = (data: Record<string, unknown>): boolean =>
  !issuesFor(data).includes('proposedSentence')

export const isProposedSentenceRationaleComplete = (data: Record<string, unknown>): boolean =>
  !issuesFor(data).includes('proposedSentenceRationale')

export const isSentenceImpactComplete = (data: Record<string, unknown>): boolean => {
  const issues = issuesFor(data)
  return !issues.includes('custodialSentenceConsideration') && !issues.includes('custodialSentenceImpact')
}
