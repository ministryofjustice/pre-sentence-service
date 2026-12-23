import { Request, Response } from 'express'
import { ReportStatus } from '../../repositories/entities/reportDetails'
import BaseController from './baseController'
import config from '../../config'

export default class PublishReportController extends BaseController {
  override templatePath = 'publish-report'

  override redirectPath = 'psr-start'

  override defaultTemplateData = {
    commonPlatformUrl: config.links.commonPlatformUrl,
    digitalCaseSystemUrl: config.links.digitalCaseSystemUrl,
    ndeliusUrl: config.links.ndeliusUrl,
  }

  protected override async redirectOnGet(req: Request<{ reportId: string }>, res: Response): Promise<boolean> {
    if (this.report.status !== ReportStatus.COMPLETED) {
      res.redirect(`/${this.path}/${req.params.reportId}/preview-report`)
      return true
    }

    return false
  }
}
