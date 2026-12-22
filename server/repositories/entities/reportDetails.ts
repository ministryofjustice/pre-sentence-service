import { Column, Entity, JoinColumn, OneToOne, PrimaryGeneratedColumn, Generated } from 'typeorm'
import PersonDetails from './personDetails'
import { ReportOffences } from '../../@types/reportOffences'

export enum ReportStatus {
  NOT_STARTED = 'NOT_STARTED',
  STARTED = 'STARTED',
  COMPLETED = 'COMPLETED',
  LOCKED = 'LOCKED',
  DELETED = 'DELETED',
}

interface Question {
  id: number
  value: string
  answer: string
}

interface Page {
  name: string
  schemaVersion?: string | null
  questions: Question[]
}

@Entity({ schema: 'presentenceservice' })
export default class ReportDetails {
  @PrimaryGeneratedColumn('uuid')
  @Generated('uuid')
  id!: string

  @Column()
  personId!: number

  @Column({
    type: 'enum',
    enum: ReportStatus,
    default: ReportStatus.NOT_STARTED,
  })
  status!: ReportStatus

  @Column()
  origin!: string

  @Column({ type: 'jsonb', nullable: true })
  pages?: Page[]

  @Column({ type: 'jsonb', nullable: true })
  offences?: ReportOffences | null

  @Column()
  reportType!: string

  @Column({ type: 'timestamp' })
  createdAt!: Date

  @Column()
  createdBy!: string

  @Column({ type: 'timestamp' })
  lastUpdatedBy!: Date

  @Column({ type: 'timestamp', nullable: true })
  submittedAt?: Date | null

  @Column()
  isDeleted!: boolean

  @Column({ nullable: true })
  version?: number

  @OneToOne(() => PersonDetails, { eager: true })
  @JoinColumn({ name: 'personId' })
  person!: PersonDetails
}
