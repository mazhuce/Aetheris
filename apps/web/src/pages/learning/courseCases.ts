import { businessCases } from './course-series/businessCases'
import { clusterCases } from './course-series/clusterCases'
import { codeCases } from './course-series/codeCases'
import { databaseCases } from './course-series/databaseCases'
import { engineCases } from './course-series/engineCases'
import type { CourseCase } from './courseCase'

export const caseGroups = [businessCases, clusterCases, codeCases, databaseCases, engineCases]
export const courseCases: Record<string, CourseCase> = Object.assign({}, ...caseGroups)
