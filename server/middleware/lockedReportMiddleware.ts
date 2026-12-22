import type { Request, Response, NextFunction, RequestHandler } from 'express'
import ReportService from '../services/reportService'
import { ReportStatus } from '../repositories/entities/reportDetails'
import config from '../config'
import { AuditAction, AuditOutcome, createAuditLogFields, getAuditUserId, logAuditEvent } from '../utils/logging'

const ALLOWED_WHEN_LOCKED = new Set(['publish-report', 'pdf'])

const lastPathSegment = (path: string): string => {
  const trimmed = path.replace(/\/+$/, '')
  const lastSlash = trimmed.lastIndexOf('/')
  return lastSlash === -1 ? trimmed : trimmed.slice(lastSlash + 1)
}

const recordSuccessfulRequest = (req: Request, reportId: string, pageTitle: string, userId: string): void => {
  if (req.method !== 'GET' || pageTitle !== reportId) return

  logAuditEvent(
    createAuditLogFields({
      userId,
      psrId: reportId,
      action: AuditAction.Access,
      outcome: AuditOutcome.Success,
      statusCode: 200,
      responseMessage: 'Report accessed successfully',
    }),
    'PSR report accessed'
  )
}

export default function lockedReportMiddleware(reportService: ReportService): RequestHandler<{ reportId: string }> {
  return (req: Request<{ reportId: string }>, res: Response, next: NextFunction): void => {
    const reportId = req.params.reportId
    if (!reportId) {
      logAuditEvent(
        createAuditLogFields({
          userId: getAuditUserId(req),
          psrId: 'unknown',
          action: AuditAction.Access,
          outcome: AuditOutcome.Failure,
          statusCode: 400,
          responseMessage: 'PSR ID is required',
        }),
        'PSR access attempt failed'
      )
      next()
      return
    }

    const action = lastPathSegment(req.path)
    const userId = getAuditUserId(req)

    reportService
      .getReportByIdIncludingDeleted(reportId)
      .then(report => {
        if (!report) {
          logAuditEvent(
            createAuditLogFields({
              userId,
              psrId: reportId,
              action: AuditAction.Access,
              outcome: AuditOutcome.Failure,
              statusCode: 404,
              responseMessage: 'Report not found',
              pageTitle: action,
            }),
            'PSR access attempt failed'
          )
          next()
          return
        }

        if (report.isDeleted) {
          logAuditEvent(
            createAuditLogFields({
              userId,
              psrId: reportId,
              action: AuditAction.Access,
              outcome: AuditOutcome.Failure,
              statusCode: 302,
              responseMessage: 'Report is deleted; redirected to deleted report page',
              pageTitle: action,
            }),
            'PSR access attempt denied'
          )
          res.redirect(`/psr/${reportId}/deleted`)
          return
        }

        if (report.status === ReportStatus.LOCKED) {
          logAuditEvent(
            createAuditLogFields({
              userId,
              psrId: reportId,
              action: AuditAction.Access,
              outcome: AuditOutcome.Failure,
              statusCode: 302,
              responseMessage: 'Report is locked; redirected to locked report page',
              pageTitle: action,
            }),
            'PSR access attempt denied'
          )
          res.redirect(`/psr/${reportId}/locked`)
          return
        }

        res.locals.report = report

        if (ALLOWED_WHEN_LOCKED.has(action)) {
          recordSuccessfulRequest(req, reportId, action, userId)
          next()
          return
        }

        if (report.submittedAt) {
          const destination = config.features.unlockedSigning
            ? `/psr/${reportId}/edit-completed`
            : `/psr/${reportId}/publish-report`
          logAuditEvent(
            createAuditLogFields({
              userId,
              psrId: reportId,
              action: AuditAction.Access,
              outcome: AuditOutcome.Failure,
              statusCode: 302,
              responseMessage: `Completed report redirected to ${destination}`,
              pageTitle: action,
            }),
            'PSR access attempt redirected'
          )
          res.redirect(destination)
          return
        }

        recordSuccessfulRequest(req, reportId, action, userId)
        next()
      })
      .catch(error => {
        const statusCode =
          typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number'
            ? error.status
            : 500
        logAuditEvent(
          createAuditLogFields({
            userId,
            psrId: reportId,
            action: AuditAction.Access,
            outcome: AuditOutcome.Failure,
            statusCode,
            responseMessage: error instanceof Error ? error.message : 'Failed to access report',
            pageTitle: action,
          }),
          'PSR access attempt failed'
        )
        next(error)
      })
  }
}
