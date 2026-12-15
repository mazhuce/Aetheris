import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query'
import { getCourseProgress, saveCourseProgress, type CourseProgressAction } from '@/api/learning'
import { captureSession, isCurrentSession, type SessionStamp } from '@/auth/authState'
import { useAuthSession } from '@/hooks/useAuthSession'
import { courseLessons } from './courseMap'

function progressKey(generation: number) {
  return ['course-progress', generation] as const
}

export function useCourseProgress() {
  const session = useAuthSession()
  const enabled = session.status === 'authenticated'
  const query = useQuery({
    queryKey: progressKey(session.generation),
    queryFn: ({ signal }) => getCourseProgress(signal),
    enabled,
    refetchOnMount: 'always'
  })
  return {
    data: query.data,
    isError: query.isError,
    refetch: query.refetch,
    enabled,
    generation: session.generation,
    resume: courseLessons.find((lesson) => lesson.id === query.data?.lastLessonId)
  }
}

interface ProgressChange {
  lessonId: string
  action: CourseProgressAction
  session: SessionStamp
}

export function useSaveCourseProgress(generation: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: progressKey(generation),
    // 同一会话的快速切页应按发起顺序记录，返回时不会被较早的 visit 覆盖。
    scope: { id: `course-progress:${generation}` },
    mutationFn: ({ lessonId, action, session }: ProgressChange) => {
      if (session.generation !== generation || !session.identity || !isCurrentSession(session)) {
        throw new Error('会话已变化，章节进度未提交')
      }
      return saveCourseProgress(lessonId, action)
    },
    onSuccess: async (progress, { session }) => {
      const key = progressKey(session.generation)
      if (!isCurrentSession(session)) return
      await queryClient.cancelQueries({ queryKey: key, exact: true })
      if (isCurrentSession(session)) queryClient.setQueryData(key, progress)
    }
  })
}

// 路由切换会重新挂载课程页。按章节和操作分别取最近一次写入，避免“已读”覆盖自测失败。
export function useFailedCourseActions(generation: number, lessonId?: string) {
  const writes = useMutationState({
    filters: { mutationKey: progressKey(generation), exact: true },
    select: ({ state }) => ({
      change: state.variables as ProgressChange | undefined,
      failed: state.status === 'error'
    })
  })
  const failed = new Set<CourseProgressAction>()
  for (const { change, failed: error } of writes) {
    if (!change || change.lessonId !== lessonId) continue
    if (error) failed.add(change.action)
    else failed.delete(change.action)
  }
  return [...failed]
}

export function courseProgressChange(lessonId: string, action: CourseProgressAction): ProgressChange {
  return { lessonId, action, session: captureSession() }
}
