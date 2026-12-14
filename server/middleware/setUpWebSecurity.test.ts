import express from 'express'
import request from 'supertest'

jest.mock('../config', () => ({
  __esModule: true,
  default: {
    nonce: 'test-nonce',
    features: { richTextEditor: true, smartSurvey: true },
    wproofreader: {
      bundleUrl: 'https://spellcheck.example.com/wscservice/wscbundle/wscbundle.js',
      host: 'spellcheck.example.com',
    },
  },
}))

import config from '../config'
import setUpWebSecurity from './setUpWebSecurity'

describe('setUpWebSecurity CSP gating', () => {
  const buildApp = () => {
    const app = express()
    app.use(setUpWebSecurity())
    app.get('/', (_req, res) => {
      res.send('ok')
    })
    return app
  }

  afterEach(() => {
    // restore defaults between tests
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(config as any).features.richTextEditor = true
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(config as any).features.smartSurvey = true
  })

  it('includes the WProofreader host in CSP when the flag is ON', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(config as any).features.richTextEditor = true
    const res = await request(buildApp()).get('/')
    const csp = res.headers['content-security-policy'] || ''
    expect(csp).toContain('spellcheck.example.com')
    expect(csp).toContain('wss://spellcheck.example.com')
  })

  it('omits the WProofreader host from CSP when the flag is OFF', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(config as any).features.richTextEditor = false
    const res = await request(buildApp()).get('/')
    const csp = res.headers['content-security-policy'] || ''
    expect(csp).not.toContain('spellcheck.example.com')
    expect(csp).not.toContain('wss://')
  })

  it('includes the Smart Survey hosts in CSP when the flag is ON', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(config as any).features.smartSurvey = true
    const res = await request(buildApp()).get('/')
    const csp = res.headers['content-security-policy'] || ''
    expect(csp).toContain('embed.smartsurvey.io')
    expect(csp).toContain('*.smartsurvey.io')
    expect(csp).toContain('*.smartsurvey.co.uk')
    expect(csp).toMatch(/script-src[^;]*embed\.smartsurvey\.io/)
    expect(csp).toMatch(/script-src[^;]*'sha256-GUQ5ad8JK5KmEWmROf3LZd9ge94daqNvd8xy9YS1iDw='/)
    expect(csp).toMatch(/connect-src[^;]*embed\.smartsurvey\.io/)
    expect(csp).toMatch(/connect-src[^;]*cdn\.jsdelivr\.net/)
    expect(csp).toMatch(/frame-src[^;]*embed\.smartsurvey\.io/)
    expect(csp).toMatch(/style-src[^;]*'sha256-zVz\/UTsO9ClSTEmrYnH6iPML\/CpvgjPDGSw3j9jbPSA='/)
    expect(csp).toMatch(/style-src[^;]*fonts\.googleapis\.com/)
    expect(csp).toMatch(/font-src[^;]*fonts\.gstatic\.com/)
  })

  it('omits the Smart Survey hosts from CSP when the flag is OFF', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(config as any).features.smartSurvey = false
    const res = await request(buildApp()).get('/')
    const csp = res.headers['content-security-policy'] || ''
    expect(csp).not.toContain('smartsurvey')
    expect(csp).not.toContain('sha256-zVz/UTsO9ClSTEmrYnH6iPML/CpvgjPDGSw3j9jbPSA=')
    expect(csp).not.toContain('sha256-GUQ5ad8JK5KmEWmROf3LZd9ge94daqNvd8xy9YS1iDw=')
    expect(csp).not.toContain('fonts.googleapis.com')
    expect(csp).not.toContain('fonts.gstatic.com')
    expect(csp).not.toContain('cdn.jsdelivr.net')
  })
})
