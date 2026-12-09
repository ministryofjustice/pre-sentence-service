import * as z from 'zod'

export const editOffencesModel = z
  .object({
    mainOffence: z.string().optional(),
    additionalOffences: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.mainOffence || data.mainOffence.trim() === '') {
      ctx.addIssue({
        code: 'custom',
        message: 'You must include a main offence',
        path: ['mainOffence'],
      })
    }
  })
