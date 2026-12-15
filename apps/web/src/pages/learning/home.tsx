import { Button, Space } from 'antd'
import { usePageNavigate } from '@/hooks/usePageNavigate'
import PageHeader from '@/components/PageHeader'
import LearningOverview from '@/pages/dashboard/LearningOverview'

export default function LearningHomePage() {
  const navigate = usePageNavigate()
  return (
    <>
      <PageHeader title="学习首页" extra={
        <Space wrap>
          <Button onClick={() => navigate('/learning/interview')}>模拟面试</Button>
          <Button onClick={() => navigate('/learning/portfolio')}>求职作品</Button>
        </Space>
      } />
      <LearningOverview />
    </>
  )
}
