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

const anchorTargets = [
  { page: 'offence-analysis', text: 'Analyse offences under consideration', id: 'offences-under-consideration' },
  {
    page: 'offence-analysis',
    text: 'Analyse previous offending behaviour and response to supervision',
    id: 'previous-offending-behaviour',
  },
  { page: 'risk-analysis', text: 'Assign risk levels', id: 'risk-levels' },
  {
    page: 'risk-analysis',
    text: 'Assess the likelihood of reoffending',
    id: 'assess-reoffending-likelihood',
  },
  {
    page: 'risk-analysis',
    text: 'Analyse relevant risks of harm and protective factors',
    id: 'risks-of-harm',
  },
  { page: 'sentencing-proposal', text: 'Proposed sentence', id: 'proposed-sentence' },
  {
    page: 'sentencing-proposal',
    text: 'Rationale for proposed sentence',
    id: 'proposed-sentence-rationale',
  },
  {
    page: 'sentencing-proposal',
    text: 'Alternative sentencing options',
    id: 'alternative-sentencing-options',
  },
  {
    page: 'sentencing-proposal',
    text: 'Impact of custodial sentence',
    id: 'custodial-sentence-consideration',
  },
]

const reportViewData = {
  name: 'Test Defendant',
  crn: 'X123456',
  reviewSectionsComplete: false,
  versionMismatch: false,
  sectionStatuses: {
    defendantDetails: { name: true, dateOfBirth: true, address: true },
    offenceAnalysis: { offencesUnderConsideration: true, offencesPattern: true },
    defendantBehaviour: { assessment: true },
    riskAnalysis: { riskLevels: true, riskPredictors: true, riskAndHarmFactors: true },
    sentencingProposal: {
      proposedSentence: true,
      proposedSentenceRationale: true,
      alternativeSentencingOptions: true,
      sentenceImpact: true,
    },
    sourcesOfInformation: { sources: true },
  },
  proposedSentence: '',
  proposedSentenceRationale: '',
  alternativeSentencingOptions: '',
  custodialSentenceImpact: '',
  custodialSentenceConsideration: '',
  offencesUnderConsideration: '',
  offencesPattern: '',
  apiOffencesAvailable: false,
  offencesData: null,
  riskToChildren: '',
  riskToPublic: '',
  riskToKnownAdults: '',
  riskToStaff: '',
  riskPredictors: '',
  riskAndHarmFactors: '',
}

describe('Review your progress section anchors', () => {
  let renderedReviewPage: string
  let renderedDestinationPages: Record<string, string>

  beforeAll(() => {
    // Set up the Express app and Nunjucks environment for rendering templates
    const app = express()
    const configureSpy = jest.spyOn(nunjucks, 'configure')
    nunjucksSetup(app, path)
    const env = configureSpy.mock.results[0].value as nunjucks.Environment
    configureSpy.mockRestore()

    // Define the anchor targets for the review page
    const sharedContext = {
      reportId: '123',
      reportPath: 'psr',
      preSentenceType: 'Standard PSR',
      pageName: 'review-progress',
      csrfToken: 'test-token',
      nonce: 'test-nonce',
      riskOptions: [],
      formValidation: { errors: {} },
      data: reportViewData,
    }

    renderedReviewPage = env.render('psr/preview-report.njk', sharedContext)
    renderedDestinationPages = Object.fromEntries(
      [...new Set(anchorTargets.map(({ page }) => page))].map(page => [
        page,
        env.render(`psr/${page}.njk`, sharedContext),
      ])
    )
  })

  it.each(anchorTargets)('$text links to a matching destination anchor', ({ page, text, id }) => {
    expect(renderedReviewPage).toContain(`href="/psr/123/${page}#${id}">${text}</a>`)
    expect(renderedDestinationPages[page]).toContain(`id="${id}"`)
  })
})

describe('Review your progress sign task-list item label', () => {
  let env: nunjucks.Environment

  const render = () =>
    env.render('psr/preview-report.njk', {
      reportId: '123',
      reportPath: 'psr',
      preSentenceType: 'Standard PSR',
      pageName: 'review-progress',
      csrfToken: 'test-token',
      nonce: 'test-nonce',
      riskOptions: [],
      formValidation: { errors: {} },
      featureUnlockedSigning: mockConfig.features.unlockedSigning,
      data: reportViewData,
    })

  beforeEach(() => {
    mockConfig.features.unlockedSigning = false
    const app = express()
    const configureSpy = jest.spyOn(nunjucks, 'configure')
    nunjucksSetup(app, path)
    env = configureSpy.mock.results[0].value as nunjucks.Environment
    configureSpy.mockRestore()
  })

  it('reads "Sign and lock your report" when the flag is off', () => {
    const res = render()
    expect(res).toContain('Sign and lock your report')
    expect(res).not.toContain('>Sign your report<')
  })

  it('reads "Sign your report" when the flag is on', () => {
    mockConfig.features.unlockedSigning = true
    const res = render()
    expect(res).toContain('Sign your report')
    expect(res).not.toContain('Sign and lock your report')
  })
})

describe('Review your progress sentencing proposal items', () => {
  let env: nunjucks.Environment

  beforeEach(() => {
    mockConfig.features.unlockedSigning = false
    const app = express()
    const configureSpy = jest.spyOn(nunjucks, 'configure')
    nunjucksSetup(app, path)
    env = configureSpy.mock.results[0].value as nunjucks.Environment
    configureSpy.mockRestore()
  })

  const render = (sentencingStatus: Record<string, unknown>) =>
    env.render('psr/preview-report.njk', {
      reportId: '123',
      reportPath: 'psr',
      preSentenceType: 'Standard PSR',
      pageName: 'review-progress',
      csrfToken: 'test-token',
      nonce: 'test-nonce',
      riskOptions: [],
      formValidation: { errors: {} },
      featureUnlockedSigning: mockConfig.features.unlockedSigning,
      data: {
        ...reportViewData,
        sectionStatuses: { ...reportViewData.sectionStatuses, sentencingProposal: sentencingStatus },
      },
    })

  it('shows the correct status for sentencing proposal items for v1', () => {
    const res = render({
      status: 'Completed',
      proposedSentence: true,
      proposedSentenceRationale: true,
      alternativeSentencingOptions: true,
      sentenceImpact: true,
    })
    expect(res).toContain('Alternative sentencing options')
    expect(res).toContain('Rationale for proposed sentence')
    expect(res).toContain('Proposed sentence')
    expect(res).toContain('Impact of custodial sentence')
  })

  it('shows the correct status for sentencing proposal items for v2', () => {
    const res = render({
      status: 'Completed',
      schemaVersion: '2',
      proposedSentence: true,
      proposedSentenceRationale: true,
      sentenceImpact: true,
    })
    expect(res).not.toContain('Alternative sentencing options')
    expect(res).toContain('Explain your rationale for the proposed sentence')
    expect(res).toContain('Enter the proposed sentence')
    expect(res).toContain('Explain the impact of a custodial sentence (if relevant)')

    const impact = res.indexOf('Explain the impact of a custodial sentence (if relevant)')
    const rationale = res.indexOf('Explain your rationale for the proposed sentence')
    const proposed = res.indexOf('Enter the proposed sentence')
    expect(impact).toBeLessThan(rationale)
    expect(rationale).toBeLessThan(proposed)
  })
})
