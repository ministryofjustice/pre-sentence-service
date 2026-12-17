/** @jest-environment jsdom */

const formMarkup = `
    <form data-confirm-submit="true">
      <input id="signReportName" value="Officer Name">
      <input type="radio" name="professionalStatus" value="registered probation officer" checked>
      <button type="submit">Submit</button>
    </form>`

function buildDialogueFixture() {
  document.body.innerHTML = `
    ${formMarkup}

    <div class="govuk-modal-dialogue" id="confirm-modal">
      <div class="govuk-modal-dialogue__wrapper">
        <dialog class="govuk-modal-dialogue__box" tabindex="-1" aria-modal="true" aria-labelledby="confirm-title">
          <div class="govuk-modal-dialogue__header">
            <button type="button" id="close-modal" class="govuk-modal-dialogue__close" aria-label="Close"><span aria-hidden="true">&times;</span></button>
          </div>
          <div class="govuk-modal-dialogue__content">
            <h2 id="confirm-title">Are you ready to sign your report?</h2>
            <div class="govuk-button-group">
              <button id="confirm-submit" type="button">Sign</button>
              <button type="button" id="cancel-submit">Cancel</button>
            </div>
          </div>
        </dialog>
      </div>
      <div class="govuk-modal-dialogue__backdrop"></div>
    </div>`
}

function buildLegacyFixture() {
  document.body.innerHTML = `
    ${formMarkup}

    <div class="govuk-modal" id="confirm-modal" hidden>
      <div class="govuk-modal__content" tabindex="-1">
        <h2 id="confirm-title">Are you ready to sign and lock your report?</h2>
        <p id="confirm-message">You will not be able to edit your report after submitting.</p>
        <button id="confirm-submit" type="button">Sign and lock</button>
        <button type="button" id="cancel-submit">Cancel</button>
      </div>
    </div>`
}

function loadModule() {
  jest.resetModules()
  require('./confirm-modal.js')
  document.dispatchEvent(new Event('DOMContentLoaded'))
}

function submitViaButton(form, submitter) {
  const event = new Event('submit', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'submitter', { value: submitter })
  form.dispatchEvent(event)
}

function pressTab({ shiftKey = false } = {}) {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }))
}

function pressEscape() {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
}

describe('confirm-modal with the modal dialogue component', () => {
  let form
  let modal
  let dialogBox
  let submitButton
  let closeButton
  let confirmButton
  let cancelButton

  beforeEach(() => {
    buildDialogueFixture()
    form = document.querySelector('form[data-confirm-submit="true"]')
    modal = document.getElementById('confirm-modal')
    dialogBox = modal.querySelector('.govuk-modal-dialogue__box')
    submitButton = form.querySelector('button[type="submit"]')
    closeButton = document.getElementById('close-modal')
    confirmButton = document.getElementById('confirm-submit')
    cancelButton = document.getElementById('cancel-submit')

    loadModule()
  })

  it('opens the modal on submit by adding the open modifier and the dialog open attribute', () => {
    submitViaButton(form, submitButton)

    expect(modal.classList.contains('govuk-modal-dialogue--open')).toBe(true)
    expect(dialogBox.hasAttribute('open')).toBe(true)
    expect(document.documentElement.classList.contains('govuk-!-scroll-disabled')).toBe(true)
  })

  it('focuses the dialog box itself when opened', () => {
    submitViaButton(form, submitButton)

    expect(document.activeElement).toBe(dialogBox)
  })

  it('closes the modal when the close (X) button is clicked and restores scrolling', () => {
    submitViaButton(form, submitButton)
    closeButton.click()

    expect(modal.classList.contains('govuk-modal-dialogue--open')).toBe(false)
    expect(dialogBox.hasAttribute('open')).toBe(false)
    expect(document.documentElement.classList.contains('govuk-!-scroll-disabled')).toBe(false)
  })

  it('closes the modal when cancel is clicked and returns focus to the submit button', () => {
    submitViaButton(form, submitButton)
    cancelButton.click()

    expect(modal.classList.contains('govuk-modal-dialogue--open')).toBe(false)
    expect(document.activeElement).toBe(submitButton)
  })

  it('closes the modal on Escape', () => {
    submitViaButton(form, submitButton)
    pressEscape()

    expect(modal.classList.contains('govuk-modal-dialogue--open')).toBe(false)
  })

  it('wraps shift-Tab from the close (X) button to the cancel button instead of escaping the modal', () => {
    submitViaButton(form, submitButton)
    closeButton.focus()
    pressTab({ shiftKey: true })

    expect(document.activeElement).toBe(cancelButton)
  })

  it('wraps shift-Tab from the dialog box to the cancel button', () => {
    submitViaButton(form, submitButton)
    dialogBox.focus()
    pressTab({ shiftKey: true })

    expect(document.activeElement).toBe(cancelButton)
  })

  it('wraps forward Tab from the cancel button to the close (X) button', () => {
    submitViaButton(form, submitButton)
    cancelButton.focus()
    pressTab()

    expect(document.activeElement).toBe(closeButton)
  })

  it('leaves shift-Tab from the confirm button to the browser so focus moves naturally to the close (X) button', () => {
    submitViaButton(form, submitButton)
    confirmButton.focus()
    pressTab({ shiftKey: true })

    expect(document.activeElement).toBe(confirmButton)
  })
})

describe('confirm-modal with the legacy modal markup', () => {
  let form
  let modal
  let submitButton
  let confirmButton
  let cancelButton
  let modalContent

  beforeEach(() => {
    buildLegacyFixture()
    form = document.querySelector('form[data-confirm-submit="true"]')
    modal = document.getElementById('confirm-modal')
    submitButton = form.querySelector('button[type="submit"]')
    confirmButton = document.getElementById('confirm-submit')
    cancelButton = document.getElementById('cancel-submit')
    modalContent = document.querySelector('.govuk-modal__content')

    loadModule()
  })

  it('opens the modal on submit by removing the hidden attribute', () => {
    submitViaButton(form, submitButton)

    expect(modal.hidden).toBe(false)
    expect(document.activeElement).toBe(modalContent)
  })

  it('closes the modal when cancel is clicked and returns focus to the submit button', () => {
    submitViaButton(form, submitButton)
    cancelButton.click()

    expect(modal.hidden).toBe(true)
    expect(document.activeElement).toBe(submitButton)
  })

  it('wraps shift-Tab from the confirm button to the cancel button', () => {
    submitViaButton(form, submitButton)
    confirmButton.focus()
    pressTab({ shiftKey: true })

    expect(document.activeElement).toBe(cancelButton)
  })

  it('wraps shift-Tab from the modal content to the cancel button', () => {
    submitViaButton(form, submitButton)
    modalContent.focus()
    pressTab({ shiftKey: true })

    expect(document.activeElement).toBe(cancelButton)
  })

  it('wraps forward Tab from the cancel button to the confirm button', () => {
    submitViaButton(form, submitButton)
    cancelButton.focus()
    pressTab()

    expect(document.activeElement).toBe(confirmButton)
  })
})
