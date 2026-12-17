document.addEventListener('DOMContentLoaded', function () {
  const form = document.querySelector('form[data-confirm-submit="true"]')
  const modal = document.getElementById('confirm-modal')

  if (!form || !modal) return

  const confirmBtn = document.getElementById('confirm-submit')
  const cancelBtn = document.getElementById('cancel-submit')
  const closeBtn = document.getElementById('close-modal')
  const isDialogue = modal.classList.contains('govuk-modal-dialogue')
  const modalContent = modal.querySelector(isDialogue ? '.govuk-modal-dialogue__box' : '.govuk-modal__content')

  let allowSubmit = false
  let triggerButton = null

  function isModalOpen() {
    return isDialogue ? modal.classList.contains('govuk-modal-dialogue--open') : !modal.hidden
  }

  function openModal(submitter) {
    triggerButton = submitter
    if (isDialogue) {
      modal.classList.add('govuk-modal-dialogue--open')
      modalContent.setAttribute('open', '')
      document.documentElement.classList.add('govuk-!-scroll-disabled')
    } else {
      modal.hidden = false
    }
    modalContent.focus()
  }

  function closeModal() {
    if (isDialogue) {
      modalContent.removeAttribute('open')
      modal.classList.remove('govuk-modal-dialogue--open')
      document.documentElement.classList.remove('govuk-!-scroll-disabled')
    } else {
      modal.hidden = true
    }
    triggerButton?.focus()
  }

  // This validation is a bit of a hack due to the way we SSR and validate server side.
  function hasBlockingValidationErrors() {
    const signReportName = document.getElementById('signReportName')
    const professionalStatus = form.querySelector('input[name="professionalStatus"]:checked')

    if (!signReportName?.value.trim()) return true
    return !professionalStatus?.value
  }

  // This is required when errors are cleared and the page is now valid
  // Without this the errors are still rendered in the background despite the page being valid
  function clearServerValidationUI(form) {
    document.querySelectorAll('.govuk-error-summary').forEach(summary => summary.remove())

    form.querySelectorAll('.govuk-error-message').forEach(message => message.remove())

    form.querySelectorAll('.govuk-form-group--error, .govuk-textarea--error, .govuk-input--error').forEach(el => {
      el.classList.remove('govuk-form-group--error', 'govuk-textarea--error', 'govuk-input--error')
    })

    form.querySelectorAll('[aria-invalid="true"]').forEach(el => {
      el.removeAttribute('aria-invalid')

      const describedBy = el.getAttribute('aria-describedby')
      if (describedBy && describedBy.endsWith('-error')) {
        el.removeAttribute('aria-describedby')
      }
    })
  }

  form.addEventListener('submit', function (e) {
    // Only intercept button-triggered submits, not programmatic saves (e.g. side-nav)
    if (!e.submitter) {
      return
    }

    if (allowSubmit) {
      return
    }

    if (hasBlockingValidationErrors()) {
      return
    }

    e.preventDefault()
    clearServerValidationUI(form)

    openModal(e.submitter)
  })

  confirmBtn.addEventListener('click', function () {
    allowSubmit = true
    closeModal()

    if (typeof form.requestSubmit === 'function') {
      form.requestSubmit()
      return
    }

    form.submit()
  })

  cancelBtn.addEventListener('click', closeModal)

  closeBtn?.addEventListener('click', closeModal)

  document.addEventListener('keydown', function (event) {
    if (!isModalOpen()) return

    if (event.key === 'Escape') {
      event.preventDefault()
      closeModal()
      return
    }

    if (event.key !== 'Tab') return

    // Trap focus within the modal when tabbing
    const firstTrapElement = closeBtn || confirmBtn

    if (event.shiftKey && (document.activeElement === firstTrapElement || document.activeElement === modalContent)) {
      event.preventDefault()
      cancelBtn.focus()
    } else if (!event.shiftKey && document.activeElement === cancelBtn) {
      event.preventDefault()
      firstTrapElement.focus()
    }
  })
})
