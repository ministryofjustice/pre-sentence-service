import { Request, Response } from 'express'
import AutosaveController from './autosave-controller'
import ReportService from '../../services/reportService'
import ReportDetails, { ReportStatus } from '../../repositories/entities/reportDetails'
import logger from '../../../logger'

jest.mock('../../services/reportService')
jest.mock('../../../logger', () => ({
  __esModule: true,
  default: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}))

const mockedLogger = logger as jest.Mocked<typeof logger>

const mockReportDetails: ReportDetails = {
  id: '123',
  personId: 1,
  status: ReportStatus.NOT_STARTED,
  origin: '1',
  reportType: 'short-format',
  pages: [],
  createdAt: new Date('2024-01-01'),
  createdBy: 'testuser',
  lastUpdatedBy: new Date('2024-01-01'),
  isDeleted: false,
  version: 1,
  person: {
    id: 1,
    crn: 'X12345B',
    createdAt: new Date('2024-01-01'),
    createdBy: 'testuser',
    lastUpdatedBy: new Date('2024-01-01'),
    isDeleted: false,
    version: 1,
  },
}

describe('AutosaveController', () => {
  let controller: AutosaveController
  let reportService: ReportService
  let req: Request<{ reportId: string }>
  let res: Response
  let statusJson: jest.Mock
  let status: jest.Mock
  let getReportByIdSpy: jest.SpiedFunction<ReportService['getReportById']>
  let updateReportSpy: jest.SpiedFunction<ReportService['updateReport']>
  let persistPartialFieldValuesSpy: jest.SpiedFunction<ReportService['persistPartialFieldValues']>

  beforeEach(() => {
    jest.clearAllMocks()
    reportService = new ReportService()

    getReportByIdSpy = jest.spyOn(reportService, 'getReportById').mockResolvedValue(mockReportDetails)
    updateReportSpy = jest.spyOn(reportService, 'updateReport').mockResolvedValue(mockReportDetails)
    persistPartialFieldValuesSpy = jest
      .spyOn(reportService, 'persistPartialFieldValues')
      .mockResolvedValue({ persisted: [], dropped: [] })

    controller = new AutosaveController(reportService)

    statusJson = jest.fn()
    status = jest.fn().mockReturnValue({ json: statusJson })

    req = {
      body: {},
      params: { reportId: '123' },
      query: {},
      headers: {},
    } as unknown as Request<{ reportId: string }>

    res = {
      status,
    } as unknown as Response
  })

  it('drops over-limit fields and persists the rest, returning droppedFields in the response', async () => {
    persistPartialFieldValuesSpy.mockResolvedValueOnce({
      persisted: ['otherField'],
      dropped: ['defendantBehaviour'],
    })

    req.body = {
      defendantBehaviour: 'a'.repeat(10001),
      otherField: 'ok',
      pageName: 'psr-defendant-behaviour',
    }

    await controller.post(req, res)

    expect(updateReportSpy).toHaveBeenCalledWith('123', { status: ReportStatus.STARTED }, undefined, 'system')
    expect(persistPartialFieldValuesSpy).toHaveBeenCalledWith('123', req.body, 'psr-defendant-behaviour')
    expect(status).toHaveBeenCalledWith(200)
    expect(statusJson).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, droppedFields: ['defendantBehaviour'] })
    )
    expect(mockedLogger.info).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'Report edit', sectionTitle: 'otherField' }),
      'PSR report edit'
    )
    expect(mockedLogger.error).not.toHaveBeenCalledWith(expect.anything(), 'PSR report edit')
  })

  it('uses form-supplied pageName over referer scraping', async () => {
    req.body = { someField: 'value', pageName: 'offence-analysis' }
    req.headers = { referer: 'http://x/psr/123/risk-analysis' } as Request['headers']

    await controller.post(req, res)

    expect(persistPartialFieldValuesSpy).toHaveBeenCalledWith('123', req.body, 'offence-analysis')
  })

  it('returns 404 when report is missing', async () => {
    getReportByIdSpy.mockResolvedValueOnce(null)
    req.body = { someField: 'value' }

    await controller.post(req, res)

    expect(status).toHaveBeenCalledWith(404)
    expect(statusJson).toHaveBeenCalledWith({ error: 'Report not found' })
    expect(updateReportSpy).not.toHaveBeenCalled()
    expect(persistPartialFieldValuesSpy).not.toHaveBeenCalled()
    expect(mockedLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'Report edit',
        outcome: 'Failure',
        statusCode: 404,
        sectionTitle: 'unknown',
      }),
      'PSR report edit'
    )
  })

  it('uses default pageName when none is provided', async () => {
    req.body = { someField: 'value' }
    req.query = {}
    req.headers = {}

    await controller.post(req, res)

    expect(persistPartialFieldValuesSpy).toHaveBeenCalledWith('123', req.body, 'default')
    expect(status).toHaveBeenCalledWith(200)
    expect(statusJson).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        message: 'Report saved successfully',
      })
    )
  })

  it('falls back to 500 and default error message on unexpected errors', async () => {
    persistPartialFieldValuesSpy.mockRejectedValueOnce(new Error())
    req.body = { someField: 'someValue', otherField: 'x' }

    await controller.post(req, res)

    expect(status).toHaveBeenCalledWith(500)
    expect(statusJson).toHaveBeenCalledWith({ error: 'Failed to save report' })
    expect(mockedLogger.error).toHaveBeenCalledTimes(2)
    expect(mockedLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'Report edit',
        outcome: 'Failure',
        statusCode: 500,
        sectionTitle: 'autosave',
        responseMessage: 'Unexpected server error',
      }),
      'PSR report edit'
    )
  })

  it('uses query pageName when body pageName is not provided', async () => {
    req.body = { someField: 'value' }
    req.query = { pageName: 'risk-analysis' }

    await controller.post(req, res)

    expect(persistPartialFieldValuesSpy).toHaveBeenCalledWith('123', req.body, 'risk-analysis')
  })

  it('maps referer defendant-details to psr-defendant-details', async () => {
    req.body = { someField: 'value' }
    req.headers = { referer: 'http://x/psr/123/defendant-details' } as Request['headers']

    await controller.post(req, res)

    expect(persistPartialFieldValuesSpy).toHaveBeenCalledWith('123', req.body, 'psr-defendant-details')
  })

  it('maps referer defendant-behaviour to psr-defendant-behaviour', async () => {
    req.body = { someField: 'value' }
    req.headers = { referer: 'http://x/psr/123/defendant-behaviour' } as Request['headers']

    await controller.post(req, res)

    expect(persistPartialFieldValuesSpy).toHaveBeenCalledWith('123', req.body, 'psr-defendant-behaviour')
  })

  it('unions custom source keys into sourcesOfInformation before persisting', async () => {
    jest.spyOn(reportService, 'getSourcesOfInformation').mockResolvedValue([
      { key: 'cps_summary', value: 'CPS summary', isCustom: false },
      { key: 'interview', value: 'Interview', isCustom: false },
      { key: 'dwp', value: 'DWP', isCustom: true },
    ])

    req.body = { sourcesOfInformation: ['cps_summary', 'dwp'], pageName: 'sources-of-information' }

    await controller.post(req, res)

    expect(persistPartialFieldValuesSpy).toHaveBeenCalledWith(
      '123',
      expect.objectContaining({ sourcesOfInformation: ['cps_summary', 'dwp'] }),
      'sources-of-information'
    )
  })

  it('restores custom source keys stripped from a sourcesOfInformation autosave', async () => {
    jest.spyOn(reportService, 'getSourcesOfInformation').mockResolvedValue([
      { key: 'cps_summary', value: 'CPS summary', isCustom: false },
      { key: 'dwp', value: 'DWP', isCustom: true },
    ])

    req.body = { sourcesOfInformation: 'cps_summary', pageName: 'sources-of-information' }

    await controller.post(req, res)

    expect(persistPartialFieldValuesSpy).toHaveBeenCalledWith(
      '123',
      expect.objectContaining({ sourcesOfInformation: ['cps_summary', 'dwp'] }),
      'sources-of-information'
    )
  })

  it('does not look up sources when the body has no sourcesOfInformation field', async () => {
    const getSourcesSpy = jest.spyOn(reportService, 'getSourcesOfInformation')

    req.body = { someField: 'value', pageName: 'offence-analysis' }

    await controller.post(req, res)

    expect(getSourcesSpy).not.toHaveBeenCalled()
  })

  it('calls updateReport with empty object when report is already STARTED', async () => {
    getReportByIdSpy.mockResolvedValueOnce({
      ...mockReportDetails,
      status: ReportStatus.STARTED,
    })

    req.body = { someField: 'value', pageName: 'offence-analysis' }

    await controller.post(req, res)

    expect(updateReportSpy).toHaveBeenCalledWith('123', {})
    expect(persistPartialFieldValuesSpy).toHaveBeenCalledWith('123', req.body, 'offence-analysis')
    expect(status).toHaveBeenCalledWith(200)
  })

  it('passes the session username when promoting NOT_STARTED to STARTED', async () => {
    getReportByIdSpy.mockResolvedValueOnce({
      ...mockReportDetails,
      status: ReportStatus.NOT_STARTED,
    })
    res = {
      status,
      locals: { user: { username: 'user1' } },
    } as unknown as Response

    req.body = { someField: 'value', pageName: 'offence-analysis' }

    await controller.post(req, res)

    expect(updateReportSpy).toHaveBeenCalledWith('123', { status: ReportStatus.STARTED }, undefined, 'user1')
  })

  describe('audit logging', () => {
    it('does not write a report edit event for a routine autosave', async () => {
      persistPartialFieldValuesSpy.mockResolvedValueOnce({ persisted: ['someField'], dropped: [] })
      req.body = { someField: 'value', pageName: 'offence-analysis' }

      await controller.post(req, res)

      expect(mockedLogger.info).not.toHaveBeenCalledWith(expect.anything(), 'PSR report edit')
    })

    it('logs one report edit event for a sign-out save that persisted fields', async () => {
      persistPartialFieldValuesSpy.mockResolvedValueOnce({ persisted: ['a', 'b'], dropped: [] })
      req.body = { a: '1', b: '2', pageName: 'offence-analysis', saveReason: 'sign-out' }

      await controller.post(req, res)

      expect(mockedLogger.info).toHaveBeenCalledTimes(1)
      expect(mockedLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'Report edit',
          outcome: 'Success',
          psrId: '123',
          pageTitle: 'offence-analysis',
          sectionTitle: 'sign-out',
          responseMessage: 'Report saved on exit',
        }),
        'PSR report edit'
      )
    })

    it('logs a report edit event for a page-leave save', async () => {
      persistPartialFieldValuesSpy.mockResolvedValueOnce({ persisted: ['a'], dropped: [] })
      req.body = { a: '1', pageName: 'offence-analysis', saveReason: 'page-leave' }

      await controller.post(req, res)

      expect(mockedLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({ sectionTitle: 'page-leave' }),
        'PSR report edit'
      )
    })

    it('does not log an exit save when no fields were persisted', async () => {
      req.body = { a: '1', pageName: 'offence-analysis', saveReason: 'sign-out' }

      await controller.post(req, res)

      expect(mockedLogger.info).not.toHaveBeenCalledWith(expect.anything(), 'PSR report edit')
    })

    it('strips saveReason so it is never persisted as a field', async () => {
      req.body = { a: '1', pageName: 'offence-analysis', saveReason: 'sign-out' }

      await controller.post(req, res)

      const persistedBody = persistPartialFieldValuesSpy.mock.calls[0][1]
      expect(persistedBody).not.toHaveProperty('saveReason')
      expect(persistedBody).toHaveProperty('a', '1')
    })

    it('ignores an unrecognised saveReason', async () => {
      persistPartialFieldValuesSpy.mockResolvedValueOnce({ persisted: ['a'], dropped: [] })
      req.body = { a: '1', pageName: 'offence-analysis', saveReason: 'something-else' }

      await controller.post(req, res)

      expect(mockedLogger.info).not.toHaveBeenCalledWith(expect.anything(), 'PSR report edit')
      expect(persistPartialFieldValuesSpy.mock.calls[0][1]).not.toHaveProperty('saveReason')
    })
  })
})
