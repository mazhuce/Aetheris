import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button, Col, List, Progress, Row, Skeleton, Space, Tag, Typography } from 'antd'
import { ArrowLeftOutlined, ExperimentOutlined, RightOutlined } from '@ant-design/icons'
import PageHeader from '@/components/PageHeader'
import DataSurface from '@/components/DataSurface'
import StatusBadge from '@/components/StatusBadge'
import { ErrorState } from '@/components/FeedbackState'
import { getProject, type ProjectDetail } from '@/api/learning'

const statusMeta: Record<string, { text: string; tone: 'success' | 'warning' | 'neutral' }> = {
  passed: { text: '已通过', tone: 'success' },
  in_progress: { text: '进行中', tone: 'warning' },
  not_started: { text: '未开始', tone: 'neutral' }
}

export default function LearningProjectPage() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const [project, setProject] = useState<ProjectDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)
  const [revision, retry] = useState(0)

  useEffect(() => {
    let active = true
    setProject(null)
    setMissing(false)
    setLoading(true)
    getProject(code)
      .then((data) => { if (active) setProject(data) })
      .catch((error: { response?: { status?: number } }) => {
        if (active) setMissing(error?.response?.status === 404)
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [code, revision])

  if (loading) return <Skeleton active paragraph={{ rows: 8 }} />
  if (!project) return <ErrorState title={missing ? '项目不存在或尚未发布' : '项目加载失败'}
    description={missing ? '返回实战项目可查看当前已发布的项目。' : '请重新加载项目详情。'}
    onRetry={missing ? undefined : () => retry((value) => value + 1)} />

  const percent = project.labCount === 0 ? 0 : Math.round((project.passedLabs / project.labCount) * 100)

  return (
    <>
      <PageHeader
        title={project.title}
        description={project.summary}
        extra={<Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/learning/projects')}>返回实战项目</Button>}
        meta={<Space wrap><Tag>{project.level}</Tag><Tag>{project.labCount} 个任务</Tag>
          <StatusBadge tone={percent === 100 ? 'success' : 'warning'} dot={false}>{percent}% 完成</StatusBadge></Space>}
      />

      <Row gutter={[16, 16]} align="top">
        <Col xs={24} lg={8}>
          <DataSurface title="项目背景" label="项目背景">
            <Typography.Paragraph type="secondary">{project.scenario}</Typography.Paragraph>
            <Typography.Text strong>项目交付要求</Typography.Text>
            <Space direction="vertical" style={{ marginTop: 8, width: '100%' }}>
              {project.deliverables.map((item) => <Tag key={item}>{item}</Tag>)}
            </Space>
          </DataSurface>
          <DataSurface title="项目进度" label="项目进度" style={{ marginTop: 16 }}>
            <Progress percent={percent} status="active" />
            <Typography.Text type="secondary">{project.passedLabs}/{project.labCount} 个任务已通过</Typography.Text>
          </DataSurface>
        </Col>
        <Col xs={24} lg={16}>
          <DataSurface title="任务清单" label="任务清单">
            <List
              dataSource={project.labs}
              renderItem={(lab) => {
                const meta = statusMeta[lab.status] ?? statusMeta.not_started
                return (
                  <List.Item
                    actions={[
                      <Button key="open" type="link" onClick={() => navigate(`/learning/labs/${lab.code}`)}>
                        进入任务 <RightOutlined />
                      </Button>
                    ]}
                  >
                    <List.Item.Meta
                      avatar={<ExperimentOutlined />}
                      title={<Space>{lab.title}<Tag>{lab.level}</Tag>{lab.bestScore !== undefined && <span className="learn-lab-score">{lab.bestScore} 分</span>}
                        <StatusBadge tone={meta.tone} dot={false}>{meta.text}</StatusBadge></Space>}
                      description={<>{lab.summary} · 约 {lab.estimatedMinutes} 分钟</>}
                    />
                  </List.Item>
                )
              }}
            />
          </DataSurface>
        </Col>
      </Row>
    </>
  )
}
