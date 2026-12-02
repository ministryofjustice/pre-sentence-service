import BaseController from './baseController'
import { sentencingProposalModel } from '../../schemas/sentencing-proposal'
import { pageVersion } from '../../utils/pageSchemaVersion'
import { sentencingErrorOrderV2, sentencingProposalModelV2 } from '../../schemas/sentencing-proposal-v2'

export const pageFields: Array<string> = [
  'pnc',
  'offencesUnderConsideration',
  'offencesPattern',
  'proposedSentence',
  'proposedSentenceRationale',
  'alternativeSentencingOptions',
  'custodialSentenceConsideration',
  'custodialSentenceImpact',
]

type SentencingProposalVersion = '1' | '2'

type VersionDefinition = {
  view: string
  model: typeof sentencingProposalModel | typeof sentencingProposalModelV2
  errorOrder?: string[]
}

const VERSIONS: Record<SentencingProposalVersion, VersionDefinition> = {
  '1': {
    view: 'sentencing-proposal',
    model: sentencingProposalModel,
  },
  '2': {
    view: 'sentencing-proposal-v2',
    model: sentencingProposalModelV2,
    errorOrder: sentencingErrorOrderV2,
  },
}

export default class SentencingProposalController extends BaseController {
  override templatePath = 'sentencing-proposal'

  override redirectPath = 'sources-of-information'

  override pageFields = pageFields

  override model = sentencingProposalModel

  private versionDefinitions(): VersionDefinition {
    const version = pageVersion(this.report?.pages, this.templatePath)
    const definition = VERSIONS[version as SentencingProposalVersion]
    if (!definition) {
      throw new Error(`No version definition found for version ${version}`)
    }
    return definition
  }

  protected override getViewName(): string {
    return this.versionDefinitions().view
  }

  protected override getModel() {
    return this.versionDefinitions().model
  }

  protected override orderErrors<T>(form: T): T {
    const { errorOrder } = this.versionDefinitions()
    const errors = (form as { errors?: Record<string, string> }).errors
    if (!errorOrder || !errors) {
      return form
    }
    const position = (key: string): number => {
      const index = errorOrder.indexOf(key)
      return index === -1 ? Number.MAX_SAFE_INTEGER : index
    }

    const keys: string[] = Object.keys(errors).sort((a: string, b: string) => position(a) - position(b))
    const sortedErrors: Record<string, string> = {}
    for (const key of keys) {
      sortedErrors[key] = errors[key]
    }
    return { ...form, errors: sortedErrors }
  }
}
