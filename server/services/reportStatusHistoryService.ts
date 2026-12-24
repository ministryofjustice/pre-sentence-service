import { EntityManager, In } from 'typeorm'
import { dataSource } from '../repositories/db'
import { ReportStatus } from '../repositories/entities/reportDetails'
import ReportStatusHistory from '../repositories/entities/reportStatusHistory'

export const DELETED_STATUS = 'DELETED'

export interface IStatusChange {
  reportId: string
  previousStatus: string | null
  newStatus: string
  changedBy: string
}

export default class ReportStatusHistoryService {
  public async recordStatusChange(
    change: IStatusChange,
    manager: EntityManager = dataSource.manager
  ): Promise<ReportStatusHistory> {
    const repository = manager.getRepository(ReportStatusHistory)
    return repository.save({
      ...change,
      changedAt: new Date(),
    })
  }

  public async removeStatusChange(id: string, manager: EntityManager = dataSource.manager): Promise<void> {
    const repository = manager.getRepository(ReportStatusHistory)
    await repository.delete(id)
  }

  public async hasEverHadStatus(
    reportId: string,
    status: string,
    manager: EntityManager = dataSource.manager
  ): Promise<boolean> {
    const repository = manager.getRepository(ReportStatusHistory)
    const count = await repository.count({
      where: [
        { reportId, newStatus: status },
        { reportId, previousStatus: status },
      ],
    })
    return count > 0
  }

  public async getReopenedReportIds(reportIds: string[]): Promise<Set<string>> {
    if (reportIds.length === 0) return new Set()

    const changes = await dataSource.manager.getRepository(ReportStatusHistory).find({
      select: { reportId: true },
      where: {
        reportId: In(reportIds),
        previousStatus: ReportStatus.COMPLETED,
        newStatus: ReportStatus.STARTED,
      },
    })
    return new Set(changes.map(change => change.reportId))
  }

  public async getLatestStatusChangeTo(
    reportId: string,
    newStatus: string,
    manager: EntityManager = dataSource.manager
  ): Promise<ReportStatusHistory | null> {
    const repository = manager.getRepository(ReportStatusHistory)
    const result = await repository.findOne({
      where: { reportId, newStatus },
      order: { changedAt: 'DESC' },
    })
    return result ?? null
  }
}
