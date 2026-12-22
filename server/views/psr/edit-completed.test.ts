import express from 'express'
import nunjucks from 'nunjucks'
import path from 'path'
import nunjucksSetup from '../../utils/nunjucksSetup'

describe('edit-completed.njk', () => {
  let env: nunjucks.Environment

  beforeEach(() => {
    const configureSpy = jest.spyOn(nunjucks, 'configure')
    nunjucksSetup(express(), path)
    env = configureSpy.mock.results[0].value as nunjucks.Environment
    configureSpy.mockRestore()
  })

  it('renders reopen errors without an invalid summary link', () => {
    const output = env.render('psr/edit-completed.njk', {
      reportId: 'r1',
      signedBy: 'Jane Smith',
      signedAt: new Date('2026-10-28T14:02:00Z'),
      csrfToken: 'test-token',
      formValidation: {
        errors: {
          reopen: 'Could not reopen the report',
        },
      },
    })

    expect(output).toContain('Could not reopen the report')
    expect(output).not.toContain('href="#reopen"')
  })
})
