import ReportService from './reportService'
import ReportDetailsService from './reportDetailsService'
import EventService from './eventService'
import ReportStatusHistoryService, { DELETED_STATUS } from './reportStatusHistoryService'
import { ReportStatus } from '../repositories/entities/reportDetails'
import { htmlToPlainText } from '../utils/htmlToPlainText'
import { EntityManager } from 'typeorm'
import config from '../config'
import { dataSource } from '../repositories/db'
import { IReportPage } from './reportDetailsService'
import * as logging from '../utils/logging'

jest.mock('../repositories/db', () => ({
  dataSource: {
    transaction: jest.fn(),
  },
}))
jest.mock('./reportDetailsService')
jest.mock('./personDetailsService')
jest.mock('./sourcesOfInformationService')
jest.mock('./reportStatusHistoryService')

const txManager = {} as EntityManager

beforeEach(() => {
  ;(dataSource.transaction as jest.Mock).mockImplementation(
    async (runInTransaction: (entityManager: EntityManager) => Promise<unknown>) => runInTransaction(txManager)
  )
})

describe('ReportService.getAllReportsPaginated', () => {
  it('derives list labels from status, deletion and reopening history', async () => {
    const service = new ReportService()
    const details = (service as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
      .reportDetailsService
    const history = (service as unknown as { reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService> })
      .reportStatusHistoryService
    const reports = [
      { id: 'new', status: ReportStatus.NOT_STARTED },
      { id: 'started', status: ReportStatus.STARTED },
      { id: 'complete', status: ReportStatus.COMPLETED },
      { id: 'locked', status: ReportStatus.LOCKED },
      { id: 'reopened', status: ReportStatus.STARTED },
      { id: 'resigned', status: ReportStatus.COMPLETED },
      { id: 'relocked', status: ReportStatus.LOCKED },
      { id: 'deleted', status: ReportStatus.COMPLETED, isDeleted: true },
    ]
    details.getAllReportsPaginated.mockResolvedValue({ reports: reports as never, total: 8, totalPages: 1 })
    history.getReopenedReportIds.mockResolvedValue(new Set(['reopened', 'resigned', 'relocked', 'deleted']))

    const result = await service.getAllReportsPaginated(1, 20)

    expect(history.getReopenedReportIds).toHaveBeenCalledWith([
      'started',
      'complete',
      'locked',
      'reopened',
      'resigned',
      'relocked',
    ])
    expect(result.reports.map(report => report.displayStatus)).toEqual([
      'NOT STARTED',
      'IN PROGRESS',
      'COMPLETED',
      'LOCKED',
      'IN PROGRESS*',
      'COMPLETED*',
      'LOCKED*',
      'DELETED',
    ])
    expect(result).toMatchObject({ total: 8, totalPages: 1, currentPage: 1 })
  })
})

describe('ReportService.submitReport', () => {
  let reportService: ReportService
  let reportDetailsService: jest.Mocked<ReportDetailsService>
  let reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService>
  let eventService: jest.Mocked<EventService>
  let originalUnlockedSigning: boolean

  const mockStamped = { id: 'r1', submittedAt: new Date() } as never
  const signatureData = {
    signReportName: 'Jane Doe',
    professionalStatus: 'registered probation officer',
  }
  const originalPages = [
    {
      name: 'sign-your-report',
      questions: [
        { id: 0, value: 'signReportName', answer: 'Previous Name' },
        { id: 1, value: 'professionalStatus', answer: 'Previous Status' },
      ],
    },
    { name: 'other-page', questions: [{ id: 0, value: 'other', answer: 'unchanged' }] },
  ]
  const copyOriginalPages = () =>
    originalPages.map(page => ({
      ...page,
      questions: page.questions.map(question => ({ ...question })),
    }))

  beforeEach(() => {
    originalUnlockedSigning = config.features.unlockedSigning
    config.features.unlockedSigning = false

    reportService = new ReportService()
    reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
      .reportDetailsService
    reportStatusHistoryService = (
      reportService as unknown as { reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService> }
    ).reportStatusHistoryService
    reportDetailsService.getReportDetailsByIdForUpdate = jest.fn().mockResolvedValue({
      id: 'r1',
      status: ReportStatus.STARTED,
      isDeleted: false,
      submittedAt: null,
      pages: copyOriginalPages(),
    })
    reportDetailsService.getReportDetailsById = jest.fn().mockResolvedValue({ id: 'r1', pages: copyOriginalPages() })
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue(mockStamped)
    reportDetailsService.updateReportPages = jest.fn().mockResolvedValue(mockStamped)
    reportStatusHistoryService.recordStatusChange = jest.fn().mockResolvedValue({ id: 'h1' })

    eventService = {
      sendReportEvent: jest.fn(),
    } as unknown as jest.Mocked<EventService>
  })

  afterEach(() => {
    config.features.unlockedSigning = originalUnlockedSigning
    jest.useRealTimers()
  })

  it.each([
    ['created', false],
    ['completed', true],
  ])('stores the signature and publishes a %s event (unlocked signing=%s)', async (status, unlockedSigning) => {
    config.features.unlockedSigning = unlockedSigning
    eventService.sendReportEvent.mockResolvedValue({} as never)
    const eventData = {
      eventNumber: 'r1',
      crn: 'X1',
      username: 'u',
      pdfUrl: 'https://example.com/pdf',
    }

    const result = await reportService.submitReport('r1', eventService, eventData, signatureData)

    expect(reportDetailsService.updateReportDetails).toHaveBeenCalledWith(
      'r1',
      expect.objectContaining({ submittedAt: expect.any(Date), status: ReportStatus.COMPLETED }),
      txManager
    )
    expect(eventService.sendReportEvent).toHaveBeenCalledTimes(1)
    expect(eventService.sendReportEvent).toHaveBeenCalledWith({
      ...eventData,
      reportId: 'r1',
      reportStatus: status,
    })
    expect(reportDetailsService.updateReportPages).toHaveBeenCalledWith(
      'r1',
      [
        {
          name: 'sign-your-report',
          questions: [
            { id: 0, value: 'signReportName', answer: signatureData.signReportName },
            { id: 1, value: 'professionalStatus', answer: signatureData.professionalStatus },
          ],
        },
        originalPages[1],
      ],
      txManager
    )
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: ReportStatus.STARTED,
        newStatus: ReportStatus.COMPLETED,
        changedBy: 'u',
      },
      txManager
    )
    expect(result).toBe(mockStamped)
  })

  it('replaces the previous completed signature and professional status instead of duplicating them', async () => {
    config.features.unlockedSigning = true
    eventService.sendReportEvent.mockResolvedValue({} as never)

    await reportService.submitReport(
      'r1',
      eventService,
      {
        eventNumber: 'r1',
        crn: 'X1',
        username: 'u',
        pdfUrl: 'https://example.com/pdf',
      },
      signatureData
    )

    const updatedPages = reportDetailsService.updateReportPages.mock.calls[0][1]
    const signaturePage = updatedPages.find(page => page.name === 'sign-your-report')

    expect(signaturePage?.questions.filter(question => question.value === 'signReportName')).toEqual([
      {
        id: 0,
        value: 'signReportName',
        answer: 'Jane Doe',
      },
    ])
    expect(signaturePage?.questions.filter(question => question.value === 'professionalStatus')).toEqual([
      {
        id: 1,
        value: 'professionalStatus',
        answer: 'registered probation officer',
      },
    ])
    expect(signaturePage?.questions).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ answer: 'Previous Name' }),
        expect.objectContaining({ answer: 'Previous Status' }),
      ])
    )
  })

  it('rolls back status and submittedAt when the selected event fails', async () => {
    const previousSubmittedAt = new Date('2026-10-20T14:02:00Z')
    reportDetailsService.getReportDetailsByIdForUpdate = jest.fn().mockResolvedValue({
      id: 'r1',
      status: ReportStatus.STARTED,
      isDeleted: false,
      submittedAt: previousSubmittedAt,
      pages: copyOriginalPages(),
    })
    jest.useFakeTimers()
    eventService.sendReportEvent.mockRejectedValue(new Error('SNS down'))

    const promise = reportService.submitReport(
      'r1',
      eventService,
      {
        eventNumber: 'r1',
        crn: 'X1',
        username: 'u',
      },
      signatureData
    )
    const rejection = expect(promise).rejects.toThrow('SNS down')
    await jest.runAllTimersAsync()
    await rejection

    expect(eventService.sendReportEvent).toHaveBeenCalledTimes(3)
    expect(reportDetailsService.updateReportDetails).toHaveBeenLastCalledWith(
      'r1',
      {
        submittedAt: previousSubmittedAt,
        status: ReportStatus.STARTED,
        pages: originalPages,
      },
      txManager
    )
    expect(reportStatusHistoryService.removeStatusChange).toHaveBeenCalledWith('h1', txManager)
  })

  it('fails the whole stamping transaction when recording the history row fails, without publishing', async () => {
    reportStatusHistoryService.recordStatusChange = jest.fn().mockRejectedValue(new Error('DB down'))

    await expect(
      reportService.submitReport(
        'r1',
        eventService,
        {
          eventNumber: 'r1',
          crn: 'X1',
          username: 'u',
        },
        signatureData
      )
    ).rejects.toThrow('DB down')

    expect(reportDetailsService.updateReportDetails).toHaveBeenCalledTimes(1)
    expect(reportStatusHistoryService.removeStatusChange).not.toHaveBeenCalled()
    expect(eventService.sendReportEvent).not.toHaveBeenCalled()
  })

  it('throws without publishing if the initial stamp returns null (report not found)', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest.fn().mockResolvedValue(null)

    await expect(
      reportService.submitReport(
        'missing',
        eventService,
        {
          eventNumber: 'missing',
          crn: 'X1',
          username: 'u',
        },
        signatureData
      )
    ).rejects.toThrow(/not found/)

    expect(eventService.sendReportEvent).not.toHaveBeenCalled()
  })
})

describe('ReportService.updateFieldValues — write chokepoint', () => {
  let reportService: ReportService
  let reportDetailsService: jest.Mocked<ReportDetailsService>

  beforeEach(() => {
    reportService = new ReportService()
    reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
      .reportDetailsService
  })

  it('stores HTML payloads as plain text in the answer field', async () => {
    const captured: { pages?: unknown } = {}
    reportDetailsService.getReportDetailsById = jest.fn().mockResolvedValue({ id: 'r1', pages: [] })
    reportDetailsService.updateReportPages = jest.fn().mockImplementation(async (_id: string, pages: unknown) => {
      captured.pages = pages
      return { id: 'r1', pages }
    })

    await reportService.updateFieldValues('r1', [
      {
        pageName: 'sentencing-proposal',
        questionId: 1,
        questionValue: 'proposedSentence',
        answer: '<p>line one</p><p>line two</p>',
      },
    ])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pages = captured.pages as any[]
    expect(pages[0].questions[0].answer).toBe(htmlToPlainText('<p>line one</p><p>line two</p>'))
    expect(pages[0].questions[0].answer).not.toMatch(/</)
  })

  it('leaves plain text values unchanged', async () => {
    const captured: { pages?: unknown } = {}
    reportDetailsService.getReportDetailsById = jest.fn().mockResolvedValue({ id: 'r1', pages: [] })
    reportDetailsService.updateReportPages = jest.fn().mockImplementation(async (_id: string, pages: unknown) => {
      captured.pages = pages
      return { id: 'r1', pages }
    })

    await reportService.updateFieldValues('r1', [
      {
        pageName: 'sentencing-proposal',
        questionId: 1,
        questionValue: 'proposedSentence',
        answer: 'already plain text',
      },
    ])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pages = captured.pages as any[]
    expect(pages[0].questions[0].answer).toBe('already plain text')
  })
})

// Checks that saving sources of information uses one transaction manager
// This does not prove rollback in PostgreSQL
describe('ReportService.saveSourcesOfInformation', () => {
  const manager = {} as EntityManager

  let reportService: ReportService
  let getReport: jest.Mock
  let addSource: jest.Mock
  let removeSource: jest.Mock
  let getSources: jest.Mock
  let updateFields: jest.Mock

  const savedAnswer = () => updateFields.mock.calls[0][1][0].answer

  beforeEach(() => {
    ;(dataSource.transaction as jest.Mock).mockImplementation(
      async (runInTransaction: (entityManager: EntityManager) => Promise<unknown>) => {
        return runInTransaction(manager)
      }
    )

    reportService = new ReportService()

    getReport = jest.fn().mockResolvedValue({ id: 'r1', status: 'STARTED', pages: [] })
    addSource = jest.fn().mockResolvedValue(undefined)
    removeSource = jest.fn().mockResolvedValue(undefined)
    getSources = jest.fn().mockResolvedValue([])
    updateFields = jest.fn().mockResolvedValue({ id: 'r1' })

    const reportDetailsService = (reportService as unknown as { reportDetailsService: ReportDetailsService })
      .reportDetailsService

    // All mocks share the transaction manager passed through by saveSourcesOfInformation
    reportDetailsService.getReportDetailsById = getReport
    reportService.addCustomSourceOfInformation = addSource
    reportService.removeCustomSourceOfInformation = removeSource
    reportService.getSourcesOfInformation = getSources
    reportService.updateFieldValues = updateFields
  })

  it('uses one transaction manager for adding a source and saving the report answer', async () => {
    getSources.mockResolvedValue([
      { key: 'cps_summary', value: 'CPS summary', isCustom: false },
      { key: 'a_custom_source', value: 'A custom source', isCustom: true },
    ])

    await reportService.saveSourcesOfInformation({
      reportId: 'r1',
      selectedSourceKeys: ['cps_summary'],
      sourceToAdd: 'A custom source',
      username: 'testuser',
    })

    expect(getReport).toHaveBeenCalledWith('r1', manager)
    expect(getSources).toHaveBeenCalledWith('r1', manager)
    expect(addSource).toHaveBeenCalledWith('r1', 'A custom source', 'testuser', manager)
    expect(updateFields).toHaveBeenCalledWith(
      'r1',
      [
        {
          pageName: 'sources-of-information',
          questionId: 0,
          questionValue: 'sourcesOfInformation',
          answer: 'cps_summary,a_custom_source',
        },
      ],
      manager
    )
  })

  it('drops a removed custom source while keeping posted selections', async () => {
    // Reflects the post-removal state, since the re-read happens after the delete
    getSources.mockResolvedValue([{ key: 'cps_summary', value: 'CPS summary', isCustom: false }])

    await reportService.saveSourcesOfInformation({
      reportId: 'r1',
      selectedSourceKeys: ['cps_summary'],
      sourceToRemove: 'a_custom_source',
      username: 'testuser',
    })

    expect(removeSource).toHaveBeenCalledWith('r1', 'a_custom_source', manager)
    expect(savedAnswer()).toBe('cps_summary')
  })
})

describe('status history wiring', () => {
  let reportService: ReportService
  let reportDetailsService: jest.Mocked<ReportDetailsService>
  let reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService>

  beforeEach(() => {
    reportService = new ReportService()
    reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
      .reportDetailsService
    reportStatusHistoryService = (
      reportService as unknown as { reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService> }
    ).reportStatusHistoryService
  })

  it('createReport records null -> NOT_STARTED with the creating username', async () => {
    const personDetailsService = (
      reportService as unknown as { personDetailsService: { getPersonDetailsByCrn: jest.Mock } }
    ).personDetailsService
    personDetailsService.getPersonDetailsByCrn = jest.fn().mockResolvedValue({ id: 1 })
    reportDetailsService.createReportDetails = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.NOT_STARTED })

    await reportService.createReport({ crn: 'X1' }, 'creator')

    expect(reportDetailsService.createReportDetails).toHaveBeenCalledWith(
      {
        personId: 1,
        createdBy: 'creator',
        pages: [{ name: 'sentencing-proposal', schemaVersion: '2', questions: [] }],
      },
      txManager
    )
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: null,
        newStatus: ReportStatus.NOT_STARTED,
        changedBy: 'creator',
      },
      txManager
    )
  })

  it('updateReport records a history row when status changes, with the given username', async () => {
    reportDetailsService.getReportDetailsById = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.NOT_STARTED })
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue({ id: 'r1', status: ReportStatus.STARTED })

    await reportService.updateReport('r1', { status: ReportStatus.STARTED }, undefined, 'user1')

    expect(reportDetailsService.getReportDetailsById).toHaveBeenCalledWith('r1', txManager)
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: ReportStatus.NOT_STARTED,
        newStatus: ReportStatus.STARTED,
        changedBy: 'user1',
      },
      txManager
    )
  })

  it('updateReport does not record history when updates contain no status', async () => {
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue({ id: 'r1', status: ReportStatus.STARTED })

    await reportService.updateReport('r1', {}, undefined, 'user1')

    expect(reportDetailsService.getReportDetailsById).not.toHaveBeenCalled()
    expect(reportStatusHistoryService.recordStatusChange).not.toHaveBeenCalled()
  })

  it('updateReport does not record history when status is unchanged', async () => {
    reportDetailsService.getReportDetailsById = jest.fn().mockResolvedValue({ id: 'r1', status: ReportStatus.STARTED })
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue({ id: 'r1', status: ReportStatus.STARTED })

    await reportService.updateReport('r1', { status: ReportStatus.STARTED }, undefined, 'user1')

    expect(reportStatusHistoryService.recordStatusChange).not.toHaveBeenCalled()
  })

  it('deleteReport records previousStatus -> DELETED with the given username', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.STARTED, isDeleted: false })
    reportDetailsService.deleteReportDetails = jest.fn().mockResolvedValue(true)

    await reportService.deleteReport('r1', 'user1')

    expect(reportDetailsService.deleteReportDetails).toHaveBeenCalledWith('r1', txManager)
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: ReportStatus.STARTED,
        newStatus: DELETED_STATUS,
        changedBy: 'user1',
      },
      txManager
    )
  })

  it('deleteReport records changedBy system when no username given', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.STARTED, isDeleted: false })
    reportDetailsService.deleteReportDetails = jest.fn().mockResolvedValue(true)

    await reportService.deleteReport('r1')

    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: ReportStatus.STARTED,
        newStatus: DELETED_STATUS,
        changedBy: 'system',
      },
      txManager
    )
  })
})

describe('lockReport', () => {
  let reportService: ReportService
  let reportDetailsService: jest.Mocked<ReportDetailsService>
  let reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService>

  beforeEach(() => {
    reportService = new ReportService()
    reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
      .reportDetailsService
    reportStatusHistoryService = (
      reportService as unknown as { reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService> }
    ).reportStatusHistoryService
  })

  it('locks a COMPLETED report, records history, returns the updated report', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.COMPLETED, isDeleted: false })
    const updated = { id: 'r1', status: ReportStatus.LOCKED }
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue(updated)

    const result = await reportService.lockReport('r1', 'user1')

    expect(reportDetailsService.updateReportDetails).toHaveBeenCalledWith(
      'r1',
      { status: ReportStatus.LOCKED },
      txManager
    )
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: ReportStatus.COMPLETED,
        newStatus: ReportStatus.LOCKED,
        changedBy: 'user1',
      },
      txManager
    )
    expect(result).toBe(updated)
  })

  it('throws 404 for an unknown id', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest.fn().mockResolvedValue(null)

    await expect(reportService.lockReport('missing', 'user1')).rejects.toMatchObject({
      status: 404,
      message: 'Report missing not found',
    })

    expect(reportDetailsService.updateReportDetails).not.toHaveBeenCalled()
    expect(reportStatusHistoryService.recordStatusChange).not.toHaveBeenCalled()
  })

  it('throws 404 for a soft-deleted report', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.COMPLETED, isDeleted: true })

    await expect(reportService.lockReport('r1', 'user1')).rejects.toMatchObject({
      status: 404,
      message: 'Report r1 not found',
    })

    expect(reportDetailsService.updateReportDetails).not.toHaveBeenCalled()
    expect(reportStatusHistoryService.recordStatusChange).not.toHaveBeenCalled()
  })

  it('throws 409 when the report is not COMPLETED', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.STARTED, isDeleted: false })

    await expect(reportService.lockReport('r1', 'user1')).rejects.toMatchObject({
      status: 409,
      message: 'Report r1 is not in a COMPLETED state',
    })

    expect(reportDetailsService.updateReportDetails).not.toHaveBeenCalled()
    expect(reportStatusHistoryService.recordStatusChange).not.toHaveBeenCalled()
  })
})

describe('unlockReport', () => {
  let reportService: ReportService
  let reportDetailsService: jest.Mocked<ReportDetailsService>
  let reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService>

  beforeEach(() => {
    reportService = new ReportService()
    reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
      .reportDetailsService
    reportStatusHistoryService = (
      reportService as unknown as { reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService> }
    ).reportStatusHistoryService
  })

  it('unlocks a LOCKED report back to COMPLETED and records history', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.LOCKED, isDeleted: false })
    const updated = { id: 'r1', status: ReportStatus.COMPLETED }
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue(updated)

    const result = await reportService.unlockReport('r1', 'user1')

    expect(reportDetailsService.updateReportDetails).toHaveBeenCalledWith(
      'r1',
      { status: ReportStatus.COMPLETED },
      txManager
    )
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: ReportStatus.LOCKED,
        newStatus: ReportStatus.COMPLETED,
        changedBy: 'user1',
      },
      txManager
    )
    expect(result).toBe(updated)
  })

  it('throws 404 for an unknown id', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest.fn().mockResolvedValue(null)

    await expect(reportService.unlockReport('missing', 'user1')).rejects.toMatchObject({
      status: 404,
      message: 'Report missing not found',
    })

    expect(reportDetailsService.updateReportDetails).not.toHaveBeenCalled()
    expect(reportStatusHistoryService.recordStatusChange).not.toHaveBeenCalled()
  })

  it('throws 409 when the report is not LOCKED', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.COMPLETED, isDeleted: false })

    await expect(reportService.unlockReport('r1', 'user1')).rejects.toMatchObject({
      status: 409,
      message: 'Report r1 is not in a LOCKED state',
    })

    expect(reportDetailsService.updateReportDetails).not.toHaveBeenCalled()
    expect(reportStatusHistoryService.recordStatusChange).not.toHaveBeenCalled()
  })
})

it('lockReport with flag off still 409s a previously-signed STARTED report', async () => {
  const reportService = new ReportService()
  const reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
    .reportDetailsService
  const reportStatusHistoryService = (
    reportService as unknown as { reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService> }
  ).reportStatusHistoryService

  reportDetailsService.getReportDetailsByIdForUpdate = jest
    .fn()
    .mockResolvedValue({ id: 'r1', status: ReportStatus.STARTED, isDeleted: false })

  await expect(reportService.lockReport('r1', 'user1')).rejects.toMatchObject({
    status: 409,
    message: 'Report r1 is not in a COMPLETED state',
  })

  expect(reportDetailsService.updateReportDetails).not.toHaveBeenCalled()
  expect(reportStatusHistoryService.recordStatusChange).not.toHaveBeenCalled()
})

it('unlockReport with flag off always restores COMPLETED', async () => {
  const reportService = new ReportService()
  const reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
    .reportDetailsService
  const reportStatusHistoryService = (
    reportService as unknown as { reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService> }
  ).reportStatusHistoryService

  reportDetailsService.getReportDetailsByIdForUpdate = jest
    .fn()
    .mockResolvedValue({ id: 'r1', status: ReportStatus.LOCKED, isDeleted: false })
  const updated = { id: 'r1', status: ReportStatus.COMPLETED }
  reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue(updated)

  const result = await reportService.unlockReport('r1', 'user1')

  expect(reportDetailsService.updateReportDetails).toHaveBeenCalledWith(
    'r1',
    { status: ReportStatus.COMPLETED },
    txManager
  )
  expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
    {
      reportId: 'r1',
      previousStatus: ReportStatus.LOCKED,
      newStatus: ReportStatus.COMPLETED,
      changedBy: 'user1',
    },
    txManager
  )
  expect(result).toBe(updated)
})

describe('lockReport with unlockedSigning flag on', () => {
  let reportService: ReportService
  let reportDetailsService: jest.Mocked<ReportDetailsService>
  let reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService>
  let originalFlag: boolean

  beforeEach(() => {
    originalFlag = config.features.unlockedSigning
    config.features.unlockedSigning = true

    reportService = new ReportService()
    reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
      .reportDetailsService
    reportStatusHistoryService = (
      reportService as unknown as { reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService> }
    ).reportStatusHistoryService
  })

  afterEach(() => {
    config.features.unlockedSigning = originalFlag
  })

  it('locks a previously-signed STARTED report, recording STARTED -> LOCKED', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.STARTED, isDeleted: false })
    reportStatusHistoryService.hasEverHadStatus = jest.fn().mockResolvedValue(true)
    const updated = { id: 'r1', status: ReportStatus.LOCKED }
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue(updated)

    const result = await reportService.lockReport('r1', 'user1')

    expect(reportStatusHistoryService.hasEverHadStatus).toHaveBeenCalledWith('r1', ReportStatus.COMPLETED, txManager)
    expect(reportDetailsService.updateReportDetails).toHaveBeenCalledWith(
      'r1',
      { status: ReportStatus.LOCKED },
      txManager
    )
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: ReportStatus.STARTED,
        newStatus: ReportStatus.LOCKED,
        changedBy: 'user1',
      },
      txManager
    )
    expect(result).toBe(updated)
  })

  it('still 409s a never-signed STARTED report', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.STARTED, isDeleted: false })
    reportStatusHistoryService.hasEverHadStatus = jest.fn().mockResolvedValue(false)

    await expect(reportService.lockReport('r1', 'user1')).rejects.toMatchObject({
      status: 409,
      message: 'Report r1 is not in a COMPLETED state',
    })

    expect(reportDetailsService.updateReportDetails).not.toHaveBeenCalled()
    expect(reportStatusHistoryService.recordStatusChange).not.toHaveBeenCalled()
  })

  it('still locks a COMPLETED report as before', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.COMPLETED, isDeleted: false })
    const updated = { id: 'r1', status: ReportStatus.LOCKED }
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue(updated)

    const result = await reportService.lockReport('r1', 'user1')

    expect(reportDetailsService.updateReportDetails).toHaveBeenCalledWith(
      'r1',
      { status: ReportStatus.LOCKED },
      txManager
    )
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: ReportStatus.COMPLETED,
        newStatus: ReportStatus.LOCKED,
        changedBy: 'user1',
      },
      txManager
    )
    expect(result).toBe(updated)
  })
})

describe('unlockReport with unlockedSigning flag on', () => {
  let reportService: ReportService
  let reportDetailsService: jest.Mocked<ReportDetailsService>
  let reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService>
  let originalFlag: boolean

  beforeEach(() => {
    originalFlag = config.features.unlockedSigning
    config.features.unlockedSigning = true

    reportService = new ReportService()
    reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
      .reportDetailsService
    reportStatusHistoryService = (
      reportService as unknown as { reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService> }
    ).reportStatusHistoryService
  })

  afterEach(() => {
    config.features.unlockedSigning = originalFlag
  })

  it('restores STARTED when the latest lock came from STARTED', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.LOCKED, isDeleted: false })
    reportStatusHistoryService.getLatestStatusChangeTo = jest
      .fn()
      .mockResolvedValue({ id: 'h1', previousStatus: ReportStatus.STARTED })
    const updated = { id: 'r1', status: ReportStatus.STARTED }
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue(updated)

    const result = await reportService.unlockReport('r1', 'user1')

    expect(reportStatusHistoryService.getLatestStatusChangeTo).toHaveBeenCalledWith(
      'r1',
      ReportStatus.LOCKED,
      txManager
    )
    expect(reportDetailsService.updateReportDetails).toHaveBeenCalledWith(
      'r1',
      { status: ReportStatus.STARTED },
      txManager
    )
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: ReportStatus.LOCKED,
        newStatus: ReportStatus.STARTED,
        changedBy: 'user1',
      },
      txManager
    )
    expect(result).toBe(updated)
  })

  it('restores COMPLETED when the latest lock came from COMPLETED', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.LOCKED, isDeleted: false })
    reportStatusHistoryService.getLatestStatusChangeTo = jest
      .fn()
      .mockResolvedValue({ id: 'h1', previousStatus: ReportStatus.COMPLETED })
    const updated = { id: 'r1', status: ReportStatus.COMPLETED }
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue(updated)

    const result = await reportService.unlockReport('r1', 'user1')

    expect(reportDetailsService.updateReportDetails).toHaveBeenCalledWith(
      'r1',
      { status: ReportStatus.COMPLETED },
      txManager
    )
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: ReportStatus.LOCKED,
        newStatus: ReportStatus.COMPLETED,
        changedBy: 'user1',
      },
      txManager
    )
    expect(result).toBe(updated)
  })

  it('falls back to COMPLETED when no lock history row exists', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.LOCKED, isDeleted: false })
    reportStatusHistoryService.getLatestStatusChangeTo = jest.fn().mockResolvedValue(null)
    const updated = { id: 'r1', status: ReportStatus.COMPLETED }
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue(updated)

    const result = await reportService.unlockReport('r1', 'user1')

    expect(reportDetailsService.updateReportDetails).toHaveBeenCalledWith(
      'r1',
      { status: ReportStatus.COMPLETED },
      txManager
    )
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: ReportStatus.LOCKED,
        newStatus: ReportStatus.COMPLETED,
        changedBy: 'user1',
      },
      txManager
    )
    expect(result).toBe(updated)
  })
})

describe('deleteCompletedReport', () => {
  let reportService: ReportService
  let reportDetailsService: jest.Mocked<ReportDetailsService>
  let reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService>

  beforeEach(() => {
    reportService = new ReportService()
    reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
      .reportDetailsService
    reportStatusHistoryService = (
      reportService as unknown as { reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService> }
    ).reportStatusHistoryService
  })

  it('soft-deletes a COMPLETED report and records COMPLETED -> DELETED', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.COMPLETED, isDeleted: false })
    reportDetailsService.deleteReportDetails = jest.fn().mockResolvedValue(true)

    await reportService.deleteCompletedReport('r1', 'user1')

    expect(reportDetailsService.deleteReportDetails).toHaveBeenCalledWith('r1', txManager)
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: ReportStatus.COMPLETED,
        newStatus: DELETED_STATUS,
        changedBy: 'user1',
      },
      txManager
    )
  })

  it('throws 404 for a soft-deleted report', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.COMPLETED, isDeleted: true })

    await expect(reportService.deleteCompletedReport('r1', 'user1')).rejects.toMatchObject({
      status: 404,
      message: 'Report r1 not found',
    })

    expect(reportDetailsService.deleteReportDetails).not.toHaveBeenCalled()
    expect(reportStatusHistoryService.recordStatusChange).not.toHaveBeenCalled()
  })

  it('throws 409 when the report is not COMPLETED', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', status: ReportStatus.STARTED, isDeleted: false })

    await expect(reportService.deleteCompletedReport('r1', 'user1')).rejects.toMatchObject({
      status: 409,
      message: 'Report r1 is not in a COMPLETED state',
    })

    expect(reportDetailsService.deleteReportDetails).not.toHaveBeenCalled()
    expect(reportStatusHistoryService.recordStatusChange).not.toHaveBeenCalled()
  })
})

describe('reopenReport', () => {
  let reportService: ReportService
  let reportDetailsService: jest.Mocked<ReportDetailsService>
  let reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService>
  let eventService: jest.Mocked<EventService>
  let stateChangeLog: jest.SpyInstance
  const eventData = {
    eventNumber: 'r1',
    crn: 'X1',
    username: 'user1',
    pdfUrl: 'https://example.test/report.pdf',
  }
  const pages = [
    {
      name: 'sign-your-report',
      questions: [
        { id: 0, value: 'signReportName', answer: 'Jane Doe' },
        { id: 1, value: 'professionalStatus', answer: 'Officer' },
        { id: 2, value: 'otherSignaturePageField', answer: 'retain me' },
      ],
    },
    {
      name: 'other-page',
      questions: [{ id: 0, value: 'someQuestion', answer: 'someAnswer' }],
    },
  ]

  beforeEach(() => {
    stateChangeLog = jest.spyOn(logging, 'logStateChangeEvent').mockImplementation()
    reportService = new ReportService()
    reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
      .reportDetailsService
    reportStatusHistoryService = (
      reportService as unknown as { reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService> }
    ).reportStatusHistoryService
    reportStatusHistoryService.recordStatusChange = jest.fn().mockResolvedValue({ id: 'h1' } as never)
    eventService = {
      sendReportEvent: jest.fn().mockResolvedValue({} as never),
    } as unknown as jest.Mocked<EventService>
  })

  afterEach(() => {
    jest.useRealTimers()
    stateChangeLog.mockRestore()
  })

  it('clears signature fields, records the status change and publishes the reopen event', async () => {
    const submittedAt = new Date('2026-10-28T14:02:00Z')
    reportDetailsService.getReportDetailsByIdForUpdate = jest.fn().mockResolvedValue({
      id: 'r1',
      status: ReportStatus.COMPLETED,
      isDeleted: false,
      submittedAt,
      pages,
    } as never)
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue({ id: 'r1' })

    await reportService.reopenReport('r1', eventService, eventData)

    expect(reportDetailsService.updateReportDetails).toHaveBeenCalledWith(
      'r1',
      {
        status: ReportStatus.STARTED,
        submittedAt: null,
        pages: [
          {
            name: 'sign-your-report',
            questions: [{ id: 2, value: 'otherSignaturePageField', answer: 'retain me' }],
          },
          { name: 'other-page', questions: [{ id: 0, value: 'someQuestion', answer: 'someAnswer' }] },
        ],
      },
      txManager
    )
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledTimes(1)
    expect(reportStatusHistoryService.recordStatusChange).toHaveBeenCalledWith(
      {
        reportId: 'r1',
        previousStatus: ReportStatus.COMPLETED,
        newStatus: ReportStatus.STARTED,
        changedBy: 'user1',
      },
      txManager
    )
    expect(eventService.sendReportEvent).toHaveBeenCalledWith({
      ...eventData,
      reportId: 'r1',
      reportStatus: 'reopened',
    })
    expect(stateChangeLog).toHaveBeenCalledWith('r1', 'user1', ReportStatus.COMPLETED, ReportStatus.STARTED)
    expect(stateChangeLog.mock.invocationCallOrder[0]).toBeGreaterThan(
      eventService.sendReportEvent.mock.invocationCallOrder[0]
    )
  })

  it('reopens reports without a sign page without changing their other pages', async () => {
    const otherPages = [
      {
        name: 'other-page',
        questions: [{ id: 0, value: 'someQuestion', answer: 'someAnswer' }],
      },
    ]
    reportDetailsService.getReportDetailsByIdForUpdate = jest.fn().mockResolvedValue({
      id: 'r1',
      status: ReportStatus.COMPLETED,
      isDeleted: false,
      pages: otherPages,
    } as never)
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue({ id: 'r1' })

    await reportService.reopenReport('r1', eventService, eventData)

    expect(reportDetailsService.updateReportDetails).toHaveBeenCalledWith(
      'r1',
      { status: ReportStatus.STARTED, submittedAt: null, pages: otherPages },
      txManager
    )
  })

  it('restores the report and status history if publishing the reopen event fails', async () => {
    const submittedAt = new Date('2026-10-28T14:02:00Z')
    reportDetailsService.getReportDetailsByIdForUpdate = jest.fn().mockResolvedValue({
      id: 'r1',
      status: ReportStatus.COMPLETED,
      isDeleted: false,
      submittedAt,
      pages,
    } as never)
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue({ id: 'r1' })
    eventService.sendReportEvent.mockRejectedValue(new Error('SNS down'))

    jest.useFakeTimers()
    const result = reportService.reopenReport('r1', eventService, eventData)
    const rejection = expect(result).rejects.toThrow('SNS down')
    await jest.runAllTimersAsync()
    await rejection

    expect(eventService.sendReportEvent).toHaveBeenCalledTimes(3)
    expect(reportDetailsService.updateReportDetails).toHaveBeenLastCalledWith(
      'r1',
      { status: ReportStatus.COMPLETED, submittedAt, pages },
      txManager
    )
    expect(reportStatusHistoryService.removeStatusChange).toHaveBeenCalledWith('h1', txManager)
    expect(stateChangeLog).toHaveBeenCalledWith(
      'r1',
      'user1',
      ReportStatus.COMPLETED,
      ReportStatus.STARTED,
      500,
      'SNS down'
    )
    expect(stateChangeLog).toHaveBeenCalledTimes(1)
    expect(stateChangeLog.mock.invocationCallOrder[0]).toBeGreaterThan(
      reportStatusHistoryService.removeStatusChange.mock.invocationCallOrder[0]
    )
  })

  it.each([
    [null, 404, 'Report missing not found'],
    [{ id: 'r1', isDeleted: true, status: ReportStatus.COMPLETED, pages }, 404, 'Report r1 not found'],
    [{ id: 'r1', isDeleted: false, status: ReportStatus.STARTED, pages }, 409, 'Report r1 is not in a COMPLETED state'],
    [{ id: 'r1', isDeleted: false, status: ReportStatus.LOCKED, pages }, 409, 'Report r1 is not in a COMPLETED state'],
    [
      { id: 'r1', isDeleted: false, status: ReportStatus.COMPLETED, pages: [] },
      409,
      'Completed report r1 has no pages',
    ],
  ])('rejects an invalid report state without updating or publishing', async (report, status, message) => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest.fn().mockResolvedValue(report as never)

    await expect(reportService.reopenReport(report ? 'r1' : 'missing', eventService, eventData)).rejects.toMatchObject({
      status,
      message,
    })

    expect(reportDetailsService.updateReportDetails).not.toHaveBeenCalled()
    expect(reportStatusHistoryService.recordStatusChange).not.toHaveBeenCalled()
    expect(eventService.sendReportEvent).not.toHaveBeenCalled()
  })

  it('does not publish or record history when the report update fails', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest.fn().mockResolvedValue({
      id: 'r1',
      status: ReportStatus.COMPLETED,
      isDeleted: false,
      pages,
    } as never)
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue(null)

    await expect(reportService.reopenReport('r1', eventService, eventData)).rejects.toThrow(
      'Report r1 not found when reopening'
    )

    expect(reportStatusHistoryService.recordStatusChange).not.toHaveBeenCalled()
    expect(eventService.sendReportEvent).not.toHaveBeenCalled()
  })
})

describe('updateReportOffences', () => {
  let reportService: ReportService
  let reportDetailsService: jest.Mocked<ReportDetailsService>

  beforeEach(() => {
    reportService = new ReportService()
    reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
      .reportDetailsService
  })

  it('passes the offences patch to reportDetailsService.updateReportDetails', async () => {
    const offences = {
      mainOffence: { description: 'Theft', code: 'TH68001', date: '2026-01-01' },
      additionalOffences: [],
    }
    const updated = { id: 'r1', offences } as never
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue(updated)

    const result = await reportService.updateReportOffences('r1', offences)

    expect(reportDetailsService.updateReportDetails).toHaveBeenCalledWith('r1', { offences })
    expect(result).toBe(updated)
  })
})

describe('saveReportOffencesIfAbsent', () => {
  let reportService: ReportService
  let reportDetailsService: jest.Mocked<ReportDetailsService>

  const offences = {
    mainOffence: { description: 'Theft', code: 'TH68001', date: '2026-01-01' },
    additionalOffences: [],
  }

  beforeEach(() => {
    reportService = new ReportService()
    reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
      .reportDetailsService
  })

  it('saves the offences inside a locking transaction and returns them when none are stored', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', offences: null, isDeleted: false })
    reportDetailsService.updateReportDetails = jest.fn().mockResolvedValue({ id: 'r1', offences } as never)

    const result = await reportService.saveReportOffencesIfAbsent('r1', offences)

    expect(reportDetailsService.getReportDetailsByIdForUpdate).toHaveBeenCalledWith('r1', txManager)
    expect(reportDetailsService.updateReportDetails).toHaveBeenCalledWith('r1', { offences }, txManager)
    expect(result).toEqual(offences)
  })

  it('returns the stored offences without writing when another request already saved them', async () => {
    const storedOffences = {
      mainOffence: { description: 'Burglary', code: 'BU01001', date: '2026-02-02' },
      additionalOffences: [],
    }
    reportDetailsService.getReportDetailsByIdForUpdate = jest
      .fn()
      .mockResolvedValue({ id: 'r1', offences: storedOffences, isDeleted: false })
    reportDetailsService.updateReportDetails = jest.fn()

    const result = await reportService.saveReportOffencesIfAbsent('r1', offences)

    expect(reportDetailsService.updateReportDetails).not.toHaveBeenCalled()
    expect(result).toEqual(storedOffences)
  })

  it('returns the fetched offences without writing when the report is missing', async () => {
    reportDetailsService.getReportDetailsByIdForUpdate = jest.fn().mockResolvedValue(null)
    reportDetailsService.updateReportDetails = jest.fn()

    const result = await reportService.saveReportOffencesIfAbsent('r1', offences)

    expect(reportDetailsService.updateReportDetails).not.toHaveBeenCalled()
    expect(result).toEqual(offences)
  })
})

describe('hasReportBeenSigned', () => {
  let reportService: ReportService
  let reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService>

  beforeEach(() => {
    reportService = new ReportService()
    reportStatusHistoryService = (
      reportService as unknown as { reportStatusHistoryService: jest.Mocked<ReportStatusHistoryService> }
    ).reportStatusHistoryService
  })

  it('delegates to reportStatusHistoryService.hasEverHadStatus with ReportStatus.COMPLETED', async () => {
    reportStatusHistoryService.hasEverHadStatus = jest.fn().mockResolvedValue(true)

    const result = await reportService.hasReportBeenSigned('r1')

    expect(reportStatusHistoryService.hasEverHadStatus).toHaveBeenCalledWith('r1', ReportStatus.COMPLETED)
    expect(result).toBe(true)
  })

  it('returns false when the report has never been COMPLETED', async () => {
    reportStatusHistoryService.hasEverHadStatus = jest.fn().mockResolvedValue(false)

    const result = await reportService.hasReportBeenSigned('r1')

    expect(result).toBe(false)
  })
})

describe('schemaVersion stamping', () => {
  let reportService: ReportService
  let reportDetailsService: jest.Mocked<ReportDetailsService>

  beforeEach(() => {
    reportService = new ReportService()
    reportDetailsService = (reportService as unknown as { reportDetailsService: jest.Mocked<ReportDetailsService> })
      .reportDetailsService
  })
  const saveField = async (existingPages: unknown[], pageName: string) => {
    const captured: { pages?: unknown } = {}
    reportDetailsService.getReportDetailsById = jest.fn().mockResolvedValue({ id: 'r1', pages: existingPages })
    reportDetailsService.updateReportPages = jest.fn().mockImplementation(async (id_: string, pages: unknown) => {
      captured.pages = pages
      return { id: 'r1', pages }
    })
    await reportService.updateFieldValues('r1', [
      {
        questionId: 0,
        questionValue: 'q1',
        answer: 'a1',
        pageName,
      },
    ])
    return captured.pages as IReportPage[]
  }

  it.each(['risk-analysis', 'sentencing-proposal'])(
    'does not set a schema version on a newly created %s page',
    async pageName => {
      const pages = await saveField([], pageName)

      expect(pages[0]).toEqual({
        name: pageName,
        questions: [{ id: 0, value: 'q1', answer: 'a1' }],
      })
      expect(pages[0].schemaVersion).toBeUndefined()
    }
  )

  it('does not upgrade an existing sentencing proposal page that has no schema version', async () => {
    const pages = await saveField([{ name: 'sentencing-proposal', questions: [] }], 'sentencing-proposal')
    expect(pages[0].schemaVersion).toBeUndefined()
  })

  it('keeps the schema version of an existing v2 sentencing proposal page', async () => {
    const pages = await saveField(
      [{ name: 'sentencing-proposal', schemaVersion: '2', questions: [] }],
      'sentencing-proposal'
    )

    expect(pages[0]).toEqual({
      name: 'sentencing-proposal',
      schemaVersion: '2',
      questions: [{ id: 0, value: 'q1', answer: 'a1' }],
    })
  })
})
