import { Request, Response } from 'express'
import createError from 'http-errors'
import EditCompletedReportController from './edit-completed-report-controller'
import ReportService from '../../services/reportService'
import EventService from '../../services/eventService'
import { ReportStatus } from '../../repositories/entities/reportDetails'
import config from '../../config'
import logger from '../../../logger'

jest.mock('../../../logger', () => ({
  __esModule: true,
  default: {
    info: jest.fn(),
    warn: jest.fn(),
  },
}))

type ReportRequest = Request<{ reportId: string }>

const makeReq = (reportId = 'r1'): ReportRequest =>
  ({
    params: { reportId },
  }) as unknown as ReportRequest

const makeRes = (username?: string): Response =>
  ({
    render: jest.fn(),
    redirect: jest.fn(),
    locals: username ? { user: { username } } : {},
  }) as unknown as Response

const makeCompletedReport = () => ({
  id: 'r1',
  status: ReportStatus.COMPLETED,
  submittedAt: new Date('2026-10-28T14:02:00Z'),
  pages: [
    {
      name: 'sign-your-report',
      questions: [{ id: 1, value: 'signReportName', answer: 'Jane Smith' }],
    },
  ],
  person: { crn: 'X123456' },
})

describe('EditCompletedReportController', () => {
  let reportService: jest.Mocked<ReportService>
  let eventService: jest.Mocked<EventService>
  let originalFlag: boolean

  beforeEach(() => {
    reportService = {
      getReportById: jest.fn().mockResolvedValue(makeCompletedReport()),
      getReportByIdIncludingDeleted: jest.fn(),
      reopenReport: jest.fn(),
    } as unknown as jest.Mocked<ReportService>
    eventService = {
      sendReportEvent: jest.fn(),
    } as unknown as jest.Mocked<EventService>
    originalFlag = config.features.unlockedSigning
    config.features.unlockedSigning = true
  })

  afterEach(() => {
    config.features.unlockedSigning = originalFlag
  })

  describe('get', () => {
    it('renders psr/edit-completed with reportId, signedBy and signedAt for a COMPLETED report when the flag is on', async () => {
      const submittedAt = new Date('2026-10-28T14:02:00Z')
      reportService.getReportByIdIncludingDeleted.mockResolvedValue({
        id: 'r1',
        isDeleted: false,
        status: ReportStatus.COMPLETED,
        submittedAt,
        pages: [
          {
            name: 'sign-your-report',
            questions: [
              { id: 1, value: 'signReportName', answer: 'Jane Smith' },
              { id: 2, value: 'professionalStatus', answer: 'registered probation officer' },
            ],
          },
        ],
      } as never)
      const res = makeRes()

      await new EditCompletedReportController(reportService).get(makeReq('r1'), res)

      expect(res.render).toHaveBeenCalledWith('psr/edit-completed', {
        reportId: 'r1',
        signedBy: 'Jane Smith',
        signedAt: submittedAt,
      })
      expect(res.redirect).not.toHaveBeenCalled()
    })

    it('redirects to /psr/:reportId when the flag is off', async () => {
      config.features.unlockedSigning = false
      reportService.getReportByIdIncludingDeleted.mockResolvedValue({
        id: 'r1',
        isDeleted: false,
        status: ReportStatus.COMPLETED,
        submittedAt: new Date(),
        pages: [],
      } as never)
      const res = makeRes()

      await new EditCompletedReportController(reportService).get(makeReq('r1'), res)

      expect(res.redirect).toHaveBeenCalledWith('/psr/r1')
      expect(res.render).not.toHaveBeenCalled()
    })

    it.each([
      ['in-progress', { id: 'r1', isDeleted: false, status: ReportStatus.STARTED }],
      ['locked', { id: 'r1', isDeleted: false, status: ReportStatus.LOCKED }],
      ['deleted', { id: 'r1', isDeleted: true, status: ReportStatus.COMPLETED }],
      ['unknown', null],
    ])('redirects to /psr/:reportId for a %s report', async (_label, report) => {
      reportService.getReportByIdIncludingDeleted.mockResolvedValue(report as never)
      const res = makeRes()

      await new EditCompletedReportController(reportService).get(makeReq('r1'), res)

      expect(res.redirect).toHaveBeenCalledWith('/psr/r1')
      expect(res.render).not.toHaveBeenCalled()
    })
  })

  describe('post', () => {
    it.each([
      ['jane.doe', 'jane.doe'],
      [undefined, 'system'],
    ])('reopens the report and redirects using username %s', async (sessionUsername, expectedUsername) => {
      const res = makeRes(sessionUsername)

      await new EditCompletedReportController(reportService, eventService).post(makeReq('r1'), res)

      expect(reportService.reopenReport).toHaveBeenCalledWith('r1', eventService, {
        eventNumber: 'r1',
        crn: 'X123456',
        username: expectedUsername,
        pdfUrl: expect.stringContaining('/api/v1/report/r1/pdf'),
      })
      expect(res.redirect).toHaveBeenCalledWith('/psr/r1/defendant-details')
      expect(res.render).not.toHaveBeenCalled()
    })

    it('does not reopen when unlocked signing is off or the report is missing', async () => {
      const res = makeRes('jane.doe')
      config.features.unlockedSigning = false

      await new EditCompletedReportController(reportService, eventService).post(makeReq('r1'), res)

      expect(reportService.getReportById).not.toHaveBeenCalled()
      expect(reportService.reopenReport).not.toHaveBeenCalled()
      expect(res.redirect).toHaveBeenCalledWith('/psr/r1')

      config.features.unlockedSigning = true
      reportService.getReportById.mockResolvedValue(null)
      const missingRes = makeRes('jane.doe')

      await new EditCompletedReportController(reportService, eventService).post(makeReq('r1'), missingRes)

      expect(reportService.reopenReport).not.toHaveBeenCalled()
      expect(missingRes.redirect).toHaveBeenCalledWith('/psr/r1/not-found')
    })

    it('logs publish failures and renders an error summary while the report remains completed', async () => {
      reportService.reopenReport.mockRejectedValue(createError(503, 'Event service unavailable'))
      const res = makeRes('jane.doe')

      await new EditCompletedReportController(reportService, eventService).post(makeReq('r1'), res)

      expect(logger.warn).toHaveBeenCalledWith(
        {
          reportId: 'r1',
          errorName: 'ServiceUnavailableError',
          errorType: 'server_error',
        },
        'Failed to reopen completed report'
      )
      expect(res.render).toHaveBeenCalledWith(
        'psr/edit-completed',
        expect.objectContaining({
          reportId: 'r1',
          formValidation: expect.objectContaining({
            errors: {
              reopen: expect.stringContaining("We couldn't reopen your report right now"),
            },
          }),
        })
      )
      expect(res.redirect).not.toHaveBeenCalled()
    })

    it.each([
      [null, 404, 'This report could not be found.'],
      [{ id: 'r1', isDeleted: true, status: ReportStatus.COMPLETED }, 404, 'This report could not be found.'],
      [{ id: 'r1', isDeleted: false, status: ReportStatus.STARTED }, 409, 'Cannot be reopened in its current state.'],
    ])(
      'returns the correct error when the report state changes during reopening',
      async (updatedReport, status, message) => {
        reportService.reopenReport.mockRejectedValue(new Error('Concurrent change'))
        reportService.getReportById.mockResolvedValueOnce(makeCompletedReport() as never)
        reportService.getReportById.mockResolvedValueOnce(updatedReport as never)
        const res = makeRes('jane.doe') as Response & { status: jest.Mock }
        res.status = jest.fn().mockReturnValue(res)

        await new EditCompletedReportController(reportService, eventService).post(makeReq('r1'), res)

        expect(res.status).toHaveBeenCalledWith(status)
        expect(res.render).toHaveBeenCalledWith('pages/error', {
          message,
          status,
          stack: null,
        })
      }
    )
  })
})
