import { RequestHandler, Router } from 'express'

import asyncMiddleware from '../../middleware/asyncMiddleware'
import lockedReportMiddleware from '../../middleware/lockedReportMiddleware'
import BaseController from '../../controllers/psr/baseController'
import LandingPageController from '../../controllers/psr/landingPageController'

import ReportService from '../../services/reportService'
import PreSentenceToDeliusService from '../../services/preSentenceToDeliusService'
import EventService from '../../services/eventService'
import DefendantDetailsController from '../../controllers/psr/defendant-details-controller'
import OffenceAnalysisController from '../../controllers/psr/offence-analysis-controller'
import EditOffencesController from '../../controllers/psr/edit-offences-controller'
import RiskAnalysisController from '../../controllers/psr/risk-analysis-controller'
import DefendantBehaviourController from '../../controllers/psr/defendant-behaviour-controller'
import SentencingProposalController from '../../controllers/psr/sentencing-proposal-controller'
import PreviewReportController from '../../controllers/psr/preview-report-controller'
import SourcesOfInformationController from '../../controllers/psr/sources-of-information-controller'
import SignYourReportController from '../../controllers/psr/sign-your-report-controller'
import PdfController from '../../controllers/pdf/pdfController'
import PublishReportController from '../../controllers/psr/publish-report-controller'
import AutosaveController from '../../controllers/psr/autosave-controller'
import LockedReportController from '../../controllers/psr/locked-report-controller'
import DeletedReportController from '../../controllers/psr/deleted-report-controller'
import EditCompletedReportController from '../../controllers/psr/edit-completed-report-controller'

export default function Index(
  reportService: ReportService,
  preSentenceToDeliusService?: PreSentenceToDeliusService,
  eventService?: EventService
): Router {
  const router = Router()
  const routePrefix = (path: string) => `/${new BaseController(reportService).path}${path}`
  const lockGuard = lockedReportMiddleware(reportService)

  type ReportParams = { reportId: string }

  const get = (path: string, handler: RequestHandler<ReportParams>) =>
    router.get<ReportParams>(routePrefix(path), lockGuard, asyncMiddleware(handler))

  const post = (path: string, handler: RequestHandler<ReportParams>) =>
    router.post<ReportParams>(routePrefix(path), lockGuard, asyncMiddleware(handler))

  get('/:reportId', (req, res) => {
    return new LandingPageController(reportService, preSentenceToDeliusService).get(req, res)
  })

  get('/:reportId/defendant-details', (req, res) => {
    return new DefendantDetailsController(reportService, preSentenceToDeliusService).get(req, res)
  })
  post('/:reportId/defendant-details', (req, res) => {
    return new DefendantDetailsController(reportService, preSentenceToDeliusService).post(req, res)
  })

  get('/:reportId/offence-analysis', (req, res) => {
    return new OffenceAnalysisController(reportService, preSentenceToDeliusService).get(req, res)
  })
  post('/:reportId/offence-analysis', (req, res) => {
    return new OffenceAnalysisController(reportService, preSentenceToDeliusService).post(req, res)
  })

  get('/:reportId/edit-offences', (req, res) => {
    return new EditOffencesController(reportService, preSentenceToDeliusService).get(req, res)
  })
  post('/:reportId/edit-offences', (req, res) => {
    return new EditOffencesController(reportService, preSentenceToDeliusService).post(req, res)
  })

  get('/:reportId/risk-analysis', (req, res) => {
    return new RiskAnalysisController(reportService, preSentenceToDeliusService).get(req, res)
  })
  post('/:reportId/risk-analysis', (req, res) => {
    return new RiskAnalysisController(reportService, preSentenceToDeliusService).post(req, res)
  })

  get('/:reportId/sources-of-information', (req, res) => {
    return new SourcesOfInformationController(reportService, preSentenceToDeliusService).get(req, res)
  })
  post('/:reportId/sources-of-information', (req, res) => {
    return new SourcesOfInformationController(reportService, preSentenceToDeliusService).post(req, res)
  })

  get('/:reportId/defendant-behaviour', (req, res) => {
    return new DefendantBehaviourController(reportService, preSentenceToDeliusService).get(req, res)
  })

  post('/:reportId/defendant-behaviour', (req, res) => {
    return new DefendantBehaviourController(reportService, preSentenceToDeliusService).post(req, res)
  })

  get('/:reportId/sentencing-proposal', (req, res) => {
    return new SentencingProposalController(reportService, preSentenceToDeliusService).get(req, res)
  })
  post('/:reportId/sentencing-proposal', (req, res) => {
    return new SentencingProposalController(reportService, preSentenceToDeliusService).post(req, res)
  })

  get('/:reportId/draft-pdf', (req, res) => {
    return new PdfController(reportService, preSentenceToDeliusService).renderPdf(req, res, true)
  })

  get('/:reportId/pdf', (req, res) => {
    return new PdfController(reportService, preSentenceToDeliusService).renderPdf(req, res, false)
  })

  get('/:reportId/preview-report', (req, res) => {
    return new PreviewReportController(reportService, preSentenceToDeliusService).get(req, res)
  })
  post('/:reportId/preview-report', (req, res) => {
    return new PreviewReportController(reportService, preSentenceToDeliusService).post(req, res)
  })

  get('/:reportId/sign-your-report', (req, res) => {
    return new SignYourReportController(reportService, preSentenceToDeliusService, eventService).get(req, res)
  })
  post('/:reportId/sign-your-report', (req, res) => {
    return new SignYourReportController(reportService, preSentenceToDeliusService, eventService).post(req, res)
  })
  get('/:reportId/publish-report', (req, res) => {
    return new PublishReportController(reportService, preSentenceToDeliusService).get(req, res)
  })
  post('/:reportId/publish-report', (req, res) => {
    return new PublishReportController(reportService).post(req, res)
  })
  post('/:reportId/autosave', (req, res) => {
    return new AutosaveController(reportService, preSentenceToDeliusService).post(req, res)
  })

  router.get<ReportParams>(
    routePrefix('/:reportId/locked'),
    asyncMiddleware((req, res) => new LockedReportController(reportService).get(req, res))
  )
  router.get<ReportParams>(
    routePrefix('/:reportId/deleted'),
    asyncMiddleware((req, res) => new DeletedReportController(reportService).get(req, res))
  )
  router.get<ReportParams>(
    routePrefix('/:reportId/edit-completed'),
    asyncMiddleware((req, res) => new EditCompletedReportController(reportService, eventService).get(req, res))
  )
  router.post<ReportParams>(
    routePrefix('/:reportId/edit-completed'),
    asyncMiddleware((req, res) => new EditCompletedReportController(reportService, eventService).post(req, res))
  )

  return router
}
