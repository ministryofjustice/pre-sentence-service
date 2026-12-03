/**
 * Jest setup file for global test configuration and mocks.
 *
 * This file runs once before all test suites and is used for:
 * - Global mocks needed across multiple test files
 * - Test environment initialization
 * - Polyfills and global test utilities
 *
 * Note: Keep this file minimal. Most mocks should stay in their own __mocks__
 * directories or within individual test files for better test isolation.
 */

import { NextFunction, Request, Response } from 'express'

// Mock the telemetry middleware to avoid ESM/CommonJS issues with Azure dependencies.
// The @ministryofjustice/hmpps-azure-telemetry package has nested ESM dependencies
// (via @azure packages) that cause module loading failures in Jest during test startup.
// This mock prevents those dependencies from being loaded while allowing the middleware
// to function normally in the actual application.
jest.mock('@ministryofjustice/hmpps-azure-telemetry', () => ({
  telemetryMiddleware: {
    addUserMetadataToTelemetry: jest.fn(
      () => (req: Request, res: Response, next: NextFunction) => next()
    ),
  },
}))
