import express, { Express } from 'express'
import session from 'express-session'
import path from 'path'
import request from 'supertest'
import logger from '../../logger'
import config from '../config'
import nunjucksSetup from '../utils/nunjucksSetup'
import sessionTimeoutRoutes from './sessionTimeout'

jest.mock('../../logger', () => ({
  __esModule: true,
  default: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}))

const mockedLogger = logger as jest.Mocked<typeof logger>

const authSignOutUrl = `${config.apis.hmppsAuth.externalUrl}/sign-out?client_id=${config.apis.hmppsAuth.apiClientId}&redirect_uri=${config.domain}`

function appWithSessionTimeoutRoutes(store?: session.Store): Express {
  const app = express()
  app.set('view engine', 'njk')
  nunjucksSetup(app, path)
  app.use(session({ secret: 'test-secret', resave: false, saveUninitialized: false, store }))
  app.get('/set-session-state', (req, res) => {
    req.session.nowInMinutes = 12345
    res.status(200).end()
  })
  app.get('/get-session-state', (req, res) => {
    res.json({
      returnTo: req.session.returnTo || null,
      timedOut: req.session.timedOut || null,
      connectionLost: req.session.connectionLost || null,
      nowInMinutes: req.session.nowInMinutes || null,
    })
  })
  app.use(sessionTimeoutRoutes())
  app.get('/', (req, res) => {
    res.status(200).send('home')
  })
  return app
}

let app: Express

beforeEach(() => {
  app = appWithSessionTimeoutRoutes()
  jest.clearAllMocks()
})

describe('GET /timed-out', () => {
  it('redirects to the auth sign-out with the same redirect_uri as the sign out button', async () => {
    const res = await request(app).get('/timed-out?returnTo=%2Freport%2F123%2Fproposal').expect(302)
    expect(res.headers.location).toBe(authSignOutUrl)
    expect(mockedLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'Logout', outcome: 'Success', psrId: '123', statusCode: 302 }),
      'User automatically logged out'
    )
  })

  it('replaces the session and stores the returnTo path with the timed out flag', async () => {
    const agent = request.agent(app)
    await agent.get('/set-session-state').expect(200)
    await agent
      .get('/get-session-state')
      .expect({ returnTo: null, timedOut: null, connectionLost: null, nowInMinutes: 12345 })
    await agent.get('/timed-out?returnTo=%2Freport%2F123%2Fproposal').expect(302)
    await agent
      .get('/get-session-state')
      .expect({ returnTo: '/report/123/proposal', timedOut: true, connectionLost: null, nowInMinutes: null })
  })

  it('stores the service root when returnTo is unsafe', async () => {
    const agent = request.agent(app)
    await agent.get('/timed-out?returnTo=%2F%2Fevil.example.com').expect(302)
    await agent
      .get('/get-session-state')
      .expect({ returnTo: '/', timedOut: true, connectionLost: null, nowInMinutes: null })
  })

  it('stores the service root when returnTo is the autherror page', async () => {
    const agent = request.agent(app)
    await agent.get('/timed-out?returnTo=%2Fautherror').expect(302)
    await agent
      .get('/get-session-state')
      .expect({ returnTo: '/', timedOut: true, connectionLost: null, nowInMinutes: null })
  })

  it('stores the connectionLost flag alongside the timed out state', async () => {
    const agent = request.agent(app)
    await agent.get('/timed-out?returnTo=%2Freport%2F123%2Fproposal&connectionLost=true').expect(302)
    await agent
      .get('/get-session-state')
      .expect({ returnTo: '/report/123/proposal', timedOut: true, connectionLost: true, nowInMinutes: null })
  })

  it('forwards session regeneration errors instead of redirecting to auth', async () => {
    const store = new session.MemoryStore()
    store.destroy = (sid, callback) => callback?.(new Error('session store failure'))
    const failingApp = appWithSessionTimeoutRoutes(store)
    const res = await request(failingApp).get('/timed-out?returnTo=%2Freport%2F123%2Fproposal')
    expect(res.status).toBe(500)
    expect(mockedLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'Logout', outcome: 'Failure', psrId: '123', statusCode: 500 }),
      'Automatic logout failed'
    )
  })
})

describe('GET / after the auth sign-out round trip', () => {
  it('redirects to the timed out page with the stored returnTo and clears the flag', async () => {
    const agent = request.agent(app)
    await agent.get('/timed-out?returnTo=%2Freport%2F123%2Fproposal').expect(302)
    const res = await agent.get('/').expect(302)
    expect(res.headers.location).toBe('/timed-out?signedOut=true&returnTo=%2Freport%2F123%2Fproposal')
    await agent
      .get('/get-session-state')
      .expect({ returnTo: '/report/123/proposal', timedOut: null, connectionLost: null, nowInMinutes: null })
  })

  it('passes through to the next handler when the session has not timed out', () => {
    return request(app).get('/').expect(200, 'home')
  })

  it('redirects straight to the returnTo path when the connection was lost before the timeout', async () => {
    const agent = request.agent(app)
    await agent.get('/timed-out?returnTo=%2Freport%2F123%2Fproposal&connectionLost=true').expect(302)
    const res = await agent.get('/').expect(302)
    expect(res.headers.location).toBe('/report/123/proposal')
    await agent
      .get('/get-session-state')
      .expect({ returnTo: '/report/123/proposal', timedOut: null, connectionLost: null, nowInMinutes: null })
  })
})

describe('GET /timed-out?signedOut=true', () => {
  it('renders the signed out page with the inactivity explanation', () => {
    return request(app)
      .get('/timed-out?signedOut=true')
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('You have been signed out')
        expect(res.text).toContain(
          'You have been signed out due to 2 hours of inactivity. Your work has been saved but you will need to sign back in to resume your report.'
        )
        expect(res.text).toContain('Sign in')
      })
  })

  it('renders the content in a two thirds grid column', () => {
    return request(app)
      .get('/timed-out?signedOut=true')
      .expect(res => {
        expect(res.text).toContain('govuk-grid-column-two-thirds')
      })
  })

  it('links the sign in button to the returnTo path', () => {
    return request(app)
      .get('/timed-out?signedOut=true&returnTo=%2Freport%2F123%2Fproposal')
      .expect(res => {
        expect(res.text).toContain('data-qa="sign-in" href="/report/123/proposal"')
      })
  })

  it('falls back to the service root when returnTo is an absolute URL', () => {
    return request(app)
      .get('/timed-out?signedOut=true&returnTo=https%3A%2F%2Fevil.example.com')
      .expect(res => {
        expect(res.text).not.toContain('evil.example.com')
        expect(res.text).toContain('data-qa="sign-in" href="/"')
      })
  })

  it('falls back to the service root when returnTo is protocol-relative', () => {
    return request(app)
      .get('/timed-out?signedOut=true&returnTo=%2F%2Fevil.example.com')
      .expect(res => {
        expect(res.text).not.toContain('evil.example.com')
        expect(res.text).toContain('data-qa="sign-in" href="/"')
      })
  })

  it.each(['/autherror', '/authError', '/timed-out', '/sign-in', '/sign-out'])(
    'falls back to the service root when returnTo is the non-content path %s',
    path => {
      return request(app)
        .get(`/timed-out?signedOut=true&returnTo=${encodeURIComponent(path)}`)
        .expect(res => {
          expect(res.text).toContain('data-qa="sign-in" href="/"')
        })
    }
  )

  it('falls back to the service root when returnTo is missing', () => {
    return request(app)
      .get('/timed-out?signedOut=true')
      .expect(res => {
        expect(res.text).toContain('data-qa="sign-in" href="/"')
      })
  })

  it('does not render the timeout warning modal on the timed out page', () => {
    return request(app)
      .get('/timed-out?signedOut=true')
      .expect(res => {
        expect(res.text).not.toContain('data-module="govuk-timeout-warning"')
      })
  })
})
