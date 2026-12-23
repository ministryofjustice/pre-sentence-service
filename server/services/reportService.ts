import PersonDetailsService from './personDetailsService'
import ReportDetailsService, { IReportDetails, IReportPage } from './reportDetailsService'
import { ReportOffences } from '../@types/reportOffences'
import SourcesOfInformationService from './sourcesOfInformationService'
import ReportStatusHistoryService, { DELETED_STATUS } from './reportStatusHistoryService'
import { SourceOfInformation } from '../utils/sourcesOfInformationHelpers'
import ReportDetails, { ReportStatus } from '../repositories/entities/reportDetails'
import ReportStatusHistory from '../repositories/entities/reportStatusHistory'
import EventService, { IReportEventData } from './eventService'
import logger from '../../logger'
import { LONG_TEXT_MAX, PROPOSED_SENTENCE_MAX, exceedsMaxPlainTextLength } from '../utils/validation'
import { htmlToPlainText } from '../utils/htmlToPlainText'
import { EntityManager } from 'typeorm'
import createError from 'http-errors'
import config from '../config'
import { dataSource } from '../repositories/db'
import { initialVersionedPage } from '../utils/pageSchemaVersion'
import { ensureError } from '../utils/errorHandling'
import { logStateChangeEvent } from '../utils/logging'

const FIELD_MAX_BY_KEY: Record<string, number> = {
  proposedSentence: PROPOSED_SENTENCE_MAX,
}

const maxForField = (key: string): number => FIELD_MAX_BY_KEY[key] ?? LONG_TEXT_MAX

const RESERVED_BODY_KEYS = new Set(['action', 'pageName', 'CSRFToken', 'reportId', 'source'])

export interface PersistPartialResult {
  persisted: string[]
  dropped: string[]
}

const PUBLISH_MAX_ATTEMPTS = 3
const PUBLISH_BACKOFF_MS = [500, 1500]

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export interface IReport {
  id?: string
  crn: string
}

interface ReportListItem extends ReportDetails {
  displayStatus: string
}

export interface IFieldValue {
  pageName: string
  questionId: number
  questionValue: string
  answer: string
}

export interface IReportSignatureData {
  signReportName: string
  professionalStatus: string
}

export interface SaveSourcesOfInformationInput {
  reportId: string
  selectedSourceKeys: string[]
  sourceToAdd?: string
  sourceToRemove?: string
  username: string
}

export default class ReportService {
  private personDetailsService: PersonDetailsService
  private reportDetailsService: ReportDetailsService
  private sourcesOfInformationService: SourcesOfInformationService
  private reportStatusHistoryService: ReportStatusHistoryService

  constructor() {
    this.personDetailsService = new PersonDetailsService()
    this.reportDetailsService = new ReportDetailsService()
    this.sourcesOfInformationService = new SourcesOfInformationService()
    this.reportStatusHistoryService = new ReportStatusHistoryService()
  }

  public async createReport(reportData: IReport, createdBy: string): Promise<ReportDetails> {
    let person = await this.personDetailsService.getPersonDetailsByCrn(reportData.crn)

    if (!person) {
      person = await this.personDetailsService.createPersonDetails({
        crn: reportData.crn,
        createdBy,
      })
    }

    return dataSource.transaction(async manager => {
      const report = await this.reportDetailsService.createReportDetails(
        {
          personId: person.id!,
          createdBy,
          pages: initialVersionedPage(),
        },
        manager
      )

      await this.reportStatusHistoryService.recordStatusChange(
        {
          reportId: report.id,
          previousStatus: null,
          newStatus: ReportStatus.NOT_STARTED,
          changedBy: createdBy,
        },
        manager
      )

      logStateChangeEvent(report.id, createdBy, null, ReportStatus.NOT_STARTED)

      return report
    })
  }

  public async getReportById(id: string): Promise<ReportDetails | null> {
    return this.reportDetailsService.getReportDetailsById(id)
  }

  public async getReportByIdIncludingDeleted(id: string): Promise<ReportDetails | null> {
    return this.reportDetailsService.getReportDetailsByIdIncludingDeleted(id)
  }

  public async getSourcesOfInformation(reportId: string, manager?: EntityManager): Promise<SourceOfInformation[]> {
    return this.sourcesOfInformationService.getSourcesOfInformation(reportId, manager)
  }

  public async addCustomSourceOfInformation(
    reportId: string,
    value: string,
    createdBy: string,
    manager?: EntityManager
  ): Promise<void> {
    return this.sourcesOfInformationService.addCustomSourceOfInformation(reportId, value, createdBy, manager)
  }

  public async removeCustomSourceOfInformation(reportId: string, key: string, manager?: EntityManager): Promise<void> {
    return this.sourcesOfInformationService.removeCustomSourceOfInformation(reportId, key, manager)
  }

  // Saves the selected sources and any custom-source change together for one report.
  public async saveSourcesOfInformation({
    reportId,
    selectedSourceKeys,
    sourceToAdd,
    sourceToRemove,
    username,
  }: SaveSourcesOfInformationInput): Promise<void> {
    await dataSource.transaction(async manager => {
      const report = await this.reportDetailsService.getReportDetailsById(reportId, manager)

      if (!report) {
        throw new Error(`Report ${reportId} not found when saving sources of information`)
      }

      if (sourceToAdd) {
        await this.addCustomSourceOfInformation(reportId, sourceToAdd, username, manager)
      }

      if (sourceToRemove) {
        await this.removeCustomSourceOfInformation(reportId, sourceToRemove, manager)
      }

      const sources = await this.getSourcesOfInformation(reportId, manager)
      const customSourceKeys = sources.filter(source => source.isCustom).map(source => source.key)

      const fields: IFieldValue[] = [
        {
          pageName: 'sources-of-information',
          questionId: 0,
          questionValue: 'sourcesOfInformation',
          answer: [...new Set([...selectedSourceKeys, ...customSourceKeys])].join(','),
        },
      ]

      if (report.status === ReportStatus.NOT_STARTED) {
        const today = new Date()

        await this.updateReport(reportId, { status: ReportStatus.STARTED }, manager, username)

        fields.push(
          {
            pageName: 'sources-of-information',
            questionId: 1,
            questionValue: 'startDate-day',
            answer: `0${today.getDate()}`.slice(-2),
          },
          {
            pageName: 'sources-of-information',
            questionId: 2,
            questionValue: 'startDate-month',
            answer: `0${today.getMonth() + 1}`.slice(-2),
          },
          {
            pageName: 'sources-of-information',
            questionId: 3,
            questionValue: 'startDate-year',
            answer: String(today.getFullYear()),
          }
        )
      }

      await this.updateFieldValues(reportId, fields, manager)
    })
  }
  public async hasDuplicateSourceOfInformation(reportId: string, value: string): Promise<boolean> {
    return this.sourcesOfInformationService.hasDuplicateSourceOfInformation(reportId, value)
  }

  public async getAllReportsByType(type: string): Promise<ReportDetails[]> {
    return this.reportDetailsService.getReportDetailsByType(type)
  }

  public async updateReport(
    id: string,
    updates: Partial<IReportDetails>,
    manager?: EntityManager,
    username = 'system'
  ): Promise<ReportDetails | null> {
    if (manager) {
      return this.applyReportUpdate(id, updates, manager, username)
    }

    return dataSource.transaction(txManager => this.applyReportUpdate(id, updates, txManager, username))
  }

  private async applyReportUpdate(
    id: string,
    updates: Partial<IReportDetails>,
    manager: EntityManager,
    username: string
  ): Promise<ReportDetails | null> {
    let previousStatus: ReportStatus | undefined

    if (updates.status !== undefined) {
      const currentReport = await this.reportDetailsService.getReportDetailsById(id, manager)
      previousStatus = currentReport?.status
    }

    const updated = await this.reportDetailsService.updateReportDetails(id, updates, manager)

    if (updates.status !== undefined && updated && previousStatus !== updates.status) {
      await this.reportStatusHistoryService.recordStatusChange(
        {
          reportId: id,
          previousStatus: previousStatus ?? null,
          newStatus: updates.status,
          changedBy: username,
        },
        manager
      )

      if (!(previousStatus === ReportStatus.NOT_STARTED && updates.status === ReportStatus.STARTED)) {
        logStateChangeEvent(id, username, previousStatus ?? null, updates.status)
      }
    }

    return updated
  }

  public async lockReport(id: string, username: string): Promise<ReportDetails> {
    return dataSource.transaction(async manager => {
      const report = await this.reportDetailsService.getReportDetailsByIdForUpdate(id, manager)

      if (!report || report.isDeleted) {
        logStateChangeEvent(id, username, null, ReportStatus.LOCKED, 404, `Report ${id} not found`)
        throw createError(404, `Report ${id} not found`)
      }

      let previousStatus = report.status

      if (report.status !== ReportStatus.COMPLETED) {
        if (
          config.features.unlockedSigning &&
          report.status === ReportStatus.STARTED &&
          (await this.reportStatusHistoryService.hasEverHadStatus(id, ReportStatus.COMPLETED, manager))
        ) {
          previousStatus = ReportStatus.STARTED
        } else {
          logStateChangeEvent(
            id,
            username,
            report.status,
            ReportStatus.LOCKED,
            409,
            `Report ${id} is not in a COMPLETED state`
          )
          throw createError(409, `Report ${id} is not in a COMPLETED state`)
        }
      }

      const updated = await this.reportDetailsService.updateReportDetails(id, { status: ReportStatus.LOCKED }, manager)

      await this.reportStatusHistoryService.recordStatusChange(
        {
          reportId: id,
          previousStatus,
          newStatus: ReportStatus.LOCKED,
          changedBy: username,
        },
        manager
      )
      logStateChangeEvent(id, username, previousStatus, ReportStatus.LOCKED)

      return updated as ReportDetails
    })
  }

  public async unlockReport(id: string, username: string): Promise<ReportDetails> {
    return dataSource.transaction(async manager => {
      const report = await this.reportDetailsService.getReportDetailsByIdForUpdate(id, manager)

      if (!report || report.isDeleted) {
        logStateChangeEvent(id, username, null, ReportStatus.COMPLETED, 404, `Report ${id} not found`)
        throw createError(404, `Report ${id} not found`)
      }

      if (report.status !== ReportStatus.LOCKED) {
        logStateChangeEvent(
          id,
          username,
          report.status,
          ReportStatus.COMPLETED,
          409,
          `Report ${id} is not in a LOCKED state`
        )
        throw createError(409, `Report ${id} is not in a LOCKED state`)
      }

      let targetStatus = ReportStatus.COMPLETED

      if (config.features.unlockedSigning) {
        const latestLock = await this.reportStatusHistoryService.getLatestStatusChangeTo(
          id,
          ReportStatus.LOCKED,
          manager
        )
        targetStatus = (latestLock?.previousStatus as ReportStatus) ?? ReportStatus.COMPLETED
      }

      const updated = await this.reportDetailsService.updateReportDetails(id, { status: targetStatus }, manager)

      await this.reportStatusHistoryService.recordStatusChange(
        {
          reportId: id,
          previousStatus: ReportStatus.LOCKED,
          newStatus: targetStatus,
          changedBy: username,
        },
        manager
      )
      logStateChangeEvent(id, username, ReportStatus.LOCKED, targetStatus)

      return updated as ReportDetails
    })
  }

  public async reopenReport(
    reportId: string,
    eventService: EventService,
    eventData: Omit<IReportEventData, 'reportId' | 'reportStatus'>
  ): Promise<void> {
    const { username } = eventData
    const { previousStatus, previousSubmittedAt, previousPages, historyRow } = await dataSource.transaction(
      async manager => {
        const report = await this.reportDetailsService.getReportDetailsByIdForUpdate(reportId, manager)

        if (!report || report.isDeleted) {
          logStateChangeEvent(reportId, username, null, ReportStatus.STARTED, 404, `Report ${reportId} not found`)
          throw createError(404, `Report ${reportId} not found`)
        }

        if (report.status !== ReportStatus.COMPLETED) {
          logStateChangeEvent(
            reportId,
            username,
            report.status,
            ReportStatus.STARTED,
            409,
            `Report ${reportId} is not in a COMPLETED state`
          )
          throw createError(409, `Report ${reportId} is not in a COMPLETED state`)
        }

        if (!report.pages?.length) {
          throw createError(409, `Completed report ${reportId} has no pages`)
        }

        const previousSubmittedAt = report.submittedAt ?? null
        const previousPages = report.pages.map(page => ({
          ...page,
          questions: page.questions.map(question => ({ ...question })),
        }))

        const pages = report.pages.map(page => {
          if (page.name !== 'sign-your-report') {
            return page
          }

          return {
            ...page,
            questions: page.questions.filter(
              question => question.value !== 'signReportName' && question.value !== 'professionalStatus'
            ),
          }
        })

        const updatedReport = await this.reportDetailsService.updateReportDetails(
          reportId,
          { status: ReportStatus.STARTED, submittedAt: null, pages },
          manager
        )
        if (!updatedReport) {
          throw new Error(`Report ${reportId} not found when reopening`)
        }

        const history: ReportStatusHistory = await this.reportStatusHistoryService.recordStatusChange(
          {
            reportId: reportId,
            previousStatus: ReportStatus.COMPLETED,
            newStatus: ReportStatus.STARTED,
            changedBy: username,
          },
          manager
        )

        return { previousStatus: report.status, previousSubmittedAt, previousPages, historyRow: history }
      }
    )

    try {
      await this.publishWithRetry(eventService, { ...eventData, reportId: reportId, reportStatus: 'reopened' })
    } catch (error) {
      await dataSource.transaction(async manager => {
        const restored = await this.reportDetailsService.updateReportDetails(
          reportId,
          { status: previousStatus, submittedAt: previousSubmittedAt, pages: previousPages },
          manager
        )

        if (!restored) {
          throw new Error(`Report ${reportId} not found when restoring after reopen failure`)
        }

        await this.reportStatusHistoryService.removeStatusChange(historyRow.id, manager)
      })
      const publishError = ensureError(error)
      logStateChangeEvent(
        reportId,
        username,
        previousStatus,
        ReportStatus.STARTED,
        publishError.status || 500,
        publishError.message || 'Failed to reopen report'
      )
      throw error
    }

    logStateChangeEvent(reportId, username, previousStatus, ReportStatus.STARTED)
  }

  public async deleteCompletedReport(id: string, username: string): Promise<void> {
    await dataSource.transaction(async manager => {
      const report = await this.reportDetailsService.getReportDetailsByIdForUpdate(id, manager)

      if (!report || report.isDeleted) {
        logStateChangeEvent(id, username, null, 'Deleted', 404, `Report ${id} not found`)
        throw createError(404, `Report ${id} not found`)
      }

      if (report.status !== ReportStatus.COMPLETED) {
        logStateChangeEvent(id, username, report.status, 'Deleted', 409, `Report ${id} is not in a COMPLETED state`)
        throw createError(409, `Report ${id} is not in a COMPLETED state`)
      }

      await this.reportDetailsService.deleteReportDetails(id, manager)

      await this.reportStatusHistoryService.recordStatusChange(
        {
          reportId: id,
          previousStatus: ReportStatus.COMPLETED,
          newStatus: DELETED_STATUS,
          changedBy: username,
        },
        manager
      )
      logStateChangeEvent(id, username, ReportStatus.COMPLETED, 'Deleted')
    })
  }

  public async deleteReport(id: string, username = 'system'): Promise<boolean> {
    return dataSource.transaction(async manager => {
      const report = await this.reportDetailsService.getReportDetailsByIdForUpdate(id, manager)

      if (!report || report.isDeleted) {
        return this.reportDetailsService.deleteReportDetails(id, manager)
      }

      const deleted = await this.reportDetailsService.deleteReportDetails(id, manager)

      if (deleted) {
        await this.reportStatusHistoryService.recordStatusChange(
          {
            reportId: id,
            previousStatus: report.status,
            newStatus: DELETED_STATUS,
            changedBy: username,
          },
          manager
        )
        logStateChangeEvent(id, username, report.status, 'Deleted')
      }

      return deleted
    })
  }

  public async updateFieldValues(
    reportId: string,
    fieldValues: IFieldValue[],
    manager?: EntityManager
  ): Promise<ReportDetails | null> {
    const report = await this.reportDetailsService.getReportDetailsById(reportId, manager)

    if (!report) {
      return null
    }

    const pages = report.pages || []

    // Group field values by page
    const pageMap = new Map<string, IReportPage>()

    for (const fieldValue of fieldValues) {
      if (!pageMap.has(fieldValue.pageName)) {
        const existingPage = pages.find(p => p.name === fieldValue.pageName)
        const pageToUpdate = existingPage ?? { name: fieldValue.pageName, questions: [] }
        pageMap.set(fieldValue.pageName, pageToUpdate)
      }

      const page = pageMap.get(fieldValue.pageName)!
      const existingQuestionIndex = page.questions.findIndex(q => q.value === fieldValue.questionValue)

      const normalisedAnswer = htmlToPlainText(fieldValue.answer)

      if (existingQuestionIndex >= 0) {
        page.questions[existingQuestionIndex].answer = normalisedAnswer
      } else {
        page.questions.push({
          id: fieldValue.questionId,
          value: fieldValue.questionValue,
          answer: normalisedAnswer,
        })
      }
    }

    // Update pages
    for (const [pageName, pageData] of pageMap.entries()) {
      const existingPageIndex = pages.findIndex(p => p.name === pageName)
      if (existingPageIndex >= 0) {
        pages[existingPageIndex] = pageData
      } else {
        pages.push(pageData)
      }
    }

    return this.reportDetailsService.updateReportPages(reportId, pages, manager)
  }

  public async persistPartialFieldValues(
    reportId: string,
    body: Record<string, unknown>,
    pageName: string,
    extraDropKeys: string[] = []
  ): Promise<PersistPartialResult> {
    const dropSet = new Set(extraDropKeys)
    const persisted: string[] = []
    const dropped: string[] = [...extraDropKeys]
    const fieldValues: IFieldValue[] = []
    let questionId = 0

    for (const [key, value] of Object.entries(body)) {
      if (RESERVED_BODY_KEYS.has(key)) continue
      if (value === undefined) continue
      if (dropSet.has(key)) continue

      const max = maxForField(key)

      if (typeof value === 'string' && exceedsMaxPlainTextLength(value, max)) {
        dropped.push(key)
        continue
      }

      let answer: string
      if (Array.isArray(value)) {
        if (value.some(v => typeof v === 'string' && exceedsMaxPlainTextLength(v, max))) {
          dropped.push(key)
          continue
        }
        answer = value.join(',')
      } else if (value === null) {
        answer = ''
      } else {
        answer = String(value)
      }

      fieldValues.push({ pageName, questionId: questionId++, questionValue: key, answer })
      persisted.push(key)
    }

    if (fieldValues.length > 0) {
      await this.updateFieldValues(reportId, fieldValues)
    }

    return { persisted, dropped }
  }

  public async getDefinitionByType(_type: string): Promise<{ id: number } | null> {
    // This is a compatibility method for the old structure
    // In the new structure, we don't have report definitions
    // We can return a mock object or refactor the calling code
    return { id: 1 }
  }

  public async updateReportStatus(reportId: string, status: ReportStatus): Promise<ReportDetails | null> {
    return this.reportDetailsService.updateReportStatus(reportId, status)
  }

  public async updateReportOffences(reportId: string, offences: ReportOffences): Promise<ReportDetails | null> {
    return this.reportDetailsService.updateReportDetails(reportId, { offences })
  }

  public async saveReportOffencesIfAbsent(reportId: string, offences: ReportOffences): Promise<ReportOffences> {
    return dataSource.transaction(async manager => {
      const report = await this.reportDetailsService.getReportDetailsByIdForUpdate(reportId, manager)

      if (report?.offences) {
        return report.offences
      }

      if (report && !report.isDeleted) {
        await this.reportDetailsService.updateReportDetails(reportId, { offences }, manager)
      }

      return offences
    })
  }

  public async hasReportBeenSigned(id: string): Promise<boolean> {
    return this.reportStatusHistoryService.hasEverHadStatus(id, ReportStatus.COMPLETED)
  }

  public async getAllReportsPaginated(
    page: number = 1,
    limit: number = 20
  ): Promise<{ reports: ReportListItem[]; total: number; totalPages: number; currentPage: number }> {
    const result = await this.reportDetailsService.getAllReportsPaginated(page, limit)
    const eligibleStatuses = [ReportStatus.STARTED, ReportStatus.COMPLETED, ReportStatus.LOCKED]
    const reopenedIds = await this.reportStatusHistoryService.getReopenedReportIds(
      result.reports
        .filter(report => !report.isDeleted && eligibleStatuses.includes(report.status))
        .map(report => report.id)
    )

    return {
      ...result,
      reports: result.reports.map(report => {
        const status = report.isDeleted ? ReportStatus.DELETED : report.status
        const label = status === ReportStatus.STARTED ? 'IN PROGRESS' : status.replace(/_/g, ' ')
        return {
          ...report,
          displayStatus: `${label}${reopenedIds.has(report.id) && !report.isDeleted && eligibleStatuses.includes(status) ? '*' : ''}`,
        }
      }),
      currentPage: page,
    }
  }

  public async submitReport(
    reportId: string,
    eventService: EventService,
    eventData: Omit<IReportEventData, 'reportId' | 'reportStatus'>,
    signatureData: IReportSignatureData
  ): Promise<ReportDetails> {
    const submittedAt = new Date()

    const { stamped, previousStatus, previousSubmittedAt, previousPages, historyRow } = await dataSource.transaction(
      async manager => {
        const existing = await this.reportDetailsService.getReportDetailsByIdForUpdate(reportId, manager)
        if (!existing || existing.isDeleted) {
          logStateChangeEvent(
            reportId,
            eventData.username,
            existing?.status ?? null,
            ReportStatus.COMPLETED,
            404,
            `Report ${reportId} not found when stamping submittedAt`
          )
          throw new Error(`Report ${reportId} not found when stamping submittedAt`)
        }

        const previousSubmittedAt = existing.submittedAt ?? null
        const previousPages = (existing.pages ?? []).map(page => ({
          ...page,
          questions: page.questions.map(question => ({ ...question })),
        }))
        const signatureFieldValues: IFieldValue[] = Object.entries(signatureData).map(
          ([questionValue, answer], questionId) => ({
            pageName: 'sign-your-report',
            questionId,
            questionValue,
            answer,
          })
        )
        const updatedPages = await this.updateFieldValues(reportId, signatureFieldValues, manager)
        if (!updatedPages) {
          throw new Error(`Report ${reportId} not found when saving signature`)
        }

        const updatedReport = await this.reportDetailsService.updateReportDetails(
          reportId,
          {
            submittedAt,
            status: ReportStatus.COMPLETED,
          },
          manager
        )
        if (!updatedReport) {
          throw new Error(`Report ${reportId} not found when stamping submittedAt`)
        }

        const history: ReportStatusHistory = await this.reportStatusHistoryService.recordStatusChange(
          {
            reportId,
            previousStatus: existing.status,
            newStatus: ReportStatus.COMPLETED,
            changedBy: eventData.username,
          },
          manager
        )

        return {
          stamped: updatedReport,
          previousStatus: existing.status,
          previousSubmittedAt,
          previousPages,
          historyRow: history,
        }
      }
    )

    const reportStatus = config.features.unlockedSigning ? 'completed' : 'created'

    try {
      await this.publishWithRetry(eventService, { ...eventData, reportId, reportStatus })
    } catch (error) {
      await dataSource.transaction(async manager => {
        await this.reportDetailsService.updateReportDetails(
          reportId,
          { submittedAt: previousSubmittedAt, status: previousStatus, pages: previousPages },
          manager
        )
        await this.reportStatusHistoryService.removeStatusChange(historyRow.id, manager)
      })
      const publishError = ensureError(error)
      logStateChangeEvent(
        reportId,
        eventData.username,
        previousStatus,
        ReportStatus.COMPLETED,
        publishError.status || 500,
        publishError.message || 'Failed to submit report'
      )
      throw error
    }

    logger.info('Report submitted', { reportId, submittedAt: submittedAt.toISOString() })
    logStateChangeEvent(reportId, eventData.username, previousStatus, ReportStatus.COMPLETED)

    return stamped
  }

  private async publishWithRetry(eventService: EventService, eventData: IReportEventData): Promise<void> {
    let lastError: unknown
    for (let attempt = 1; attempt <= PUBLISH_MAX_ATTEMPTS; attempt += 1) {
      try {
        await eventService.sendReportEvent(eventData)
        return
      } catch (error) {
        lastError = error
        const err = ensureError(error)

        if (attempt < PUBLISH_MAX_ATTEMPTS) {
          logger.warn(
            {
              reportId: eventData.reportId,
              attempt,
              message: err.message,
              status: err.status,
            },
            'Domain event publish attempt failed, retrying'
          )

          await sleep(PUBLISH_BACKOFF_MS[attempt - 1] ?? PUBLISH_BACKOFF_MS[PUBLISH_BACKOFF_MS.length - 1])
        }
      }
    }
    throw lastError
  }
}
