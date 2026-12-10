export const PAGE_SCHEMA_VERSION: Record<string, string> = {
  'sentencing-proposal': '2',
}

export const DEFAULT_PAGE_SCHEMA_VERSION = '1'

export const schemaVersionOf = (page: { schemaVersion?: string | null }): string =>
  page.schemaVersion ?? DEFAULT_PAGE_SCHEMA_VERSION

export const pageVersion = (
  pages: Array<{ name: string; schemaVersion?: string | null }> | undefined,
  pageName: string
): string => {
  const page = pages?.find(p => p.name === pageName)
  return page ? schemaVersionOf(page) : DEFAULT_PAGE_SCHEMA_VERSION
}

export const initialVersionedPage = () =>
  Object.entries(PAGE_SCHEMA_VERSION).map(([name, schemaVersion]) => ({
    name,
    schemaVersion,
    questions: [],
  }))
