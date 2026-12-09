import { Request, Response } from 'express'
import EditOffencesController from './edit-offences-controller'
import ReportService from '../../services/reportService'
import PreSentenceToDeliusService from '../../services/preSentenceToDeliusService'
import { ReportOffences } from '../../@types/reportOffences'
import * as offenceSnapshot from '../../utils/offenceSnapshot'

jest.mock('../../services/reportService')
jest.mock('../../services/preSentenceToDeliusService')
jest.mock('../../../logger')
jest.mock('../../utils/offenceSnapshot')

describe('EditOffencesController', () => {
  let controller: EditOffencesController
  let mockReportService: jest.Mocked<ReportService>
  let mockPreSentenceToDeliusService: jest.Mocked<PreSentenceToDeliusService>
  let mockRequest: Partial<Request>
  let mockResponse: Partial<Response>
  let mockEnsureStoredOffences: jest.MockedFunction<typeof offenceSnapshot.ensureStoredOffences>

  const storedOffences: ReportOffences = {
    mainOffence: { description: 'Criminal damage to property', code: '03001', date: '2024-04-12' },
    additionalOffences: [
      { description: 'Assault on emergency worker', code: '02004', date: '2024-04-12' },
      { description: 'Possession of class A drugs', code: '06001', date: '2024-04-13' },
    ],
  }

  const mockReport = {
    id: 'report-123',
    personId: 1,
    origin: '12345',
    reportType: 'PSR',
    status: 'NOT_STARTED',
    pages: [],
    createdAt: new Date(),
    createdBy: 'test-user',
    lastUpdatedBy: new Date(),
    isDeleted: false,
    offences: storedOffences,
    person: {
      id: 1,
      crn: 'X123456',
      createdAt: new Date(),
      createdBy: 'test-user',
      lastUpdatedBy: new Date(),
      isDeleted: false,
    },
  }

  beforeEach(() => {
    jest.clearAllMocks()

    mockReportService = new ReportService() as jest.Mocked<ReportService>
    mockPreSentenceToDeliusService = {
      getDefendantDetails: jest.fn(),
      getOffences: jest.fn(),
    } as unknown as jest.Mocked<PreSentenceToDeliusService>

    mockEnsureStoredOffences = offenceSnapshot.ensureStoredOffences as jest.MockedFunction<
      typeof offenceSnapshot.ensureStoredOffences
    >

    mockRequest = {
      params: { reportId: 'report-123' },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      session: {} as any,
      path: '/psr/report-123/edit-offences',
      query: {},
      body: {},
    } as Partial<Request>

    mockResponse = {
      render: jest.fn(),
      redirect: jest.fn(),
      locals: {},
    } as Partial<Response>

    mockReportService.getReportById = jest.fn().mockResolvedValue(mockReport)
    mockReportService.updateReportOffences = jest.fn().mockResolvedValue(mockReport)

    controller = new EditOffencesController(mockReportService, mockPreSentenceToDeliusService)
  })

  describe('GET', () => {
    it('renders psr/edit-offences with combined "description - date" lines built from stored offences', async () => {
      mockEnsureStoredOffences.mockResolvedValue(storedOffences)

      await controller.get(mockRequest as Request<{ reportId: string }>, mockResponse as Response)

      expect(mockEnsureStoredOffences).toHaveBeenCalledWith(
        mockReport,
        mockReportService,
        mockPreSentenceToDeliusService
      )
      expect(mockResponse.render).toHaveBeenCalledWith(
        'psr/edit-offences',
        expect.objectContaining({
          data: expect.objectContaining({
            editOffences: {
              mainOffence: 'Criminal damage to property - 12/04/2024',
              additionalOffences: 'Assault on emergency worker - 12/04/2024\nPossession of class A drugs - 13/04/2024',
            },
            offencesAvailable: true,
          }),
        })
      )
    })

    it('omits the date suffix for offences without a date', async () => {
      mockEnsureStoredOffences.mockResolvedValue({
        mainOffence: { description: 'Criminal damage to property' },
        additionalOffences: [{ description: 'Common assault' }],
      })

      await controller.get(mockRequest as Request<{ reportId: string }>, mockResponse as Response)

      expect(mockResponse.render).toHaveBeenCalledWith(
        'psr/edit-offences',
        expect.objectContaining({
          data: expect.objectContaining({
            editOffences: {
              mainOffence: 'Criminal damage to property',
              additionalOffences: 'Common assault',
            },
          }),
        })
      )
    })

    it('snapshots offences via ensureStoredOffences when not already stored', async () => {
      mockEnsureStoredOffences.mockResolvedValue(storedOffences)

      await controller.get(mockRequest as Request<{ reportId: string }>, mockResponse as Response)

      expect(mockEnsureStoredOffences).toHaveBeenCalledTimes(1)
    })

    it('renders without editOffences and with offencesAvailable false when no snapshot exists and nDelius is down', async () => {
      mockEnsureStoredOffences.mockResolvedValue(null)

      await controller.get(mockRequest as Request<{ reportId: string }>, mockResponse as Response)

      expect(mockResponse.render).toHaveBeenCalledWith(
        'psr/edit-offences',
        expect.objectContaining({
          data: expect.objectContaining({
            offencesAvailable: false,
          }),
        })
      )
      const renderedData = (mockResponse.render as jest.Mock).mock.calls[0][1].data
      expect(renderedData.editOffences).toBeUndefined()
    })
  })

  describe('POST save', () => {
    it('saves each textarea line as an offence description and redirects to offence-analysis', async () => {
      mockRequest.body = {
        mainOffence: 'Criminal damage to property - 12/04/2024',
        additionalOffences: 'Assault on emergency worker - 12/04/2024\nPossession of class A drugs - 13/04/2024',
      }

      await controller.post(mockRequest as Request<{ reportId: string }>, mockResponse as Response)

      expect(mockReportService.updateReportOffences).toHaveBeenCalledWith('report-123', {
        mainOffence: { description: 'Criminal damage to property - 12/04/2024' },
        additionalOffences: [
          { description: 'Assault on emergency worker - 12/04/2024' },
          { description: 'Possession of class A drugs - 13/04/2024' },
        ],
      })
      expect(mockResponse.redirect).toHaveBeenCalledWith('/psr/report-123/offence-analysis')
    })

    it('preserves line order, trims lines and drops blank lines', async () => {
      mockRequest.body = {
        mainOffence: '  Criminal damage to property  ',
        additionalOffences: '\n  Second offence  \n\nFirst offence\n   \n',
      }

      await controller.post(mockRequest as Request<{ reportId: string }>, mockResponse as Response)

      expect(mockReportService.updateReportOffences).toHaveBeenCalledWith('report-123', {
        mainOffence: { description: 'Criminal damage to property' },
        additionalOffences: [{ description: 'Second offence' }, { description: 'First offence' }],
      })
    })

    it('saves an empty additional offences list when the textarea is empty', async () => {
      mockRequest.body = {
        mainOffence: 'Criminal damage to property',
        additionalOffences: '',
      }

      await controller.post(mockRequest as Request<{ reportId: string }>, mockResponse as Response)

      expect(mockReportService.updateReportOffences).toHaveBeenCalledWith('report-123', {
        mainOffence: { description: 'Criminal damage to property' },
        additionalOffences: [],
      })
      expect(mockResponse.redirect).toHaveBeenCalledWith('/psr/report-123/offence-analysis')
    })

    it('handles CRLF line endings from the textarea', async () => {
      mockRequest.body = {
        mainOffence: 'Criminal damage to property',
        additionalOffences: 'First offence\r\nSecond offence',
      }

      await controller.post(mockRequest as Request<{ reportId: string }>, mockResponse as Response)

      expect(mockReportService.updateReportOffences).toHaveBeenCalledWith('report-123', {
        mainOffence: { description: 'Criminal damage to property' },
        additionalOffences: [{ description: 'First offence' }, { description: 'Second offence' }],
      })
    })

    it('re-renders with saveError and the entered values when updateReportOffences fails', async () => {
      mockRequest.body = {
        mainOffence: 'Criminal damage to property',
        additionalOffences: 'First offence',
      }
      mockReportService.updateReportOffences = jest.fn().mockRejectedValue(new Error('db down'))

      await controller.post(mockRequest as Request<{ reportId: string }>, mockResponse as Response)

      expect(mockResponse.redirect).not.toHaveBeenCalled()
      expect(mockResponse.render).toHaveBeenCalledWith(
        'psr/edit-offences',
        expect.objectContaining({
          data: expect.objectContaining({
            saveError: true,
            editOffences: {
              mainOffence: 'Criminal damage to property',
              additionalOffences: 'First offence',
            },
          }),
        })
      )
    })
  })

  describe('POST invalid', () => {
    it('rejects an empty main offence, re-renders with the error and persists nothing', async () => {
      mockRequest.body = {
        mainOffence: '',
        additionalOffences: 'First offence',
      }

      await controller.post(mockRequest as Request<{ reportId: string }>, mockResponse as Response)

      expect(mockReportService.updateReportOffences).not.toHaveBeenCalled()
      expect(mockResponse.redirect).not.toHaveBeenCalled()
      expect(mockResponse.render).toHaveBeenCalledWith(
        'psr/edit-offences',
        expect.objectContaining({
          formValidation: expect.objectContaining({
            isValid: false,
            errors: expect.objectContaining({
              mainOffence: 'You must include a main offence',
            }),
          }),
          data: expect.objectContaining({
            editOffences: {
              mainOffence: '',
              additionalOffences: 'First offence',
            },
          }),
        })
      )
    })

    it('rejects a whitespace-only main offence', async () => {
      mockRequest.body = {
        mainOffence: '   ',
        additionalOffences: '',
      }

      await controller.post(mockRequest as Request<{ reportId: string }>, mockResponse as Response)

      expect(mockReportService.updateReportOffences).not.toHaveBeenCalled()
      expect(mockResponse.render).toHaveBeenCalledWith(
        'psr/edit-offences',
        expect.objectContaining({
          formValidation: expect.objectContaining({
            isValid: false,
            errors: expect.objectContaining({
              mainOffence: 'You must include a main offence',
            }),
          }),
        })
      )
    })
  })
})
