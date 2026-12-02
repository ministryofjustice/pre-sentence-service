import { EntityManager } from 'typeorm'
import { dataSource } from '../repositories/db'
import ReportDetails, { ReportStatus } from '../repositories/entities/reportDetails'
import { ReportOffences } from '../@types/reportOffences'

export interface IReportPage {
  name: string
  schemaVersion?: string | null
  questions: Array<{
    id: number
    value: string
    answer: string
  }>
}

export interface IReportDetails {
  id?: string
  personId: number
  status?: ReportStatus
  origin?: string
  pages?: IReportPage[]
  reportType?: string
  createdBy: string
  isDeleted?: boolean
  version?: number
  submittedAt?: Date | null
  offences?: ReportOffences | null
}

export default class ReportDetailsService {
  public async createReportDetails(
    reportData: IReportDetails,
    manager: EntityManager = dataSource.manager
  ): Promise<ReportDetails> {
    const reportRepository = manager.getRepository(ReportDetails)
    const report = reportRepository.create({
      ...reportData,
      status: reportData.status || ReportStatus.NOT_STARTED,
      origin: reportData.origin || '',
      reportType: reportData.reportType || 'psr',
      createdAt: new Date(),
      lastUpdatedBy: new Date(),
      isDeleted: false,
      version: 1,
    })
    return reportRepository.save(report)
  }

  public async getReportDetailsById(
    id: string,
    manager: EntityManager = dataSource.manager
  ): Promise<ReportDetails | null> {
    return manager.getRepository(ReportDetails).findOne({
      where: {
        id,
        isDeleted: false,
      },
      relations: { person: true },
    })
  }

  public async getReportDetailsByIdIncludingDeleted(
    id: string,
    manager: EntityManager = dataSource.manager
  ): Promise<ReportDetails | null> {
    return manager.getRepository(ReportDetails).findOne({
      where: {
        id,
      },
      relations: { person: true },
    })
  }

  public async getReportDetailsByIdForUpdate(id: string, manager: EntityManager): Promise<ReportDetails | null> {
    return manager.getRepository(ReportDetails).findOne({
      where: { id },
      loadEagerRelations: false,
      lock: { mode: 'pessimistic_write' },
    })
  }

  public async getReportDetailsByPersonId(personId: number): Promise<ReportDetails[]> {
    return dataSource.getRepository(ReportDetails).find({
      where: {
        personId,
        isDeleted: false,
      },
      relations: { person: true },
    })
  }

  public async getReportDetailsByType(reportType: string): Promise<ReportDetails[]> {
    return dataSource.getRepository(ReportDetails).find({
      where: {
        reportType,
        isDeleted: false,
      },
      relations: { person: true },
    })
  }

  public async getAllReportsPaginated(
    page: number = 1,
    limit: number = 20
  ): Promise<{ reports: ReportDetails[]; total: number; totalPages: number }> {
    const reportRepository = dataSource.getRepository(ReportDetails)
    const skip = (page - 1) * limit

    const [reports, total] = await reportRepository.findAndCount({
      where: {
        isDeleted: false,
      },
      relations: { person: true },
      order: {
        createdAt: 'DESC', // Most recent first
      },
      skip,
      take: limit,
    })

    return {
      reports,
      total,
      totalPages: Math.ceil(total / limit),
    }
  }

  public async updateReportDetails(
    id: string,
    reportData: Partial<IReportDetails>,
    manager: EntityManager = dataSource.manager
  ): Promise<ReportDetails | null> {
    const reportRepository = manager.getRepository(ReportDetails)
    const report = await reportRepository.findOne({
      where: { id, isDeleted: false },
    })

    if (!report) {
      return null
    }

    const updated = reportRepository.merge(report, {
      ...reportData,
      lastUpdatedBy: new Date(),
      version: (report.version || 1) + 1,
    })

    return reportRepository.save(updated)
  }

  public async updateReportStatus(id: string, status: ReportStatus): Promise<ReportDetails | null> {
    return this.updateReportDetails(id, { status })
  }

  public async updateReportPages(
    id: string,
    pages: IReportPage[],
    manager: EntityManager = dataSource.manager
  ): Promise<ReportDetails | null> {
    return this.updateReportDetails(id, { pages }, manager)
  }

  public async getPageData(id: string, pageName: string): Promise<IReportPage | null> {
    const report = await this.getReportDetailsById(id)
    if (!report || !report.pages) {
      return null
    }

    return report.pages.find(page => page.name === pageName) || null
  }

  public async updatePageData(id: string, pageName: string, pageData: IReportPage): Promise<ReportDetails | null> {
    const report = await this.getReportDetailsById(id)
    if (!report) {
      return null
    }

    const pages = report.pages || []
    const existingPageIndex = pages.findIndex(page => page.name === pageName)

    if (existingPageIndex >= 0) {
      pages[existingPageIndex] = { ...pageData, schemaVersion: pages[existingPageIndex].schemaVersion ?? null }
    } else {
      pages.push(pageData)
    }

    return this.updateReportPages(id, pages)
  }

  public async deleteReportDetails(id: string, manager: EntityManager = dataSource.manager): Promise<boolean> {
    const reportRepository = manager.getRepository(ReportDetails)
    const report = await reportRepository.findOne({ where: { id } })

    if (!report) {
      return false
    }

    await reportRepository.update(id, {
      isDeleted: true,
      lastUpdatedBy: new Date(),
    })

    return true
  }
}
