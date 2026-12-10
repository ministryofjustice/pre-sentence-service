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

describe('edit-offences.njk', () => {
  let env: nunjucks.Environment

  const render = (data: Record<string, unknown> = {}, formValidation: Record<string, unknown> = { errors: {} }) =>
    env.render('psr/edit-offences.njk', {
      reportId: '123',
      reportPath: 'psr',
      preSentenceType: 'Pre-Sentence Report',
      pageName: 'edit-offences',
      csrfToken: 'test-token',
      nonce: 'test-nonce',
      formValidation,
      data,
    })

  const baseEditOffences = {
    mainOffence: 'Burglary - 01/01/2024',
    additionalOffences: 'Theft - 02/01/2024\nCriminal damage',
  }

  const baseData = { editOffences: baseEditOffences, offencesAvailable: true }

  beforeEach(() => {
    const app = express()
    const configureSpy = jest.spyOn(nunjucks, 'configure')
    nunjucksSetup(app, path)
    env = configureSpy.mock.results[0].value as nunjucks.Environment
    configureSpy.mockRestore()
  })

  it('renders the "Edit offences" h1', () => {
    const res = render(baseData)

    expect(res).toContain('Edit offences')
  })

  it('renders the exact guidance copy', () => {
    const res = render(baseData)

    expect(res).toContain('Any edits you make to offences in this PSR will not be shown in NDelius.')
  })

  it('does not render autosave markup or the data-autosave attribute', () => {
    const res = render(baseData)

    expect(res).not.toContain('data-autosave')
    expect(res).not.toContain('psr-autosave-status')
    expect(res).not.toContain('data-qa="autosave-status"')
  })

  it('renders a "Main offence" h2 label and a text input pre-populated with the combined offence line', () => {
    const res = render(baseData)

    expect(res).toMatch(/<h2 class="govuk-label-wrapper">\s*<label[^>]*for="mainOffence"/)
    expect(res).toContain('Main offence')
    expect(res).toContain('name="mainOffence"')
    expect(res).toContain('value="Burglary - 01/01/2024"')
  })

  it('renders an "Additional offences (if applicable)" h2 label and a single textarea with one offence per line', () => {
    const res = render(baseData)

    expect(res).toMatch(/<h2 class="govuk-label-wrapper">\s*<label[^>]*for="additionalOffences"/)
    expect(res).toContain('Additional offences (if applicable)')
    expect(res).toMatch(
      /<textarea[^>]*name="additionalOffences"[^>]*>Theft - 02\/01\/2024\nCriminal damage<\/textarea>/
    )
  })

  it('does not render per-offence remove or add buttons or hidden date/code fields', () => {
    const res = render(baseData)

    expect(res).not.toContain('Add another offence')
    expect(res).not.toContain('removeOffence')
    expect(res).not.toContain('name="mainOffenceDate"')
    expect(res).not.toContain('name="mainOffenceCode"')
    expect(res).not.toContain('name="additionalOffenceDate"')
    expect(res).not.toContain('name="additionalOffenceCode"')
  })

  it('renders the "Save and continue" button with the Cancel link beside it in a button group', () => {
    const res = render(baseData)

    expect(res).toContain('Save and continue')
    expect(res).toContain('govuk-button-group')

    const groupIndex = res.indexOf('govuk-button-group')
    const saveIndex = res.indexOf('Save and continue', groupIndex)
    const cancelIndex = res.indexOf('Cancel', groupIndex)
    expect(saveIndex).toBeGreaterThan(groupIndex)
    expect(cancelIndex).toBeGreaterThan(saveIndex)
  })

  it('renders a Cancel link to the offence-analysis page', () => {
    const res = render(baseData)

    expect(res).toContain('href="/psr/123/offence-analysis"')
    expect(res).toContain('Cancel')
  })

  it('renders CSRF, reportId and pageName hidden inputs', () => {
    const res = render(baseData)

    expect(res).toContain('name="CSRFToken"')
    expect(res).toContain('name="reportId"')
    expect(res).toContain('name="pageName"')
  })

  it('renders the error summary and inline error when mainOffence is invalid', () => {
    const res = render(
      { editOffences: { ...baseEditOffences, mainOffence: '' }, offencesAvailable: true },
      { errors: { mainOffence: 'You must include a main offence' } }
    )

    expect(res).toContain('There is a problem')
    expect(res).toContain('You must include a main offence')
    expect(res).toContain('href="#mainOffence"')
    expect(res).toContain('govuk-error-message')
    expect(res).toContain('govuk-form-group--error')
  })

  it('places the inline error message above the main offence input', () => {
    const res = render(
      { editOffences: { ...baseEditOffences, mainOffence: '' }, offencesAvailable: true },
      { errors: { mainOffence: 'You must include a main offence' } }
    )

    const errorIndex = res.indexOf('govuk-error-message')
    const inputIndex = res.indexOf('id="mainOffence"')
    expect(errorIndex).toBeGreaterThan(-1)
    expect(inputIndex).toBeGreaterThan(errorIndex)
  })

  it('shows the NDelius warning and omits the offence form when no editOffences snapshot is available', () => {
    const res = render({ offencesAvailable: false })

    expect(res).toContain(
      'Unable to fetch offence details from NDelius. Please refresh the page or check NDelius directly.'
    )
    expect(res).not.toContain('name="mainOffence"')
    expect(res).not.toContain('name="additionalOffences"')
  })

  it('shows the save error banner and keeps the form with entered values when saveError is set', () => {
    const res = render({ ...baseData, saveError: true })

    expect(res).toContain('Your changes have not been saved')
    expect(res).toContain('There was a problem saving the offences. Try again.')
    expect(res).toContain('name="mainOffence"')
    expect(res).toContain('value="Burglary - 01/01/2024"')
  })

  it('does not show the save error banner by default', () => {
    const res = render(baseData)

    expect(res).not.toContain('There was a problem saving the offences. Try again.')
  })
})
