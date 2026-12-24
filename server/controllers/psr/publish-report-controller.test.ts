import { Request, Response } from 'express'
import PublishReportController from './publish-report-controller'
import ReportService from '../../services/reportService'
import { ReportStatus } from '../../repositories/entities/reportDetails'

describe('PublishReportController', () => {
  it('redirects incomplete reports to the preview page', async () => {
    const reportService = {
      getReportById: jest.fn().mockResolvedValue({
        id: 'r1',
        status: ReportStatus.STARTED,
      }),
    } as unknown as ReportService
    const req = {
      params: { reportId: 'r1' },
    } as unknown as Request<{ reportId: string }>
    const res = {
      redirect: jest.fn(),
      render: jest.fn(),
    } as unknown as Response

    await new PublishReportController(reportService).get(req, res)

    expect(res.redirect).toHaveBeenCalledWith('/psr/r1/preview-report')
    expect(res.render).not.toHaveBeenCalled()
  })
})
