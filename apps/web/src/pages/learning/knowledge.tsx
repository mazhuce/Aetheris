import { Link, useNavigate } from 'react-router-dom'
import DataSurface from '@/components/DataSurface'
import PageHeader from '@/components/PageHeader'
import TeacherLibrary from '@/components/TeacherLibrary'
import { useAuthSession } from '@/hooks/useAuthSession'

export default function LearningKnowledgePage() {
  const navigate = useNavigate()
  const session = useAuthSession()
  return (
    <>
      <PageHeader title="个人知识库" extra={<Link to="/learning/interview">模拟面试</Link>} />
      <DataSurface label="个人知识库">
        <TeacherLibrary key={session.generation} onPractice={(practice) => navigate('note' in practice
          ? `/learning/interview?note=${practice.note.id}`
          : `/learning/interview?lesson=${encodeURIComponent(practice.labCode)}`)}
        onNoteChange={() => undefined} onOpenLesson={() => undefined} practiceDisabled={false} />
      </DataSurface>
    </>
  )
}
