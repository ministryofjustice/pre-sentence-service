import express, { Express, NextFunction, Request, Response } from 'express'
import session from 'express-session'
import path from 'path'
import request from 'supertest'
import logger from '../../logger'
import config from '../config'
import nunjucksSetup from '../utils/nunjucksSetup'
import setUpAuthentication, { handleSignInCallbackResult, handleSignOut } from './setUpAuthentication'

jest.mock('../../logger', () => ({
  __esModule: true,
  default: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}))

const mockedLogger = logger as jest.Mocked<typeof logger>

function appWithAuthRoutes(): Express {
  const app = express()
  app.set('view engine', 'njk')
  nunjucksSetup(app, path)
  app.use(session({ secret: 'test-secret', resave: false, saveUninitialized: false }))
  app.use(setUpAuthentication())
  return app
}

describe('GET /autherror', () => {
  it('renders the authorisation error page with a 401', () => {
    return request(appWithAuthRoutes())
      .get('/autherror')
      .expect(401)
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('Authorisation Error')
        expect(res.text).toContain('You are not authorised to use this application.')
      })
  })

  it('does not render the timeout warning modal or fallback banner', () => {
    return request(appWithAuthRoutes())
      .get('/autherror')
      .expect(res => {
        expect(res.text).not.toContain('data-module="govuk-timeout-warning"')
        expect(res.text).not.toContain('For your security, we will sign you out')
      })
  })
})

describe('handleSignInCallbackResult', () => {
  let req: Request
  let res: Response
  let next: NextFunction

  beforeEach(() => {
    req = {
      session: {},
      logIn: jest.fn((user, cb) => {
        req.session = {} as typeof req.session
        cb(null)
      }),
    } as unknown as Request
    res = { redirect: jest.fn(), clearCookie: jest.fn() } as unknown as Response
    next = jest.fn()
  })

  it('restarts the sign-in flow when authentication fails and no retry is in progress', () => {
    handleSignInCallbackResult(req, res, next)(null, false)

    expect(req.session.authRetry).toBe(true)
    expect(res.redirect).toHaveBeenCalledWith('/sign-in')
  })

  it('redirects to the authorisation error page when authentication fails a second time', () => {
    req.session.authRetry = true

    handleSignInCallbackResult(req, res, next)(null, false)

    expect(req.session.authRetry).toBeUndefined()
    expect(res.redirect).toHaveBeenCalledWith('/autherror')
  })

  it('logs the user in and redirects to the stored returnTo on success', () => {
    req.session.returnTo = '/report/123/proposal'
    const user = { userUuid: '11111111-1111-1111-1111-111111111111', authSource: 'delius' } as Express.User

    handleSignInCallbackResult(req, res, next)(null, user)

    expect(req.logIn).toHaveBeenCalledWith(user, expect.any(Function))
    expect(res.redirect).toHaveBeenCalledWith('/report/123/proposal')
  })

  it('clears any retry flag on successful sign-in', () => {
    req.session.authRetry = true
    const user = { userUuid: '11111111-1111-1111-1111-111111111111', authSource: 'delius' } as Express.User

    handleSignInCallbackResult(req, res, next)(null, user)

    expect(req.session.authRetry).toBeUndefined()
    expect(res.redirect).toHaveBeenCalledWith('/')
  })

  it('forwards passport errors to the error handler', () => {
    const error = new Error('token exchange failed')

    handleSignInCallbackResult(req, res, next)(error, false)

    expect(next).toHaveBeenCalledWith(error)
    expect(res.redirect).not.toHaveBeenCalled()
  })
})

describe('handleSignOut', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('logs a successful logout with the pre-logout UUID and redirects', () => {
    const req = {
      user: { username: 'A1234BC', userUuid: 'uuid-1', authSource: 'delius' },
      originalUrl: '/psr/r1/offence-analysis',
      headers: {},
      session: {
        destroy: jest.fn(callback => callback(null)),
      },
      // Passport clears req.user before invoking callback in v0.7+
      logout: jest.fn(callback => {
        req.user = undefined
        callback(null)
      }),
    } as unknown as Request
    const res = { redirect: jest.fn() } as unknown as Response
    const next = jest.fn() as jest.MockedFunction<NextFunction>

    handleSignOut(req, res, next)

    const authSignOutUrl = `${config.apis.hmppsAuth.externalUrl}/sign-out?client_id=${config.apis.hmppsAuth.apiClientId}&redirect_uri=${config.domain}`
    expect(res.redirect).toHaveBeenCalledWith(authSignOutUrl)
    expect(mockedLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'Logout', outcome: 'Success', userId: 'uuid-1', psrId: 'r1', statusCode: 302 }),
      'User logged out'
    )
    expect(next).not.toHaveBeenCalled()
  })

  it('logs a logout failure when req.logout errors', () => {
    const err = new Error('logout failed')
    const req = {
      user: { username: 'A1234BC', userUuid: 'uuid-1', authSource: 'delius' },
      originalUrl: '/psr/r1/offence-analysis',
      headers: {},
      session: { destroy: jest.fn() },
      logout: jest.fn(callback => callback(err)),
    } as unknown as Request
    const res = { redirect: jest.fn() } as unknown as Response
    const next = jest.fn() as jest.MockedFunction<NextFunction>

    handleSignOut(req, res, next)

    expect(mockedLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'Logout', outcome: 'Failure', userId: 'uuid-1', psrId: 'r1', statusCode: 500 }),
      'User logout failed'
    )
    expect(next).toHaveBeenCalledWith(err)
    expect(res.redirect).not.toHaveBeenCalled()
  })
})
