import { Button, Space } from 'antd'
import { useNavigate } from 'react-router-dom'
import PageHeader from '@/components/PageHeader'
import LearningOverview from '@/pages/dashboard/LearningOverview'
import { coursePath } from './courseMap'
import { useCourseProgress } from './courseProgress'

export default function LearningHomePage() {
  const navigate = useNavigate()
  const { resume } = useCourseProgress()
  return (
    <>
      <PageHeader title="学习首页" extra={
        <Space wrap>
          {resume && (
            <Button type="primary" onClick={() => navigate(`${coursePath}/${resume.id}`)}>
              继续上次学习
            </Button>
          )}
          <Button type={resume ? 'default' : 'primary'} onClick={() => navigate(coursePath)}>课程教材</Button>
          <Button onClick={() => navigate('/learning/projects')}>实战项目</Button>
          <Button onClick={() => navigate('/learning/interview')}>模拟面试</Button>
          <Button onClick={() => navigate('/learning/portfolio')}>求职作品</Button>
        </Space>
      } />
      <LearningOverview />
    </>
  )
}
