import type { Express } from 'express'
import request from 'supertest'
import appWithAllRoutes from './testutils/appSetup'
import config from '../config'

const mockGetAllReportsPaginated = jest.fn()

jest.mock('../services/reportService', () => {
  return jest.fn().mockImplementation(() => {
    return {
      getAllReportsPaginated: mockGetAllReportsPaginated,
    }
  })
})

let app: Express

beforeEach(() => {
  config.showReportListing = true
  mockGetAllReportsPaginated.mockResolvedValue({ reports: [], total: 0, totalPages: 0, currentPage: 1 })
  app = appWithAllRoutes({})
})

afterEach(() => {
  jest.clearAllMocks()
})

describe('GET /extend-session', () => {
  it('returns 204 so the timeout warning can keep the session alive', () => {
    return request(app).get('/extend-session').expect(204)
  })
})

describe('GET /', () => {
  it('renders list status labels including reopened and deleted reports', async () => {
    mockGetAllReportsPaginated.mockResolvedValue({
      reports: [
        { id: '1', status: 'STARTED', displayStatus: 'IN PROGRESS*', createdAt: new Date() },
        { id: '2', status: 'COMPLETED', displayStatus: 'DELETED', isDeleted: true, createdAt: new Date() },
      ],
      total: 2,
      totalPages: 1,
      currentPage: 1,
    })
    await request(app)
      .get('/')
      .expect(200)
      .expect(res => {
        expect(res.text).toContain('IN PROGRESS*')
        expect(res.text).toContain('DELETED')
      })
  })

  it('should render index page', () => {
    return request(app)
      .get('/')
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('Create a new Pre-Sentence report')
      })
  })

  it('renders the timeout warning with timing derived from the session expiry', () => {
    return request(app)
      .get('/')
      .expect(res => {
        expect(res.text).toContain('data-module="govuk-timeout-warning"')
        expect(res.text).toContain('data-minutes-idle-timeout="118"')
        expect(res.text).toContain('data-minutes-modal-visible="2"')
        expect(res.text).toContain('You are about to be signed out')
        expect(res.text).toContain('govuk-modal-dialogue__header')
        expect(res.text).toContain('Stay signed in')
      })
  })
})
