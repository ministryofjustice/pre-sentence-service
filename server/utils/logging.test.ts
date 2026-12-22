import logger from '../../logger'
import {
  AuditAction,
  AuditOutcome,
  auditResponseMessage,
  auditSeverity,
  createAuditLogFields,
  logAtSeverity,
  logAuditEvent,
  logStateChangeEvent,
} from './logging'

jest.mock('../../logger', () => ({
  __esModule: true,
  default: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}))

const mockedLogger = logger as jest.Mocked<typeof logger>

describe('PSR audit logging', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('creates a structured audit event with an ISO timestamp', () => {
    const timestamp = new Date('2026-12-08T12:30:00.000Z')

    const fields = createAuditLogFields(
      {
        userId: 'A1234BC',
        psrId: 'report-123',
        action: AuditAction.Access,
        outcome: AuditOutcome.Success,
        statusCode: 200,
        responseMessage: 'Report accessed',
        pageTitle: 'Defendant details',
        sectionTitle: 'Personal details',
      },
      timestamp
    )

    expect(fields).toEqual({
      auditEvent: 'psr_business_transaction',
      userId: 'A1234BC',
      timestamp: '2026-12-08T12:30:00.000Z',
      psrId: 'report-123',
      action: 'Access',
      outcome: 'Success',
      statusCode: 200,
      responseMessage: 'Report accessed',
      pageTitle: 'Defendant details',
      sectionTitle: 'Personal details',
    })
  })

  it('logs successful audit events at info level', () => {
    const req = { user: { userUuid: 'A1234BC', authSource: 'delius', token: 'token' } } as never

    logAuditEvent(
      req,
      {
        psrId: 'report-123',
        action: AuditAction.StateChange,
        outcome: 'In progress to Completed',
        statusCode: 200,
        responseMessage: 'Report submitted',
      },
      'PSR state change'
    )

    expect(mockedLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        auditEvent: 'psr_business_transaction',
        userId: 'A1234BC',
        psrId: 'report-123',
        action: AuditAction.StateChange,
        outcome: 'In progress to Completed',
      }),
      'PSR state change'
    )
    expect(mockedLogger.error).not.toHaveBeenCalled()
  })

  it('logs failure audit events at error level', () => {
    const req = { user: { userUuid: 'A1234BC', authSource: 'delius', token: 'token' } } as never

    logAuditEvent(
      req,
      {
        psrId: 'report-123',
        action: AuditAction.ReportEdit,
        outcome: AuditOutcome.Failure,
        statusCode: 500,
        responseMessage: 'Failed to save report',
      },
      'PSR report edit failed'
    )

    expect(mockedLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        auditEvent: 'psr_business_transaction',
        userId: 'A1234BC',
        psrId: 'report-123',
        action: AuditAction.ReportEdit,
        outcome: AuditOutcome.Failure,
        statusCode: 500,
      }),
      'PSR report edit failed'
    )
    expect(mockedLogger.info).not.toHaveBeenCalled()
  })

  it('logs state changes with database previous and new status values', () => {
    logStateChangeEvent('report-123', 'A1234BC', 'IN_PROGRESS', 'COMPLETED')

    expect(mockedLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        auditEvent: 'psr_business_transaction',
        userId: 'A1234BC',
        psrId: 'report-123',
        action: 'State change',
        outcome: 'IN_PROGRESS to COMPLETED',
        statusCode: 200,
      }),
      'PSR report state change'
    )
  })

  it('prefers the user UUID over the username when both are present', () => {
    const req = { user: { username: 'A1234BC', userUuid: 'uuid-1', authSource: 'delius', token: 'token' } } as never

    logAuditEvent(
      req,
      {
        psrId: 'report-123',
        action: AuditAction.Access,
        outcome: AuditOutcome.Success,
        statusCode: 200,
        responseMessage: 'ok',
      },
      'PSR report accessed'
    )

    expect(mockedLogger.info).toHaveBeenCalledWith(expect.objectContaining({ userId: 'uuid-1' }), 'PSR report accessed')
  })

  it('uses the error message for client errors and a generic message for server errors', () => {
    expect(auditResponseMessage(404, new Error('Report not found'))).toBe('Report not found')
    expect(auditResponseMessage(409, new Error('Report state conflict'))).toBe('Report state conflict')
    expect(auditResponseMessage(418)).toBe('Request failed')
    expect(auditResponseMessage(503, new Error('db connection refused'))).toBe('Unexpected server error')
  })

  it('selects audit severity from status code and outcome', () => {
    expect(auditSeverity(302, AuditOutcome.Failure)).toBe('info')
    expect(auditSeverity(400, AuditOutcome.Failure)).toBe('error')
    expect(auditSeverity(500, AuditOutcome.Failure)).toBe('error')
    expect(auditSeverity(200, AuditOutcome.Success)).toBe('info')
  })

  it('routes log output through the shared severity helper', () => {
    logAtSeverity('debug', { a: 1 }, 'debug message')
    logAtSeverity('info', { a: 2 }, 'info message')
    logAtSeverity('error', { a: 3 }, 'error message')

    expect(mockedLogger.debug).toHaveBeenCalledWith({ a: 1 }, 'debug message')
    expect(mockedLogger.info).toHaveBeenCalledWith({ a: 2 }, 'info message')
    expect(mockedLogger.error).toHaveBeenCalledWith({ a: 3 }, 'error message')
  })
})
