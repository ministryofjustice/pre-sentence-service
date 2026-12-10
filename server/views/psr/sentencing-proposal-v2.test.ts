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

describe('sentencing-proposal-v2.njk', () => {
  let env: nunjucks.Environment

  beforeAll(() => {
    const app = express()
    const configureSpy = jest.spyOn(nunjucks, 'configure')
    nunjucksSetup(app, path)
    env = configureSpy.mock.results[0].value as nunjucks.Environment
  })

  const render = () =>
    env.render('psr/sentencing-proposal-v2.njk', {
      reportId: '123',
      reportPath: 'psr',
      preSentenceType: 'Pre-Sentence Report',
      pageName: 'sentencing-proposal',
      csrfToken: 'test-token',
      nonce: 'test-nonce',
      formValidation: { errors: {} },
      elementsWithError: [],
      data: {
        custodialSentenceConsideration: 'possible',
        custodialSentenceImpact: 'Impact text',
        proposedSentence: 'Community order',
        proposedSentenceRationale: 'Rationale',
        alternativeSentencingOptions: 'Alternative option',
      },
    })

  it('renders custodial impact first and proposed sentencing afterwards', () => {
    const html = render()

    const expectedOrder = [
      'custodial-sentence-consideration',
      'custodialSentenceImpact',
      'proposed-sentence-rationale',
      'proposed-sentence',
    ]
    const inPageOrder = expectedOrder
      .filter(id => html.includes(`id="${id}"`))
      .sort((a, b) => html.indexOf(`id="${a}"`) - html.indexOf(`id="${b}"`))
    expect(inPageOrder).toEqual(expectedOrder)
  })

  it('renders the V2 custodial options and impact field', () => {
    const html = render()

    expect(html).toContain('A custodial sentence is being considered (including where custody is inevitable)')
    expect(html).toContain('name="custodialSentenceImpact"')
    expect(html).toContain('Impact text')
  })

  it('renders all proposed sentence fields', () => {
    const html = render()

    expect(html).toContain('name="proposedSentence"')
    expect(html).toContain('Community order')
    expect(html).toContain('name="proposedSentenceRationale"')
    expect(html).toContain('Rationale')
    expect(html).not.toContain('name="alternativeSentencingOptions"')
  })
})
