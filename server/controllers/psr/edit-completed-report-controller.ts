import BaseController from './baseController'
import { Request, Response } from 'express'
import ReportService from '../../services/reportService'
import EventService from '../../services/eventService'
import ReportDetails, { ReportStatus } from '../../repositories/entities/reportDetails'
import config from '../../config'
import logger from '../../../logger'
import { ensureError } from '../../utils/errorHandling'
import { classifyError } from '../../utils/logging'

export default class EditCompletedReportController extends BaseController {
  override templatePath = 'edit-completed'

  constructor(
    reportService: ReportService,
    private readonly eventService?: EventService
  ) {
    super(reportService)
  }

  get = async (req: Request<{ reportId: string }>, res: Response): Promise<void> => {
    const { reportId } = req.params
    const report = await this.reportService.getReportByIdIncludingDeleted(reportId)

    if (config.features.unlockedSigning && report && !report.isDeleted && report.status === ReportStatus.COMPLETED) {
      const { signedBy, signedAt } = this.getSigningDetails(report)
      res.render('psr/edit-completed', { reportId, signedBy, signedAt })
      return
    }

    res.redirect(`/psr/${reportId}`)
  }

  post = async (req: Request<{ reportId: string }>, res: Response): Promise<void> => {
    const { reportId } = req.params

    if (!config.features.unlockedSigning) {
      res.redirect(`/psr/${reportId}`)
      return
    }

    const username = (res.locals?.user?.username as string | undefined) || 'system'
    const report = await this.reportService.getReportById(reportId)

    if (!report) {
      logger.warn('Report not found when reopening completed report', { reportId })
      res.redirect(`/psr/${reportId}/not-found`)
      return
    }

    if (!this.eventService) {
      logger.error('Domain event service not available, cannot reopen report', { reportId })
      this.renderReopenFailure(res, reportId, report)
      return
    }

    try {
      await this.reportService.reopenReport(reportId, this.eventService, {
        eventNumber: report.id,
        crn: report.person.crn,
        username,
        pdfUrl: `${config.domain}/api/v1/report/${report.id}/pdf`,
      })
    } catch (error) {
      const err = ensureError(error)
      const errorType = classifyError(err)

      logger.warn(
        {
          reportId,
          errorName: err.name,
          errorType,
        },
        'Failed to reopen completed report'
      )

      const updatedReport = await this.reportService.getReportById(reportId)

      if (!updatedReport || updatedReport.isDeleted) {
        res.status(404).render('pages/error', {
          message: 'This report could not be found.',
          status: 404,
          stack: null,
        })
      } else if (updatedReport.status !== ReportStatus.COMPLETED) {
        res.status(409).render('pages/error', {
          message: 'Cannot be reopened in its current state.',
          status: 409,
          stack: null,
        })
      } else {
        this.renderReopenFailure(res, reportId, updatedReport)
      }

      return
    }

    res.redirect(`/psr/${reportId}/defendant-details`)
  }

  private getSigningDetails(report: ReportDetails) {
    const page = report.pages?.find(page => page.name === 'sign-your-report')
    return {
      signedBy: page?.questions.find(question => question.value === 'signReportName')?.answer,
      signedAt: report.submittedAt,
    }
  }

  private renderReopenFailure = (res: Response, reportId: string, report: ReportDetails): void => {
    const values = {
      ...this.templateValues,
      reportId,
      ...this.getSigningDetails(report),
      formValidation: {
        isValid: false,
        errors: {
          reopen:
            "We couldn't reopen your report right now. Please wait a moment and try again. If this keeps happening, contact support.",
        },
      },
    }

    this.renderTemplate(res, values)
  }
}
