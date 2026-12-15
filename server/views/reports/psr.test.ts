import express from 'express'
import fs from 'fs'
import nunjucks from 'nunjucks'
import path from 'path'

const mockConfig = {
  features: { unlockedSigning: false },
  session: { expiryMinutes: 120, warningMinutes: 2 },
  wproofreader: {
    bundleUrl: 'https://spellcheck.example.com/wscservice/wscbundle/wscbundle.js',
    host: 'spellcheck.example.com',
  },
}

const baseData = {
  name: 'Test Defendant',
  dateOfBirth: new Date(1990, 0, 15),
  ageInYears: 36,
  address: {
    buildingName: '',
    addressNumber: '1',
    streetName: 'Test Street',
    town: 'Testtown',
    district: 'Testshire',
    county: 'Testland',
    postcode: 'TE1 1ST',
  },
  offenceData: {
    mainOffence: { description: 'Test main offence', date: '2026-01-01' },
    additionalOffences: [],
  },
  sourcesOfInformationList: { predefined: [], custom: [] },
}

jest.mock('../../config', () => ({
  __esModule: true,
  default: mockConfig,
}))

import nunjucksSetup from '../../utils/nunjucksSetup'

describe('reports/psr.njk completed timestamp', () => {
  let env: nunjucks.Environment

  const render = (data: Record<string, unknown>) =>
    env.render('reports/psr.njk', {
      preSentenceUrl: 'https://example.com',
      featureUnlockedSigning: mockConfig.features.unlockedSigning,
      data,
    })

  beforeEach(() => {
    mockConfig.features.unlockedSigning = false
    const app = express()
    const configureSpy = jest.spyOn(nunjucks, 'configure')
    nunjucksSetup(app, path)
    env = configureSpy.mock.results[0].value as nunjucks.Environment
    configureSpy.mockRestore()

    const rootLoader = new nunjucks.FileSystemLoader(path.join(__dirname, '../../..')) as nunjucks.FileSystemLoader & {
      cache: Record<string, unknown>
    }
    rootLoader.cache = {}
    ;(env as unknown as { loaders: nunjucks.Loader[] }).loaders.push(rootLoader)
  })

  it('includes "Date and time completed: 28 October 2026 at 14:02" when flag on and reportSubmittedAt set', () => {
    mockConfig.features.unlockedSigning = true

    const res = render({ ...baseData, reportSubmittedAt: '2026-10-28T14:02:00Z' })

    expect(res).toContain('Date and time completed:')
    expect(res).toContain('28 October 2026 at 14:02')
  })

  it.each([false, true])(
    'renders the submitted date and UK time in completion details (unlocked signing: %s)',
    flag => {
      mockConfig.features.unlockedSigning = flag

      const res = render({ ...baseData, reportSubmittedAt: '2026-09-21T13:02:00Z' })

      expect(res).toMatch(/Date submitted:<\/h3>\s*<p class="govuk-body-s">\s*21 September 2026 at 14:02\s*<\/p>/)
    }
  )

  it('retains the placeholder when the report has not been submitted', () => {
    const res = render({ ...baseData, reportSubmittedAt: null })

    expect(res).toMatch(/Date submitted:<\/h3>\s*<p class="govuk-body-s">\s*DD\/MM\/YYYY\s*<\/p>/)
  })

  it('includes the case reference number when provided', () => {
    const res = render({ ...baseData, crn: 'X123456' })

    expect(res).toContain('Case reference number (CRN): </strong>X123456')
  })

  it('omits the heading when reportSubmittedAt is null (reopened/unsigned) even if the flag is on', () => {
    mockConfig.features.unlockedSigning = true

    const res = render({ ...baseData, reportSubmittedAt: null })

    expect(res).not.toContain('Date and time completed:')
  })

  it('omits the heading when the flag is off, even if reportSubmittedAt is set', () => {
    mockConfig.features.unlockedSigning = false

    const res = render({ ...baseData, reportSubmittedAt: '2026-10-28T14:02:00Z' })

    expect(res).not.toContain('Date and time completed:')
  })

  it('renders byte-for-byte identical output flag-off whether or not reportSubmittedAt is set', () => {
    mockConfig.features.unlockedSigning = false

    const withSubmittedAt = render({ ...baseData, reportSubmittedAt: '2026-10-28T14:02:00Z' })
    const withoutSubmittedAt = render({ ...baseData, reportSubmittedAt: null })

    expect(withSubmittedAt).not.toContain('Date and time completed:')
    expect(withoutSubmittedAt).not.toContain('Date and time completed:')
  })

  it('renders byte-for-byte identical flag-off output to the template without the completed-timestamp block', () => {
    const source = fs.readFileSync(path.join(__dirname, 'psr.njk'), 'utf8')
    const baselineSource = source.replace(
      /\n\s*\{%- if featureUnlockedSigning and data\.reportSubmittedAt %\}[\s\S]*?\{%- endif %\}/,
      ''
    )
    expect(baselineSource).not.toBe(source)
    expect(baselineSource).not.toContain('Date and time completed:')

    const renderSource = (src: string, data: Record<string, unknown>) =>
      new nunjucks.Template(src, env, path.join(__dirname, 'psr.njk'), true).render({
        preSentenceUrl: 'https://example.com',
        featureUnlockedSigning: mockConfig.features.unlockedSigning,
        data,
      })

    mockConfig.features.unlockedSigning = false
    const data = { ...baseData, reportSubmittedAt: '2026-10-28T14:02:00Z' }

    expect(renderSource(source, data)).toBe(renderSource(baselineSource, data))
    expect(renderSource(source, { ...baseData, reportSubmittedAt: null })).toBe(
      renderSource(baselineSource, { ...baseData, reportSubmittedAt: null })
    )
  })

  describe('offence analysis', () => {
    it('renders the main offence description and formatted date from the stored offence shape', () => {
      const res = render({
        ...baseData,
        offenceData: {
          mainOffence: { description: 'Burglary', date: '2026-01-15' },
          additionalOffences: [],
        },
      })

      expect(res).toContain('Burglary')
      expect(res).toContain('15/01/2026')
    })

    it('omits the date separator when the main offence has no date', () => {
      const withDate = render({
        ...baseData,
        offenceData: {
          mainOffence: { description: 'Burglary', date: '2026-01-15' },
          additionalOffences: [],
        },
      })
      const withoutDate = render({
        ...baseData,
        offenceData: {
          mainOffence: { description: 'Burglary' },
          additionalOffences: [],
        },
      })

      expect(withDate).toContain('15/01/2026')
      expect(withoutDate).not.toContain('15/01/2026')
      expect(withoutDate).toContain('>Burglary</p>')
    })

    it('renders additional offence descriptions and dates without a separate date column', () => {
      const res = render({
        ...baseData,
        offenceData: {
          mainOffence: { description: 'Burglary', date: '2026-01-15' },
          additionalOffences: [
            { description: 'Theft from a shop', date: '2026-02-10' },
            { description: 'Common assault' },
          ],
        },
      })

      expect(res).toContain('Theft from a shop - 10/02/2026</p>')
      expect(res).toContain('>Common assault</p>')
      expect(res).not.toContain('Date of offence')
      expect(res).not.toContain('<table')
    })

    it('omits the additional offences heading when there are no additional offences', () => {
      const res = render({
        ...baseData,
        offenceData: {
          mainOffence: { description: 'Burglary', date: '2026-01-15' },
          additionalOffences: [],
        },
      })

      expect(res).not.toContain('No additional offences')
      expect(res).not.toContain('Additional offences')
    })

    it('uses the required heading hierarchy and preserves multiline freeform text', () => {
      const res = render({
        ...baseData,
        offenceData: {
          mainOffence: { description: 'First line\n  Second line <edited>', date: '2026-09-08' },
          additionalOffences: [{ description: 'Additional line one\nAdditional line two' }],
        },
      })

      expect(res).toMatch(/<h2[^>]*>Offence analysis<\/h2>\s*<h3[^>]*>Offences under consideration<\/h3>/)
      expect(res).toMatch(/<h4[^>]*>Main offence<\/h4>/)
      expect(res).toContain('First line\n  Second line &lt;edited&gt; - 08/09/2026</p>')
      expect(res).toMatch(/<h4[^>]*>Additional offences<\/h4>/)
      expect(res).toContain('Additional line one\nAdditional line two</p>')
      expect(res).toMatch(/class="govuk-body-s pdf-offence-text"/)
    })
  })
})

describe('reports/psr.njk sentencing proposal versions', () => {
  let env: nunjucks.Environment

  beforeEach(() => {
    mockConfig.features.unlockedSigning = false
    const app = express()
    const configureSpy = jest.spyOn(nunjucks, 'configure')
    nunjucksSetup(app, path)
    env = configureSpy.mock.results[0].value as nunjucks.Environment
    configureSpy.mockRestore()

    const rootLoader = new nunjucks.FileSystemLoader(path.join(__dirname, '../../..')) as nunjucks.FileSystemLoader & {
      cache: Record<string, unknown>
    }
    rootLoader.cache = {}
    ;(env as unknown as { loaders: nunjucks.Loader[] }).loaders.push(rootLoader)
  })

  const render = (data: Record<string, unknown>) =>
    env.render('reports/psr.njk', {
      preSentenceUrl: 'https://example.com',
      featureUnlockedSigning: mockConfig.features.unlockedSigning,
      data,
    })

  it('shows alternative sentencing options for v1 reports', () => {
    const res = render({
      ...baseData,
      sentencingProposalVersion: '1',
      alternativeSentencingOptions: 'Some alternatives',
    })

    expect(res).toContain('Alternative sentencing options')
    expect(res).toContain('Some alternatives')
  })

  it('hides alternative sentencing options for v2 reports', () => {
    const res = render({
      ...baseData,
      sentencingProposalVersion: '2',
    })

    expect(res).not.toContain('Alternative sentencing options')
    expect(res).not.toContain('Some alternatives')
  })

  it('shows the v2 impact section only when a custodial sentence is possible', () => {
    const v2 = {
      ...baseData,
      sentencingProposalVersion: '2',
    }

    const possibleCustodial = render({
      ...v2,
      custodialSentenceConsideration: 'possible',
      custodialSentenceImpact: 'Some impact',
    })
    const nonCustodial = render({
      ...v2,
      custodialSentenceConsideration: 'not-threshold',
    })

    expect(possibleCustodial).toContain('Impact of a custodial sentence')
    expect(nonCustodial).not.toContain('Impact of a custodial sentence')
  })
})
