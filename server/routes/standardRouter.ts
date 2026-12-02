import { Router, Request } from 'express'
import { telemetryMiddleware } from '@ministryofjustice/hmpps-azure-telemetry'
import { csrfSynchronisedProtection } from '../utils/csrf'

import auth from '../authentication/auth'
import config from '../config'

import tokenVerifier from '../data/tokenVerification'
import setUpAuthentication from '../middleware/setUpAuthentication'
import authorisationMiddleware from '../middleware/authorisationMiddleware'
import populateCurrentUser from '../middleware/populateCurrentUser'
import psrRoutes from './psr'

import type UserService from '../services/userService'
import ReportService from '../services/reportService'
import PreSentenceToDeliusService from '../services/preSentenceToDeliusService'
import EventService from '../services/eventService'
import HmppsAuthClient from '../data/hmppsAuthClient'
import { createRedisClient } from '../data/redisClient'
import TokenStore from '../data/tokenStore'
import logger from '../../logger'

const testMode = process.env.NODE_ENV === 'test'

export default function standardRouter(userService: UserService): Router {
  const router = Router({ mergeParams: true })
  const reportService = new ReportService()

  logger.info('StandardRouter: Initializing services for PSR routes')

  // Initialize PreSentenceToDeliusService
  const hmppsAuthClient = new HmppsAuthClient(new TokenStore(createRedisClient()))
  const preSentenceToDeliusService = new PreSentenceToDeliusService(hmppsAuthClient)

  // Initialize EventService
  logger.info('StandardRouter: Creating EventService instance')
  const eventService = new EventService()
  logger.info('StandardRouter: EventService instance created, passing to PSR routes')

  if (!testMode) {
    router.use(setUpAuthentication())
    router.use(authorisationMiddleware())
    router.use(auth.authenticationMiddleware(tokenVerifier))
    router.use(csrfSynchronisedProtection)
    
    // Telemetry enrichment - adds user metadata; userUuid (auto) and authSource, to spans
    router.use(
      telemetryMiddleware.addUserMetadataToTelemetry({
        getAttributes: (req: Request) => ({
          authSource: req.user?.authSource,
        }),
      })
    )
  }

  router.use((req, res, next) => {
    res.locals.nonce = config.nonce
    if (typeof req.csrfToken === 'function') {
      res.locals.csrfToken = req.csrfToken()
    }
    next()
  })

  router.use(populateCurrentUser(userService))
  router.use(psrRoutes(reportService, preSentenceToDeliusService, eventService))

  return router
}
