import BaseController from './baseController'
import { Request, Response } from 'express'
import { ensureStoredOffences } from '../../utils/offenceSnapshot'
import { editOffencesModel } from '../../schemas/edit-offences'
import { validateForm } from '../../utils/formValidation'
import { ReportOffence, ReportOffences } from '../../@types/reportOffences'
import { formatOffenceDate } from '../../utils/apiDataTransformers'
import logger from '../../../logger'

interface EditOffencesViewModel {
  mainOffence: string
  additionalOffences: string
}

const toOffenceLine = (offence: ReportOffence): string =>
  offence.date ? `${offence.description} - ${formatOffenceDate(offence.date)}` : offence.description

const toEditOffencesViewModel = (offences: ReportOffences): EditOffencesViewModel => ({
  mainOffence: toOffenceLine(offences.mainOffence),
  additionalOffences: (offences.additionalOffences ?? []).map(toOffenceLine).join('\n'),
})

const bodyField = (body: Record<string, unknown>, field: string): string => {
  const value = body[field]
  return typeof value === 'string' ? value : ''
}

const buildEditOffencesFromBody = (body: Record<string, unknown>): EditOffencesViewModel => ({
  mainOffence: bodyField(body, 'mainOffence'),
  additionalOffences: bodyField(body, 'additionalOffences'),
})

const buildReportOffencesFromBody = (body: Record<string, unknown>): ReportOffences => ({
  mainOffence: { description: bodyField(body, 'mainOffence').trim() },
  additionalOffences: bodyField(body, 'additionalOffences')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line !== '')
    .map(description => ({ description })),
})

export default class EditOffencesController extends BaseController {
  override templatePath = 'edit-offences'

  override redirectPath = 'offence-analysis'

  override model = editOffencesModel

  protected override async beforeRender(req: Request<{ reportId: string }>, _res: Response): Promise<void> {
    const reportId = req.params.reportId

    if (reportId && this.report) {
      const offences = await ensureStoredOffences(this.report, this.reportService, this.preSentenceToDeliusService)

      if (offences) {
        this.data = {
          ...this.data,
          editOffences: toEditOffencesViewModel(offences),
          offencesAvailable: true,
        }
      } else {
        this.data = {
          ...this.data,
          offencesAvailable: false,
        }
      }
    }
  }

  public override async post(req: Request<{ reportId: string }>, res: Response): Promise<void> {
    const reportId = req.params.reportId

    const report = await this.reportService.getReportById(reportId)
    if (!report) {
      res.redirect(`/${this.path}/${reportId}/not-found`)
      return
    }
    this.report = report

    const validatedForm = validateForm(req.body, this.model)

    let saveError = false
    if (validatedForm.isValid) {
      const offences = buildReportOffencesFromBody(req.body)
      try {
        await this.reportService.updateReportOffences(reportId, offences)
        res.redirect(`/${this.path}/${reportId}/${this.redirectPath}`)
        return
      } catch (error) {
        logger.warn({ reportId, error }, 'Failed to save edited offences')
        saveError = true
      }
    }

    await this.fetchDefendantDetails(reportId)

    this.renderTemplate(res, {
      ...this.templateValues,
      reportId,
      data: {
        ...this.report,
        ...this.data,
        editOffences: buildEditOffencesFromBody(req.body),
        offencesAvailable: true,
        saveError,
      },
      formValidation: {
        isValid: validatedForm.isValid,
        errors: validatedForm.errors,
      },
    })
  }
}
