/** @jest-environment jsdom */

describe('save-on-exit exit beacon', () => {
  let sendBeacon
  let fetchMock

  const readBlob = blob =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = reject
      reader.readAsText(blob)
    })

  const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))

  beforeAll(() => {
    document.body.innerHTML = `
      <a data-qa="signOut" href="/sign-out">Sign out</a>
      <form data-autosave="true">
        <input name="reportId" value="123">
        <input name="CSRFToken" value="test-token">
        <input type="checkbox" name="sourcesOfInformation" value="cps_summary" checked>
      </form>`

    sendBeacon = jest.fn(() => true)
    navigator.sendBeacon = sendBeacon

    fetchMock = jest.fn(() =>
      Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('') })
    )
    global.fetch = fetchMock

    window.ReportStore = {
      getHasUnsavedChanges: jest.fn(() => true),
      markChangesSaved: jest.fn(),
    }
    window.reportStoreInstance = {
      getState: () => ({ questions: {} }),
      subscribe: () => {},
    }

    require('./save-on-exit.js')
    window.dispatchEvent(new Event('load'))
  })

  beforeEach(() => {
    sendBeacon.mockClear()
    fetchMock.mockClear()
  })

  it('sends the autosave beacon on pagehide when there are unsaved changes', () => {
    window.dispatchEvent(new Event('pagehide'))

    expect(sendBeacon).toHaveBeenCalledTimes(1)
  })

  it('marks the pagehide beacon with saveReason=page-leave', async () => {
    window.dispatchEvent(new Event('pagehide'))

    const [endpoint, body] = sendBeacon.mock.calls[0]
    expect(endpoint).toBe('/psr/123/autosave')
    expect(new URLSearchParams(await readBlob(body)).get('saveReason')).toBe('page-leave')
  })

  it('marks the sign-out save with saveReason=sign-out', async () => {
    const signOutLink = document.querySelector('a[data-qa="signOut"]')
    signOutLink.click()
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [endpoint, options] = fetchMock.mock.calls[0]
    expect(endpoint).toBe('/psr/123/autosave')
    expect(options.body.get('saveReason')).toBe('sign-out')
  })

  it('does not send the beacon when pagehide follows a form submission', () => {
    const form = document.querySelector('form[data-autosave="true"]')
    form.dispatchEvent(new Event('submit', { cancelable: true }))

    window.dispatchEvent(new Event('pagehide'))

    expect(sendBeacon).not.toHaveBeenCalled()
  })
})
