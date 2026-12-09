import express from 'express'
import nunjucks from 'nunjucks'
import path from 'path'

const mockConfig = {
  nonce: 'test-nonce',
  features: { richTextEditor: true, unlockedSigning: false },
  session: { expiryMinutes: 120, warningMinutes: 2 },
  wproofreader: {
    bundleUrl: 'https://spellcheck.example.com/wscservice/wscbundle/wscbundle.js',
    host: 'spellcheck.example.com',
  },
}

jest.mock('../../config', () => ({
  __esModule: true,
  default: mockConfig,
}))

import nunjucksSetup from '../../utils/nunjucksSetup'

describe('psr-defendant-behaviour.njk', () => {
  let env: nunjucks.Environment
  let res: string

  beforeAll(() => {
    const app = express()
    const configureSpy = jest.spyOn(nunjucks, 'configure')
    nunjucksSetup(app, path)
    env = configureSpy.mock.results[0].value as nunjucks.Environment
    configureSpy.mockRestore()

    res = env.render('psr/psr-defendant-behaviour.njk', {
      reportId: '123',
      reportPath: 'psr',
      preSentenceType: 'Pre-Sentence Report',
      pageName: 'psr-defendant-behaviour',
      csrfToken: 'test-token',
      nonce: 'test-nonce',
      formValidation: { errors: {} },
      elementsWithError: [],
      data: { defendantBehaviour: '' },
    })
  })

  it('renders the updated H2 and guidance', () => {
    expect(res).toContain("Assess the defendant's behaviour and lifestyle")
    expect(res).toContain(
      "Identify and assess relevant circumstances and offending related needs linked to behaviours and risks. Consider the defendant's motivation to address their offending. Explain protective factors or personal strengths that may affect the likelihood of reoffending."
    )
  })

  it('renders the help component and updated criminogenic needs', () => {
    expect(res).toContain('Help with defendant behaviour and lifestyle assessment')
    expect(res).toContain('Accommodation')
    expect(res).toContain('Attitudes')
    expect(res).toContain('Thinking and behaviour')
  })

  it('renders the additional factors that may affect behaviour', () => {
    expect(res).toContain('caring responsibilities for children, dependants or vulnerable adults')
    expect(res).toContain('lived experiences, including trauma')
    expect(res).toContain('physical health, mental health and neurodivergence')
  })
})
