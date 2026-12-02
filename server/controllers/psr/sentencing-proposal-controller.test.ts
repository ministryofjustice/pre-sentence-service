import SentencingProposalController from './sentencing-proposal-controller'
import { sentencingProposalModelV2 } from '../../schemas/sentencing-proposal-v2'
import { sentencingProposalModel } from '../../schemas/sentencing-proposal'
import ReportService from '../../services/reportService'

type PageRef = { name: string; schemaVersion?: string | null }
type ErrorForm = { errors: Record<string, string> }

type TestableController = {
  report?: { pages: PageRef[] }
  getViewName: () => string
  getModel(): unknown
  orderErrors<T>(form: T): T
}

const createController = (pages: PageRef[]): TestableController => {
  const reportService = {} as unknown as ReportService
  const controller = new SentencingProposalController(reportService) as unknown as TestableController
  controller.report = { pages }
  return controller
}

const OLD_REPORT: PageRef[] = [{ name: 'sentencing-proposal' }]
const V2_REPORT: PageRef[] = [{ name: 'sentencing-proposal', schemaVersion: '2' }]
const NEW_REPORT: PageRef[] = []

const unorderedErrors = {
  proposedSentenceRationale: 'error 1',
  custodialSentenceImpact: 'error 2',
  proposedSentence: 'error 3',
  custodialSentenceConsideration: 'error 4',
}

const errorKeys = (form: ErrorForm): string[] => Object.keys(form.errors)

describe('SentencingProposalController', () => {
  describe.each([
    ['for an old report that has no shcema version in sentencing page ', OLD_REPORT],
    ['for an old report that has no sentencing page ', NEW_REPORT],
  ])('%s', (_name, report) => {
    it('renders the original template', () => {
      const controller = createController(report)

      expect(controller.getViewName()).toBe('sentencing-proposal')
    })

    it('validate with the original model', () => {
      const controller = createController(report)

      expect(controller.getModel()).toBe(sentencingProposalModel)
    })

    it('leave the error order unchanged', () => {
      const controller = createController(report)
      const form = { errors: unorderedErrors }

      expect(controller.orderErrors(form)).toEqual(form)
      expect(errorKeys(controller.orderErrors(form))).toEqual([
        'proposedSentenceRationale',
        'custodialSentenceImpact',
        'proposedSentence',
        'custodialSentenceConsideration',
      ])
    })
  })
  describe('orderErrors', () => {
    it('keeps the rest of the form unchanged', () => {
      const controller = createController(V2_REPORT)
      const form = {
        isValid: false,
        reportId: '123',
        errors: unorderedErrors,
      }

      const result = controller.orderErrors(form)

      expect(result.isValid).toBe(false)
      expect(result.reportId).toBe('123')
    })

    it('returns a form with no errors', () => {
      const controller = createController(V2_REPORT)
      const form = { isValid: true, errors: {} }

      expect(controller.orderErrors(form)).toEqual(form)
    })

    it('chooses the version from the sentencing proposal page', () => {
      const mixedPages: PageRef[] = [
        { name: 'risk-analysis', schemaVersion: '1' },
        { name: 'sentencing-proposal', schemaVersion: '2' },
      ]
      const controller = createController(mixedPages)

      expect(controller.getViewName()).toBe('sentencing-proposal-v2')
      expect(controller.getModel()).toBe(sentencingProposalModelV2)
    })
  })

  describe('a v2 report', () => {
    it('renders the v2 template', () => {
      const controller = createController(V2_REPORT)

      expect(controller.getViewName()).toBe('sentencing-proposal-v2')
    })

    it('validates with the v2 model', () => {
      const controller = createController(V2_REPORT)

      expect(controller.getModel()).toBe(sentencingProposalModelV2)
    })

    it('orders errors to match the v2 page', () => {
      const controller = createController(V2_REPORT)
      const form = { errors: unorderedErrors }

      const result = controller.orderErrors(form) as ErrorForm

      expect(errorKeys(result)).toEqual([
        'custodialSentenceConsideration',
        'custodialSentenceImpact',
        'proposedSentenceRationale',
        'proposedSentence',
      ])
    })
    it('throws for unknown schema version', () => {
      const controller = createController([{ name: 'sentencing-proposal', schemaVersion: '3' }])
      expect(() => controller.getViewName()).toThrow('No version definition found for version 3')
    })
  })
})
