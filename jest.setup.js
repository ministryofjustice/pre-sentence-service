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

jest.mock('@ministryofjustice/hmpps-azure-telemetry', () => ({
  telemetryMiddleware: {
    addUserMetadataToTelemetry: jest.fn(() => (req, res, next) => next()),
  },
}))
