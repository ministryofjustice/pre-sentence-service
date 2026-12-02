import Agent, { HttpsAgent } from 'agentkeepalive'
import superagent from 'superagent'

import type HmppsAuthClient from '../data/hmppsAuthClient'
import type { DefendantDetails, OffenceDetails } from '../@types/preSentenceToDelius'

import config from '../config'
import logger from '../../logger'
import { extractEnvironment, LogDependency, LogEvent, LogHttpMethod } from '../utils/logging'
import sanitise from '../sanitisedError'
import { HttpError } from 'http-errors'
import { ensureError } from '../utils/errorHandling'

export interface IContextAddress {
  noFixedAbode: boolean
  buildingName: string
  addressNumber: number
  streetName: string
  town: string
  district: string
  county: string
  postcode: string
}

export interface IContextOffence {
  description: string
}

export interface IContext {
  crn: string
  name: {
    forename: string
    surname: string
    middleName: string
  }
  dateOfBirth: string
  pnc: string
  address: IContextAddress
  mainOffence: {
    description: string
  }
  otherOffences: Array<IContextOffence>
  court: {
    name: string
    localJusticeArea: {
      name: string
    }
  }
}

export default class PreSentenceToDeliusService {
  constructor(private readonly hmppsAuthClient: HmppsAuthClient) {}

  private apiUrl = config.apis.preSentenceToDeliusApi.url

  async getApiClientToken(): Promise<string> {
    return this.hmppsAuthClient.getApiClientToken()
  }

  private clientGetBuilder() {
    const timeoutSpec = {
      response: config.apis.preSentenceToDeliusApi.timeout.response,
      deadline: config.apis.preSentenceToDeliusApi.timeout.deadline,
    }

    const agentOptions = {
      maxSockets: config.apis.preSentenceToDeliusApi.agent.maxSockets,
      maxFreeSockets: config.apis.preSentenceToDeliusApi.agent.maxFreeSockets,
      freeSocketTimeout: config.apis.preSentenceToDeliusApi.agent.freeSocketTimeout,
    }

    const keepaliveAgent = this.apiUrl.startsWith('https') ? new HttpsAgent(agentOptions) : new Agent(agentOptions)

    return async ({
      path = '',
      query = '',
      headers = {},
      responseType = '',
      raw = false,
      timeout = timeoutSpec,
    } = {}) => {
      const time = new Date().getTime()
      try {
        let retryAttempt = 0
        const clientToken = await this.getApiClientToken()
        const result = await superagent
          .get(path)
          .agent(keepaliveAgent)
          .retry(2, (err, res) => {
            retryAttempt++

            if (err) {
              logger.warn(
                {
                  event: LogEvent.DependencyRetry,
                  dependency: LogDependency.PreSentenceToDelius,
                  attempt: retryAttempt,
                  message: err.message,
                  errorCode: err.code,
                  statusCode: err.status,
                },
                'PreSentenceToDeliusService: Retry attempt after error'
              )
            }
            return undefined
          })
          .query(query)
          .set('Authorization', `Bearer ${clientToken}`)
          .set(headers)
          .responseType(responseType)
          .timeout(timeout)

        const durationMillis = Math.ceil(new Date().getTime() - time)
        logger.debug(
          { durationMillis },
          'PreSentenceToDeliusService: Client GET using clientId credentials'
        )

        return raw ? result : result.body
      } catch (error) {
        const err = ensureError(error)
        const environment = extractEnvironment()

        logger.error(
          {
            event: LogEvent.DependencyFailed,
            dependency: LogDependency.PreSentenceToDelius,
            httpMethod: LogHttpMethod.Get,
            statusCode: err.status,
            errorName: err.name,
            message: err.message,
            environment,
          },
          'Failed to retrieve data from Pre-Sentence to Delius'
        )

        throw err
      }
    }
  }

  private client = this.clientGetBuilder()

  async getContext(reportId: string) {
    const path = `${this.apiUrl}/context/${reportId}`
    return this.client({ path })
  }

  async getDefendantDetails(psrUuid: string): Promise<DefendantDetails> {
    const path = `${this.apiUrl}/report/${psrUuid}/defendant-details`
    return this.client({ path }) as Promise<DefendantDetails>
  }

  async getOffences(psrUuid: string): Promise<OffenceDetails> {
    const defendantDetails = await this.getDefendantDetails(psrUuid)
    const path = `${this.apiUrl}/case/${defendantDetails.crn}/event/${defendantDetails.eventNumber}/offences`
    return this.client({ path }) as Promise<OffenceDetails>
  }
}
