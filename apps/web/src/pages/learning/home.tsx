import { Button, Space } from 'antd'
import { useNavigate } from 'react-router-dom'
import PageHeader from '@/components/PageHeader'
import LearningOverview from '@/pages/dashboard/LearningOverview'

export default function LearningHomePage() {
  const navigate = useNavigate()
  return (
    <>
      <PageHeader title="学习首页" extra={
        <Space wrap>
          <Button onClick={() => navigate('/learning/projects')}>实战项目</Button>
          <Button onClick={() => navigate('/learning/interview')}>模拟面试</Button>
          <Button onClick={() => navigate('/learning/portfolio')}>求职作品</Button>
        </Space>
      } />
      <LearningOverview />
    </>
  )
}
