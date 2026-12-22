import { Request, Response } from 'express'
import BaseController from './baseController'
import { ReportStatus } from '../../repositories/entities/reportDetails'
import { normalizeSourcesToArray } from '../../schemas/sources-of-information'
import logger from '../../../logger'
import {
  auditResponseMessage,
  classifyError,
  extractEnvironment,
  getAuditUserId,
  LogEvent,
  logReportEditEvent,
} from '../../utils/logging'
import { ensureError } from '../../utils/errorHandling'

export default class AutosaveController extends BaseController {
  public post = async (req: Request<{ reportId: string }>, res: Response): Promise<void> => {
    const reportId = req.params.reportId
    const username = (res.locals?.user?.username as string | undefined) || 'system'
    const auditUserId = getAuditUserId(req)
    let pageName = 'default'

    try {
      const report = await this.reportService.getReportById(reportId)

      if (!report) {
        logReportEditEvent(req, reportId, pageName, 404, 'Report not found', auditUserId, 'unknown')
        res.status(404).json({ error: 'Report not found' })
        return
      }

      if (report.status === ReportStatus.NOT_STARTED) {
        await this.reportService.updateReport(reportId, { status: ReportStatus.STARTED }, undefined, username)
      } else {
        await this.reportService.updateReport(reportId, {})
      }

      const firstString = (value: string | string[] | undefined): string | undefined =>
        Array.isArray(value) ? value[0] : value

      const bodyPageNameRaw = req.body.pageName as string | string[] | undefined
      const queryPageNameRaw = req.query.pageName as string | string[] | undefined
      const refererRaw = req.headers.referer

      const bodyPageName = firstString(bodyPageNameRaw)
      const queryPageName = firstString(queryPageNameRaw)
      const referer = firstString(refererRaw)

      pageName = bodyPageName || queryPageName || ''

      if (!pageName && referer) {
        const urlMatch = referer.match(/\/psr\/[^/]+\/([^/?]+)/)
        if (urlMatch) {
          const urlPageName = urlMatch[1]
          if (urlPageName === 'defendant-details' || urlPageName === 'defendant-behaviour') {
            pageName = `psr-${urlPageName}`
          } else {
            pageName = urlPageName
          }
        }
      }

      if (!pageName) {
        pageName = 'default'
      }

      const saveReason = firstString(req.body.saveReason as string | string[] | undefined)
      delete req.body.saveReason
      const exitSaveReason = saveReason === 'sign-out' || saveReason === 'page-leave' ? saveReason : undefined

      if (req.body.sourcesOfInformation !== undefined) {
        const sources = await this.reportService.getSourcesOfInformation(reportId)
        const customSourceKeys = sources.filter(s => s.isCustom).map(s => s.key)
        const selectedSourceKeys = normalizeSourcesToArray(req.body.sourcesOfInformation)
        req.body.sourcesOfInformation = [...new Set([...selectedSourceKeys, ...customSourceKeys])]
      }

      const result = await this.reportService.persistPartialFieldValues(reportId, req.body, pageName)

      if (exitSaveReason && result.persisted.length > 0) {
        logReportEditEvent(req, reportId, pageName, 200, 'Report saved on exit', auditUserId, exitSaveReason)
      }

      res.status(200).json({
        success: true,
        message: 'Report saved successfully',
        ...(result.dropped.length > 0 ? { droppedFields: result.dropped } : {}),
      })
    } catch (e) {
      const error = ensureError(e)
      const errorType = classifyError(error)
      const environment = extractEnvironment()

      logger.error(
        {
          event: LogEvent.RequestFailed,
          page: 'autosave',
          reportId: req.params.reportId,
          statusCode: error.status || 500,
          environment,
          errorType,
          errorName: error.name,
        },
        'Autosave operation failed'
      )

      logReportEditEvent(
        req,
        reportId,
        pageName,
        error.status || 500,
        auditResponseMessage(error.status || 500, error),
        auditUserId,
        'autosave'
      )

      res.status(error.status || 500).json({ error: error.message || 'Failed to save report' })
    }
  }
}
