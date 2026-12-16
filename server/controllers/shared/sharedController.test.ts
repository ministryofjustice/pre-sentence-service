import { Request, Response } from 'express'

import SharedController from './sharedController'
import ReportService from '../../services/reportService'
import PreSentenceToDeliusService from '../../services/preSentenceToDeliusService'
import type { DefendantDetails as DefendantDetailsApiResponse } from '../../@types/preSentenceToDelius'
import { mockedReportData } from '../../services/__mocks__/reportService'
import validateUUID from '../../utils/reportValidation'
import logger from '../../../logger'

jest.mock('../../services/reportService')
jest.mock('../../utils/reportValidation')
jest.mock('../../../logger', () => ({
  __esModule: true,
  default: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}))

const mockedLogger = logger as jest.Mocked<typeof logger>

const reportEditCalls = (): unknown[][] => mockedLogger.info.mock.calls.filter(call => call[1] === 'PSR report edit')

describe('Route Handlers - Shared Controller', () => {
  const validateUUIDMock = validateUUID as jest.MockedFunction<(uuid: string) => boolean>
  const sourcesOfInformation = [
    {
      isCustom: false,
      key: 'cps_summary',
      value: 'CPS summary',
    },
  ]
  const mockedReportService = {
    getSourcesOfInformation: jest.fn().mockResolvedValue(sourcesOfInformation),
    addCustomSourceOfInformation: jest.fn().mockResolvedValue(undefined),
    removeCustomSourceOfInformation: jest.fn().mockResolvedValue(undefined),
    getReportById: jest.fn().mockResolvedValue(mockedReportData),
    updateReport: jest.fn().mockResolvedValue(mockedReportData),
    updateFieldValues: jest.fn().mockResolvedValue(mockedReportData),
    persistPartialFieldValues: jest.fn().mockResolvedValue({ persisted: [], dropped: [] }),
  } as unknown as ReportService

  const mockApiDefendantDetails: DefendantDetailsApiResponse = {
    crn: 'X123456',
    eventNumber: 12345,
    name: { forename: 'Jane', middleName: '', surname: 'Doe' },
    dateOfBirth: '1990-01-01',
    mainAddress: { postcode: 'SW1A 1AA' },
  }

  const mockPreSentenceToDeliusService = {
    getDefendantDetails: jest.fn().mockResolvedValue(mockApiDefendantDetails),
    getOffences: jest.fn(),
  } as unknown as jest.Mocked<PreSentenceToDeliusService>

  let handler: SharedController
  let req: Request<{ reportId: string }>
  let res: Response

  beforeAll(() => {
    handler = new SharedController(mockedReportService, mockPreSentenceToDeliusService)
  })

  afterAll(() => {
    jest.resetAllMocks()
  })

  beforeEach(() => {
    req = {
      params: {
        reportId: '123',
      },
      body: {},
      session: {},
      path: '',
      query: {},
    } as unknown as Request<{ reportId: string }>
    res = {
      render: jest.fn(),
      redirect: jest.fn(),
      locals: {
        user: {
          username: 'testuser',
        },
      },
    } as unknown as Response

    validateUUIDMock.mockReturnValue(true)
  })

  describe('values', () => {
    it('should declare path as string', async () => {
      expect(typeof handler.path).toEqual('string')
      expect(handler.path.length).toEqual(0)
    })

    it('should declare default templateValues', async () => {
      expect(typeof handler.templateValues).toBe('object')
      expect(typeof handler.templateValues.preSentenceType).toEqual('string')
      expect(handler.templateValues.preSentenceType.length).toEqual(0)
    })

    it('should declare empty template path', async () => {
      expect(typeof handler.templatePath).toBe('string')
      expect(handler.templatePath.length).toBe(0)
    })

    it('should declare empty redirect path', async () => {
      expect(typeof handler.redirectPath).toBe('string')
      expect(handler.redirectPath.length).toBe(0)
    })
  })

  describe('GET', () => {
    it('should render view', async () => {
      await handler.get(req, res)
      const { reportId } = req.params
      expect(res.render).toHaveBeenCalledWith(
        `${handler.path}/${handler.templatePath}`,
        expect.objectContaining({
          reportId,
        })
      )
    })

    it('should derive section statuses from API defendant details and saved page answers', async () => {
      mockedReportService.getReportById = jest.fn().mockResolvedValue({
        ...mockedReportData,
        pages: [
          {
            name: 'offence-analysis',
            questions: [
              { id: 0, value: 'offencesUnderConsideration', answer: 'Some analysis' },
              { id: 1, value: 'offencesPattern', answer: 'Previous offending analysis' },
            ],
          },
        ],
      })

      await handler.get(req, res)

      expect(res.render).toHaveBeenCalledWith(
        `${handler.path}/${handler.templatePath}`,
        expect.objectContaining({
          data: expect.objectContaining({
            name: 'Jane Doe',
            offencesUnderConsideration: 'Some analysis',
            sectionStatuses: expect.objectContaining({
              defendantDetails: expect.objectContaining({
                status: 'Completed',
                name: true,
                dateOfBirth: true,
                address: true,
              }),
              offenceAnalysis: expect.objectContaining({
                status: 'Completed',
                offencesUnderConsideration: true,
                offencesPattern: true,
              }),
              riskAnalysis: expect.objectContaining({
                status: 'Incomplete',
              }),
            }),
          }),
        })
      )
    })

    it('marks the defendant details section incomplete when the API call fails', async () => {
      mockPreSentenceToDeliusService.getDefendantDetails.mockRejectedValueOnce(new Error('API down'))
      mockedReportService.getReportById = jest.fn().mockResolvedValue({
        ...mockedReportData,
        pages: [],
      })

      await handler.get(req, res)

      expect(res.render).toHaveBeenCalledWith(
        `${handler.path}/${handler.templatePath}`,
        expect.objectContaining({
          data: expect.objectContaining({
            apiDefendantDetailsAvailable: false,
            sectionStatuses: expect.objectContaining({
              defendantDetails: expect.objectContaining({
                status: 'Incomplete',
                name: false,
                dateOfBirth: false,
                address: false,
              }),
            }),
          }),
        })
      )
    })
  })

  describe('sources-of-information rendering', () => {
    const originalTemplatePath = handler?.templatePath

    beforeEach(() => {
      handler.templatePath = 'sources-of-information'
      mockedReportService.getSourcesOfInformation = jest.fn().mockResolvedValue([
        { isCustom: false, key: 'victim_statement', value: 'Victim statement' },
        { isCustom: true, key: 'witness_notes', value: 'Witness notes' },
        { isCustom: false, key: 'cps_summary', value: 'CPS summary' },
        { isCustom: true, key: 'address_enquiries_custom', value: 'Address checks' },
        { isCustom: false, key: 'interview', value: 'Interview' },
      ])
    })

    afterAll(() => {
      handler.templatePath = originalTemplatePath ?? ''
    })

    it('renders predefined and added sources alphabetically by value, regardless of fetch order', async () => {
      await handler.get(req, res)

      expect(res.render).toHaveBeenCalledWith(
        `${handler.path}/${handler.templatePath}`,
        expect.objectContaining({
          sourcesOfInformation: [
            expect.objectContaining({ key: 'cps_summary' }),
            expect.objectContaining({ key: 'interview' }),
            expect.objectContaining({ key: 'victim_statement' }),
          ],
          addedSourcesOfInformation: [
            expect.objectContaining({ key: 'address_enquiries_custom' }),
            expect.objectContaining({ key: 'witness_notes' }),
          ],
        })
      )
    })
  })

  describe('POST', () => {
    describe('audit logging', () => {
      let originalModel: typeof handler.model
      let originalTemplatePath: string
      beforeEach(() => {
        originalModel = handler.model
        originalTemplatePath = handler.templatePath
        mockedLogger.info.mockClear()
        handler.templatePath = 'offence-analysis'
      })
      afterEach(() => {
        handler.model = originalModel
        handler.templatePath = originalTemplatePath
      })

      it('logs one manual save event after a successful save', async () => {
        handler.model = {
          safeParse: jest.fn().mockReturnValue({ success: true, data: {} }),
        } as never
        req.body = { offencesUnderConsideration: 'analysis' }

        await handler.post(req, res)

        expect(reportEditCalls()).toHaveLength(1)
        expect(mockedLogger.info).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'Report edit',
            outcome: 'Success',
            psrId: '123',
            pageTitle: 'offence-analysis',
          }),
          'PSR report edit'
        )
      })

      it('logs a manual save event when navigating via side-nav redirectPath', async () => {
        handler.model = {
          safeParse: jest.fn().mockReturnValue({
            success: false,
            error: { issues: [{ path: ['someField'], code: 'custom', message: 'Required' }] },
          }),
        } as never
        req.query = { redirectPath: 'risk-analysis' }

        await handler.post(req, res)

        expect(reportEditCalls()).toHaveLength(1)
      })

      it('logs a manual save event when validation fails and fields are persisted', async () => {
        handler.model = {
          safeParse: jest.fn().mockReturnValue({
            success: false,
            error: { issues: [{ path: ['offencesPattern'], code: 'custom', message: 'Cross-field' }] },
          }),
        } as never
        ;(mockedReportService.persistPartialFieldValues as jest.Mock).mockResolvedValueOnce({
          persisted: ['offencesUnderConsideration'],
          dropped: [],
        })
        req.body = { offencesUnderConsideration: 'valid', offencesPattern: '' }

        await handler.post(req, res)

        expect(reportEditCalls()).toHaveLength(1)
        expect(mockedLogger.info).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'Report edit',
            responseMessage: 'Persisted partial fields after validation failure',
            persisted: ['offencesUnderConsideration'],
            dropped: [],
          }),
          'PSR report edit'
        )
      })
    })

    it('should redirect to the correct view', async () => {
      await handler.post(req, res)
      expect(res.redirect).toHaveBeenCalledWith(`/${handler.path}/${req.params.reportId}/${handler.redirectPath}`)
    })

    it('should allow redirecting to another page even when the current page is incomplete', async () => {
      handler.model = {
        safeParse: jest.fn().mockReturnValue({
          success: false,
          error: {
            issues: [
              {
                path: ['someField'],
                message: 'Complete this field',
              },
            ],
          },
        }),
      } as never

      req.query = {
        redirectPath: 'risk-analysis',
      }

      await handler.post(req, res)

      expect(mockedReportService.updateReport).toHaveBeenCalled()
      expect(res.redirect).toHaveBeenCalledWith(`/${handler.path}/${req.params.reportId}/risk-analysis`)
    })

    describe('persist-on-invalid', () => {
      const setInvalidModel = (issues: Array<{ path: (string | number)[]; code: string; message: string }>) => {
        handler.model = {
          safeParse: jest.fn().mockReturnValue({
            success: false,
            error: { issues },
          }),
        } as never
      }

      const originalTemplatePath = handler?.templatePath
      beforeEach(() => {
        ;(mockedReportService.persistPartialFieldValues as jest.Mock).mockClear()
        ;(mockedReportService.persistPartialFieldValues as jest.Mock).mockResolvedValue({
          persisted: [],
          dropped: [],
        })
        handler.templatePath = 'offence-analysis'
      })
      afterAll(() => {
        handler.templatePath = originalTemplatePath ?? ''
      })

      it('persists valid fields when validation fails on a cross-field rule', async () => {
        setInvalidModel([{ path: ['offencesPattern'], code: 'custom', message: 'Cross-field rule' }])
        req.body = {
          offencesUnderConsideration: 'valid analysis',
          offencesPattern: '',
        }

        await handler.post(req, res)

        expect(mockedReportService.persistPartialFieldValues).toHaveBeenCalledWith(
          '123',
          expect.objectContaining({ offencesUnderConsideration: 'valid analysis' }),
          'offence-analysis',
          []
        )
        expect(res.render).toHaveBeenCalled()
      })

      it('drops fields that have structural issues (too_big, invalid_type)', async () => {
        setInvalidModel([
          { path: ['offencesUnderConsideration'], code: 'too_big', message: 'Too long' },
          { path: ['offencesPattern'], code: 'custom', message: 'Cross-field' },
        ])
        req.body = {
          offencesUnderConsideration: 'a'.repeat(20_000),
          offencesPattern: 'short text',
        }

        await handler.post(req, res)

        const dropArg = (mockedReportService.persistPartialFieldValues as jest.Mock).mock.calls[0][3]
        expect(dropArg).toContain('offencesUnderConsideration')
        expect(dropArg).not.toContain('offencesPattern')
      })

      it('passes the controller-known pageName, not anything else', async () => {
        handler.templatePath = 'sentencing-proposal'
        setInvalidModel([{ path: ['proposedSentence'], code: 'too_small', message: 'Required' }])
        req.body = { proposedSentence: '', proposedSentenceRationale: 'rationale' }

        await handler.post(req, res)

        expect(mockedReportService.persistPartialFieldValues).toHaveBeenCalledWith(
          '123',
          expect.any(Object),
          'sentencing-proposal',
          expect.any(Array)
        )
      })
    })
  })
})
