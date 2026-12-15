import { Link, useLocation } from 'react-router-dom'
import { InterviewRoom } from '@/components/ExpertDrawer'
import PageHeader from '@/components/PageHeader'
import GmvProjectInterview from './GmvProjectInterview'

export default function LearningInterviewPage() {
  const { search } = useLocation()
  if (new URLSearchParams(search).get('project') === 'proj-gmv') return <GmvProjectInterview />

  return (
    <>
      <PageHeader title="模拟面试" extra={<Link to="/learning/knowledge">个人知识库</Link>} />
      <InterviewRoom key={search} />
    </>
  )
}
