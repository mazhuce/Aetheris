import { useEffect, useState } from 'react'
import { Col, Empty, Progress, Row, Tag } from 'antd'
import { Link } from 'react-router-dom'
import { listProjects, type ProjectView } from '@/api/learning'
import DataSurface from '@/components/DataSurface'
import { ErrorState, LoadingState } from '@/components/FeedbackState'
import PageHeader from '@/components/PageHeader'

export default function LearningProjectsPage() {
  const [projects, setProjects] = useState<ProjectView[]>()
  const [failed, setFailed] = useState(false)
  const [revision, retry] = useState(0)

  useEffect(() => {
    let active = true
    setFailed(false)
    listProjects().then((data) => { if (active) setProjects(data) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [revision])

  return (
    <>
      <PageHeader title="实战项目" description="按真实业务场景组织任务，查看交付要求和已通过的任务。" />
      {failed ? <ErrorState title="项目加载失败" description="请重新加载项目清单。" onRetry={() => retry((value) => value + 1)} />
        : !projects ? <LoadingState rows={3} />
          : <DataSurface label="实战项目列表">
            {projects.length ? <Row gutter={[12, 12]}>
              {projects.map((project) => (
                <Col xs={24} lg={12} xl={8} key={project.code}>
                  <Link className="learn-project" to={`/learning/projects/${project.code}`}>
                    <span className="learn-project-head"><strong>{project.title}</strong><Tag>{project.level}</Tag></span>
                    <span className="learn-project-summary">{project.summary}</span>
                    <Progress percent={project.labCount ? Math.round(project.passedLabs * 100 / project.labCount) : 0} showInfo={false} size="small" />
                    <span className="learn-project-meta">{project.passedLabs}/{project.labCount} 个任务通过 · {project.deliverables.length} 项交付要求</span>
                  </Link>
                </Col>
              ))}
            </Row> : <Empty description="暂无已发布项目" />}
          </DataSurface>}
    </>
  )
}
