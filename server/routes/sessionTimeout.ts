import express, { Router } from 'express'
import config from '../config'
import formatDuration from '../utils/formatDuration'
import { readReturnToCookie, safeReturnTo, writeReturnToCookie } from '../utils/returnTo'
import { AuditAction, AuditOutcome, extractPsrId, extractPsrIdFromRequest, logAuditEvent } from '../utils/logging'

export default function sessionTimeoutRoutes(): Router {
  const router = express.Router()

  router.get('/', (req, res, next) => {
    const cookie = readReturnToCookie(req)
    if (req.session?.timedOut || cookie?.timedOut) {
      const returnTo = safeReturnTo(req.session?.returnTo || cookie?.returnTo)
      const connectionLost = req.session?.connectionLost || cookie?.connectionLost
      if (req.session) {
        delete req.session.timedOut
        delete req.session.connectionLost
      }
      writeReturnToCookie(res, returnTo)
      if (connectionLost) {
        res.redirect(returnTo)
        return
      }
      res.redirect(`/timed-out?signedOut=true&returnTo=${encodeURIComponent(returnTo)}`)
      return
    }
    next()
  })

  router.get('/timed-out', (req, res, next) => {
    res.locals.nonce = config.nonce
    const returnTo = safeReturnTo(req.query.returnTo)

    if (req.query.signedOut === 'true') {
      res.render('timedOut', {
        signInUrl: returnTo,
        inactivityDuration: formatDuration(config.session.expiryMinutes),
      })
      return
    }

    const connectionLost = req.query.connectionLost === 'true'
    const authSignOutUrl = `${config.apis.hmppsAuth.externalUrl}/sign-out?client_id=${config.apis.hmppsAuth.apiClientId}&redirect_uri=${config.domain}`
    const psrId = extractPsrId(returnTo) === 'unknown' ? extractPsrIdFromRequest(req) : extractPsrId(returnTo)
    writeReturnToCookie(res, returnTo, { timedOut: true, connectionLost })
    const auditLogout = (outcome: string, statusCode: number, responseMessage: string): void => {
      logAuditEvent(
        req,
        { psrId, action: AuditAction.Logout, outcome, statusCode, responseMessage },
        outcome === AuditOutcome.Success ? 'User automatically logged out' : 'Automatic logout failed'
      )
    }
    const redirect = () => {
      auditLogout(AuditOutcome.Success, 302, 'User session timed out and logged out successfully')
      res.redirect(authSignOutUrl)
    }
    if (req.session) {
      req.session.regenerate(err => {
        if (err) {
          auditLogout(AuditOutcome.Failure, 500, err.message || 'Failed to regenerate session during automatic logout')
          next(err)
          return
        }
        if (req.session) {
          req.session.timedOut = true
          req.session.returnTo = returnTo
          if (connectionLost) {
            req.session.connectionLost = true
          }
        }
        redirect()
      })
    } else {
      redirect()
    }
  })

  return router
}
