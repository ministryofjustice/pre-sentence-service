import { Request, Response } from 'express'

import SignYourReportController from './sign-your-report-controller'
import ReportService from '../../services/reportService'
import EventService from '../../services/eventService'
import PreSentenceToDeliusService from '../../services/preSentenceToDeliusService'
import type { DefendantDetails as DefendantDetailsApiResponse } from '../../@types/preSentenceToDelius'
import { mockedReportData } from '../../services/__mocks__/reportService'
import config from '../../config'

jest.mock('../../config', () => ({
  __esModule: true,
  default: {
    domain: 'https://example.test',
    features: {
      unlockedSigning: false,
    },
  },
}))

describe('SignYourReportController', () => {
  let controller: SignYourReportController
  let reportService: ReportService
  let eventService: EventService
  let preSentenceToDeliusService: jest.Mocked<PreSentenceToDeliusService>
  let req: Request<{ reportId: string }>
  let res: Response

  const mockApiDefendantDetails: DefendantDetailsApiResponse = {
    crn: 'X123456',
    eventNumber: 12345,
    name: { forename: 'Jane', middleName: '', surname: 'Doe' },
    dateOfBirth: '1990-01-01',
    mainAddress: {
      postcode: 'SW1A 1AA',
    },
  }

  const completePages = [
    {
      name: 'offence-analysis',
      questions: [
        { id: 0, value: 'offencesUnderConsideration', answer: 'Analysis' },
        { id: 1, value: 'offencesPattern', answer: 'Previous offending analysis' },
      ],
    },
    {
      name: 'psr-defendant-behaviour',
      questions: [{ id: 0, value: 'defendantBehaviour', answer: 'Assessment' }],
    },
    {
      name: 'risk-analysis',
      questions: [
        { id: 0, value: 'riskToChildren', answer: 'low' },
        { id: 1, value: 'riskToPublic', answer: 'low' },
        { id: 2, value: 'riskToKnownAdults', answer: 'low' },
        { id: 3, value: 'riskToStaff', answer: 'low' },
        { id: 4, value: 'riskToPrisoners', answer: 'low' },
        { id: 5, value: 'riskPredictors', answer: 'Predictors' },
        { id: 6, value: 'riskAndHarmFactors', answer: 'Factors' },
      ],
    },
    {
      name: 'sentencing-proposal',
      questions: [
        { id: 0, value: 'proposedSentence', answer: 'Sentence' },
        { id: 1, value: 'proposedSentenceRationale', answer: 'Rationale' },
        { id: 2, value: 'alternativeSentencingOptions', answer: 'Alternatives' },
        { id: 3, value: 'custodialSentenceConsideration', answer: 'not-threshold' },
      ],
    },
    {
      name: 'sources-of-information',
      questions: [{ id: 0, value: 'sourcesOfInformation', answer: 'cps_summary' }],
    },
  ]

  beforeEach(() => {
    eventService = {
      sendReportEvent: jest.fn().mockResolvedValue({ MessageId: 'test-message-id' }),
    } as unknown as EventService

    reportService = {
      getReportById: jest.fn(),
      getSourcesOfInformation: jest
        .fn()
        .mockResolvedValue([{ key: 'cps_summary', value: 'CPS summary', isCustom: false }]),
      updateReport: jest.fn().mockResolvedValue(mockedReportData),
      updateFieldValues: jest.fn().mockResolvedValue(mockedReportData),
      persistPartialFieldValues: jest.fn().mockResolvedValue({ persisted: [], dropped: [] }),
      submitReport: jest.fn().mockResolvedValue(mockedReportData),
      hasReportBeenSigned: jest.fn().mockResolvedValue(false),
    } as unknown as ReportService

    preSentenceToDeliusService = {
      getDefendantDetails: jest.fn().mockResolvedValue(mockApiDefendantDetails),
      getOffences: jest.fn(),
    } as unknown as jest.Mocked<PreSentenceToDeliusService>

    controller = new SignYourReportController(reportService, preSentenceToDeliusService, eventService)

    req = {
      params: { reportId: '123' },
      path: '/psr/123/sign-your-report',
      session: {},
      body: {
        signReportName: 'Officer Name',
        professionalStatus: 'registered probation officer',
      },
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
  })

  it('does not allow final submission when review sections are incomplete', async () => {
    ;(reportService.getReportById as jest.Mock).mockResolvedValue({
      ...mockedReportData,
      pages: [],
    })

    await controller.post(req, res)

    expect(res.render).toHaveBeenCalledWith(
      'psr/sign-your-report',
      expect.objectContaining({
        reportId: '123',
        data: expect.objectContaining({
          reviewProgressBlocked: true,
        }),
        formValidation: expect.objectContaining({
          errors: expect.objectContaining({
            reviewProgress: 'Complete all sections in Review your progress before signing and locking this report',
          }),
        }),
      })
    )
    expect(res.redirect).not.toHaveBeenCalled()
  })

  it('blocks submission when the Pre-Sentence to Delius API is unavailable', async () => {
    preSentenceToDeliusService.getDefendantDetails.mockRejectedValue(new Error('API down'))
    ;(reportService.getReportById as jest.Mock).mockResolvedValue({
      ...mockedReportData,
      pages: completePages,
    })

    await controller.post(req, res)

    expect(res.render).toHaveBeenCalledWith(
      'psr/sign-your-report',
      expect.objectContaining({
        data: expect.objectContaining({
          reviewProgressBlocked: true,
        }),
      })
    )
    expect(res.redirect).not.toHaveBeenCalled()
  })

  it('allows final submission when all review sections are complete', async () => {
    ;(reportService.getReportById as jest.Mock).mockResolvedValue({
      ...mockedReportData,
      pages: completePages,
    })

    await controller.post(req, res)

    expect(res.redirect).toHaveBeenCalledWith('/psr/123/publish-report')
  })

  it('does not submit the report when professional status is not selected', async () => {
    req.body = { signReportName: 'Officer Name' }
    ;(reportService.getReportById as jest.Mock).mockResolvedValue({
      ...mockedReportData,
      pages: completePages,
    })

    await controller.post(req, res)

    expect(reportService.submitReport).not.toHaveBeenCalled()
    expect(eventService.sendReportEvent).not.toHaveBeenCalled()
    expect(res.redirect).not.toHaveBeenCalled()
    expect(res.render).toHaveBeenCalledWith(
      'psr/sign-your-report',
      expect.objectContaining({
        formValidation: expect.objectContaining({
          isValid: false,
          errors: expect.objectContaining({
            professionalStatus: 'Select your professional status',
          }),
        }),
      })
    )
  })

  it('passes event metadata to reportService when report is signed and locked', async () => {
    ;(reportService.getReportById as jest.Mock).mockResolvedValue({
      ...mockedReportData,
      id: '123',
      pages: completePages,
      person: {
        ...mockedReportData.person,
        crn: 'X012345',
      },
    })

    await controller.post(req, res)

    expect(reportService.submitReport).toHaveBeenCalledWith(
      '123',
      eventService,
      {
        eventNumber: '123',
        crn: 'X012345',
        username: 'testuser',
        pdfUrl: expect.stringContaining('/api/v1/report/123/pdf'),
      },
      {
        signReportName: 'Officer Name',
        professionalStatus: 'registered probation officer',
      }
    )
    expect(reportService.updateFieldValues).not.toHaveBeenCalledWith(
      '123',
      expect.arrayContaining([
        expect.objectContaining({ questionValue: 'signReportName' }),
        expect.objectContaining({ questionValue: 'professionalStatus' }),
      ])
    )
    expect(res.redirect).toHaveBeenCalledWith('/psr/123/publish-report')
  })

  it('re-renders the sign page with a submission error when submitReport fails', async () => {
    ;(reportService.getReportById as jest.Mock).mockResolvedValue({
      ...mockedReportData,
      id: '123',
      pages: completePages,
    })
    ;(reportService.submitReport as jest.Mock).mockRejectedValue(new Error('SNS down'))

    await controller.post(req, res)

    expect(res.render).toHaveBeenCalledWith(
      'psr/sign-your-report',
      expect.objectContaining({
        reportId: '123',
        formValidation: expect.objectContaining({
          isValid: false,
          errors: expect.objectContaining({
            submission: expect.stringContaining("We couldn't submit your report right now"),
          }),
        }),
      })
    )
    expect(res.redirect).not.toHaveBeenCalled()
  })

  describe('data.previouslySigned', () => {
    const getReq = {
      params: { reportId: '123' },
      session: {},
    } as unknown as Request<{ reportId: string }>

    beforeEach(() => {
      ;(reportService.getReportById as jest.Mock).mockResolvedValue({
        ...mockedReportData,
        id: '123',
        pages: completePages,
      })
    })

    it('is not supplied when the flag is off, even if the report has been signed before', async () => {
      ;(config.features as { unlockedSigning: boolean }).unlockedSigning = false
      ;(reportService.hasReportBeenSigned as jest.Mock).mockResolvedValue(true)

      await controller.get(getReq, res)

      expect(reportService.hasReportBeenSigned).not.toHaveBeenCalled()
      expect(res.render).toHaveBeenCalledWith(
        'psr/sign-your-report',
        expect.objectContaining({
          data: expect.not.objectContaining({ previouslySigned: expect.anything() }),
        })
      )
    })

    it('is true (flag on) when history shows a prior COMPLETED', async () => {
      ;(config.features as { unlockedSigning: boolean }).unlockedSigning = true
      ;(reportService.hasReportBeenSigned as jest.Mock).mockResolvedValue(true)

      await controller.get(getReq, res)

      expect(reportService.hasReportBeenSigned).toHaveBeenCalledWith('123')
      expect(res.render).toHaveBeenCalledWith(
        'psr/sign-your-report',
        expect.objectContaining({
          data: expect.objectContaining({ previouslySigned: true }),
        })
      )
    })

    it('is false (flag on) when the report has never been COMPLETED', async () => {
      ;(config.features as { unlockedSigning: boolean }).unlockedSigning = true
      ;(reportService.hasReportBeenSigned as jest.Mock).mockResolvedValue(false)

      await controller.get(getReq, res)

      expect(res.render).toHaveBeenCalledWith(
        'psr/sign-your-report',
        expect.objectContaining({
          data: expect.objectContaining({ previouslySigned: false }),
        })
      )
    })

    afterEach(() => {
      ;(config.features as { unlockedSigning: boolean }).unlockedSigning = false
    })
  })

  describe('data.previouslySigned on POST error renders', () => {
    beforeEach(() => {
      ;(config.features as { unlockedSigning: boolean }).unlockedSigning = true
      ;(reportService.hasReportBeenSigned as jest.Mock).mockResolvedValue(true)
    })

    afterEach(() => {
      ;(config.features as { unlockedSigning: boolean }).unlockedSigning = false
    })

    it('is supplied when review sections are incomplete', async () => {
      ;(reportService.getReportById as jest.Mock).mockResolvedValue({
        ...mockedReportData,
        pages: [],
      })

      await controller.post(req, res)

      expect(res.render).toHaveBeenCalledWith(
        'psr/sign-your-report',
        expect.objectContaining({
          data: expect.objectContaining({ reviewProgressBlocked: true, previouslySigned: true }),
        })
      )
    })

    it('is supplied when form validation fails', async () => {
      req.body = { signReportName: 'Officer Name' }
      ;(reportService.getReportById as jest.Mock).mockResolvedValue({
        ...mockedReportData,
        id: '123',
        pages: completePages,
      })

      await controller.post(req, res)

      expect(res.render).toHaveBeenCalledWith(
        'psr/sign-your-report',
        expect.objectContaining({
          formValidation: expect.objectContaining({ isValid: false }),
          data: expect.objectContaining({ previouslySigned: true }),
        })
      )
    })

    it('is supplied when submitReport fails', async () => {
      ;(reportService.getReportById as jest.Mock).mockResolvedValue({
        ...mockedReportData,
        id: '123',
        pages: completePages,
      })
      ;(reportService.submitReport as jest.Mock).mockRejectedValue(new Error('SNS down'))

      await controller.post(req, res)

      expect(res.render).toHaveBeenCalledWith(
        'psr/sign-your-report',
        expect.objectContaining({
          formValidation: expect.objectContaining({
            errors: expect.objectContaining({ submission: expect.any(String) }),
          }),
          data: expect.objectContaining({ previouslySigned: true }),
        })
      )
    })

    it('is not supplied on error renders when the flag is off', async () => {
      ;(config.features as { unlockedSigning: boolean }).unlockedSigning = false
      ;(reportService.getReportById as jest.Mock).mockResolvedValue({
        ...mockedReportData,
        pages: [],
      })

      await controller.post(req, res)

      expect(reportService.hasReportBeenSigned).not.toHaveBeenCalled()
      expect(res.render).toHaveBeenCalledWith(
        'psr/sign-your-report',
        expect.objectContaining({
          data: expect.not.objectContaining({ previouslySigned: expect.anything() }),
        })
      )
    })
  })

  describe('error copy for incomplete review progress', () => {
    beforeEach(() => {
      ;(reportService.getReportById as jest.Mock).mockResolvedValue({
        ...mockedReportData,
        pages: [],
      })
    })

    afterEach(() => {
      ;(config.features as { unlockedSigning: boolean }).unlockedSigning = false
    })

    it('reads "before signing and locking this report" when the flag is off', async () => {
      ;(config.features as { unlockedSigning: boolean }).unlockedSigning = false

      await controller.post(req, res)

      expect(res.render).toHaveBeenCalledWith(
        'psr/sign-your-report',
        expect.objectContaining({
          formValidation: expect.objectContaining({
            errors: expect.objectContaining({
              reviewProgress: 'Complete all sections in Review your progress before signing and locking this report',
            }),
          }),
        })
      )
    })

    it('drops "and locking" when the flag is on', async () => {
      ;(config.features as { unlockedSigning: boolean }).unlockedSigning = true

      await controller.post(req, res)

      expect(res.render).toHaveBeenCalledWith(
        'psr/sign-your-report',
        expect.objectContaining({
          formValidation: expect.objectContaining({
            errors: expect.objectContaining({
              reviewProgress: 'Complete all sections in Review your progress before signing this report',
            }),
          }),
        })
      )
    })
  })
})
