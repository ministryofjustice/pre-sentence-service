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

describe('sign-your-report.njk', () => {
  let env: nunjucks.Environment

  const render = (data: Record<string, unknown> = {}, errors: Record<string, string> = {}) =>
    env.render('psr/sign-your-report.njk', {
      reportId: '123',
      reportPath: 'psr',
      preSentenceType: 'Pre-Sentence Report',
      pageName: 'sign-your-report',
      csrfToken: 'test-token',
      nonce: 'test-nonce',
      formValidation: { errors },
      elementsWithError: Object.keys(errors),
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
  })

  it.each([false, true])('uses standard spacing around the professional status error (flag=%s)', flag => {
    mockConfig.features.unlockedSigning = flag
    const res = render({}, { professionalStatus: 'Select your professional status' })

    expect(res).toMatch(/id="professionalStatus-hint" class="govuk-hint govuk-!-margin-bottom-3"/)
    expect(res).toMatch(/id="professionalStatus-error" class="govuk-error-message"/)
    expect(res).toContain('Select your professional status')
    expect(res).toContain('aria-describedby="professionalStatus-hint professionalStatus-error"')
  })

  it('retains the hint spacing when there is no professional status error', () => {
    const res = render()

    expect(res).toMatch(/id="professionalStatus-hint" class="govuk-hint govuk-!-margin-bottom-6"/)
  })

  describe('flag off', () => {
    it('renders the current heading, warning text, Submit button and modal exactly', () => {
      const res = render()

      expect(res).toContain('Sign and lock your report')
      expect(res).toContain(
        'Submitting your report will lock the PSR and you will no longer be able to make any further edits.'
      )
      expect(res).toContain('>Submit</button>')
      expect(res).toContain('Are you ready to sign and lock your report?')
      expect(res).toContain('You will not be able to edit your report after submitting.')
      expect(res).toContain('Sign and lock')
      expect(res).not.toContain('Sign and complete')
      expect(res).not.toContain('Are you ready to sign your report?')
    })
  })

  describe('flag on', () => {
    beforeEach(() => {
      mockConfig.features.unlockedSigning = true
    })

    it('renders "Sign your report" as the heading', () => {
      const res = render({ previouslySigned: false })

      expect(res).toContain('Sign your report')
      expect(res).not.toContain('Sign and lock your report')
    })

    it('renders the inset text when previouslySigned is false', () => {
      const res = render({ previouslySigned: false })

      expect(res).toContain(
        'After you sign your report it will be available on NDelius. You will be able to reopen, edit and re-sign the report until it is locked in NDelius.'
      )
    })

    it('renders the warning replacement text when previouslySigned is true', () => {
      const res = render({ previouslySigned: true })

      expect(res).toContain(
        'A previous version of this report has been signed and made available on NDelius. Signing your report will replace that version on NDelius.'
      )
    })

    it('renders the "Sign and complete" button', () => {
      const res = render({ previouslySigned: false })

      expect(res).toContain('>Sign and complete</button>')
      expect(res).not.toContain('>Submit</button>')
    })

    it('renders the "Are you ready to sign your report?" modal heading and "Sign" confirm button', () => {
      const res = render({ previouslySigned: false })

      expect(res).toContain('Are you ready to sign your report?')
      expect(res).not.toContain('Are you ready to sign and lock your report?')

      const confirmButton = res.match(/id="confirm-submit"[^>]*>([\s\S]*?)<\/button>/)
      expect(confirmButton?.[1].trim()).toBe('Sign')
    })

    it('renders a modal with no body copy, only the heading and buttons', () => {
      const res = render({ previouslySigned: false })

      expect(res).not.toContain(
        'Your report will be available on NDelius. You can reopen and edit it until it is locked in NDelius.'
      )
      expect(res).not.toContain('You will not be able to edit your report after submitting.')
      expect(res).not.toContain('id="confirm-message"')
    })

    it('renders the modal using the modal dialogue component', () => {
      const res = render({ previouslySigned: false })

      expect(res).toContain('govuk-modal-dialogue')
      expect(res).toContain('govuk-modal-dialogue__box')
      expect(res).toContain('govuk-modal-dialogue__header')
      expect(res).toContain('govuk-modal-dialogue__backdrop')
      expect(res).not.toContain('govuk-modal__overlay')
    })

    it('renders a close (X) button inside the modal header, still keeping cancel-submit', () => {
      const res = render({ previouslySigned: false })

      expect(res).toContain('id="close-modal"')
      expect(res).toContain('govuk-modal-dialogue__close')
      expect(res).toContain('id="cancel-submit"')
    })

    it('marks Cancel up as a button styled as a link', () => {
      const res = render({ previouslySigned: false })

      expect(res).toMatch(/<button type="button" id="cancel-submit" class="govuk-link button-as-link">/)
    })
  })
})
