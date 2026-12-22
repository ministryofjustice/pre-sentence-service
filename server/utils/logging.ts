import config from '../config'
import logger from '../../logger'
import type { Request } from 'express'
import { readReturnToCookie } from './returnTo'

// This file is used for defining constants and utility functions for logging purposes

export const LogEvent = {
  RequestFailed: 'request_failed',
  ValidationFailed: 'validation_failed',
  AccessDenied: 'access_denied',
  DependencyFailed: 'dependency_failed',
  DependencyRetry: 'dependency_retry',
} as const

export const LogDependency = {
  Redis: 'redis',
  Postgres: 'postgres',
  Gotenberg: 'gotenberg',
  Sns: 'sns',
  HmppsAuth: 'hmpps_auth',
  PreSentenceToDelius: 'pre_sentence_to_delius',
  Delius: 'delius',
  SourcesOfInformation: 'sources_of_information',
} as const

export const LogOperation = {
  Connect: 'connect',
  RenderPdf: 'render_pdf',
  Publish: 'publish',
  GetDefendantDetails: 'get_defendant_details',
  GetOffences: 'get_offences',
  GetSourcesOfInformation: 'get_sources_of_information',
} as const

export const AccessDeniedReason = {
  AuthSourceNotAllowed: 'auth_source_not_allowed',
  AuthSourceOrRoleNotAllowed: 'auth_source_or_role_not_allowed',
} as const

export const LogHttpMethod = {
  Get: 'GET',
  Post: 'POST',
} as const

export const ErrorType = {
  Authentication: 'authentication',
  ClientError: 'client_error',
  ServerError: 'server_error',
  Unknown: 'unknown',
} as const

export function classifyError(error: { status?: number }): string {
  if (error.status === 401 || error.status === 403) return ErrorType.Authentication
  if (error.status && error.status >= 400 && error.status < 500) return ErrorType.ClientError
  if (error.status && error.status >= 500) return ErrorType.ServerError
  return ErrorType.Unknown
}

export function extractEnvironment(): string {
  const targetUrl = config.domain
  if (targetUrl.includes('localhost')) return 'local'
  if (targetUrl.includes('-dev.')) return 'dev'
  if (targetUrl.includes('-preprod.')) return 'preprod'
  if (targetUrl.includes('.hmpps.service.justice.gov.uk')) return 'prod'
  return 'local-fallback'
}

export const AuditAction = {
  Access: 'Access',
  Logout: 'Logout',
  ReportEdit: 'Report edit',
  StateChange: 'State change',
} as const

export const AuditOutcome = {
  Success: 'Success',
  Failure: 'Failure',
} as const

export interface AuditFieldDetails {
  persisted: string[]
  dropped: string[]
}

export interface AuditLogFields extends Partial<AuditFieldDetails> {
  auditEvent: 'psr_business_transaction'
  userId: string
  timestamp: string
  psrId: string
  action: (typeof AuditAction)[keyof typeof AuditAction]
  outcome: string
  statusCode: number
  responseMessage: string
  pageTitle?: string
  sectionTitle?: string
}

export interface AuditLogInput extends Partial<AuditFieldDetails> {
  userId: string
  psrId: string
  action: (typeof AuditAction)[keyof typeof AuditAction]
  outcome: string
  statusCode: number
  responseMessage: string
  pageTitle?: string
  sectionTitle?: string
}

export type AuditEventInput = Omit<AuditLogInput, 'userId'> & { userId?: string }

export function auditResponseMessage(statusCode: number, error?: Error): string {
  if (statusCode >= 500) return 'Unexpected server error'
  return error?.message || 'Request failed'
}

export function createAuditLogFields(input: AuditLogInput, timestamp = new Date()): AuditLogFields {
  return {
    auditEvent: 'psr_business_transaction',
    ...input,
    timestamp: timestamp.toISOString(),
  }
}

export type AuditSeverity = 'debug' | 'info' | 'error'

export function logAtSeverity(severity: AuditSeverity, fields: object, message: string): void {
  switch (severity) {
    case 'debug':
      logger.debug(fields, message)
      return
    case 'error':
      logger.error(fields, message)
      return
    default:
      logger.info(fields, message)
  }
}

export function auditSeverity(statusCode: number, outcome: string): AuditSeverity {
  if (statusCode >= 400) return 'error'

  const isExpectedRedirectFailure = outcome === AuditOutcome.Failure && statusCode >= 300 && statusCode < 400

  if (outcome === AuditOutcome.Failure && !isExpectedRedirectFailure) return 'error'

  return 'info'
}

export function logAuditEvent(req: Request, input: AuditEventInput, message: string): void
export function logAuditEvent(fields: AuditLogFields, message: string): void
export function logAuditEvent(
  reqOrFields: Request | AuditLogFields,
  inputOrMessage: AuditEventInput | string,
  message?: string
): void {
  let fields: AuditLogFields

  if ('auditEvent' in reqOrFields) {
    fields = reqOrFields
  } else {
    const requestUser = reqOrFields.user as (Express.User & { username?: string }) | undefined
    const derivedUserId = requestUser?.userUuid || requestUser?.username || 'system'
    const input = inputOrMessage as AuditEventInput
    const { userId: explicitUserId, ...eventInput } = input
    fields = createAuditLogFields({ userId: explicitUserId || derivedUserId, ...eventInput })
  }

  const logMessage = typeof inputOrMessage === 'string' ? inputOrMessage : (message as string)
  logAtSeverity(auditSeverity(fields.statusCode, fields.outcome), fields, logMessage)
}

export function logReportEditEvent(
  req: Request,
  psrId: string,
  pageTitle: string,
  statusCode: number,
  responseMessage: string,
  userId?: string,
  sectionTitle?: string,
  fieldDetails?: AuditFieldDetails
): void {
  logAuditEvent(
    req,
    {
      userId,
      psrId,
      action: AuditAction.ReportEdit,
      outcome: statusCode >= 400 ? AuditOutcome.Failure : AuditOutcome.Success,
      statusCode,
      responseMessage,
      pageTitle,
      sectionTitle,
      ...fieldDetails,
    },
    'PSR report edit'
  )
}

export function logStateChangeEvent(
  psrId: string,
  userId: string,
  previousStatus: unknown,
  newStatus: unknown,
  statusCode = 200,
  responseMessage = 'Report state changed successfully'
): void {
  const statusValue = (status: unknown): string => (status === null || status === undefined ? 'NULL' : String(status))

  const fields = createAuditLogFields({
    userId,
    psrId,
    action: AuditAction.StateChange,
    outcome: `${statusValue(previousStatus)} to ${statusValue(newStatus)}`,
    statusCode,
    responseMessage,
  })

  if (statusCode >= 400) logger.error(fields, 'PSR report state change')
  else logger.info(fields, 'PSR report state change')
}

export function getAuditUserId(req: Request): string {
  const user = req.user as (Express.User & { username?: string }) | undefined
  return user?.userUuid || user?.username || 'system'
}

export function extractPsrId(value: unknown): string {
  if (typeof value !== 'string') return 'unknown'
  const match = value.match(/(?:\/psr\/|\/report\/)([^/?#]+)/)
  return match?.[1] ? decodeURIComponent(match[1]) : 'unknown'
}

export function extractPsrIdFromRequest(req: Request): string {
  const candidates = [req.session?.returnTo, readReturnToCookie(req)?.returnTo, req.originalUrl, req.headers.referer]

  for (const candidate of candidates) {
    const psrId = extractPsrId(candidate)
    if (psrId !== 'unknown') return psrId
  }

  return 'unknown'
}
