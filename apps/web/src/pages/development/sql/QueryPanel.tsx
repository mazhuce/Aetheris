import { Button, Input, Table, Typography } from 'antd'
import { CaretRightOutlined, ClearOutlined } from '@ant-design/icons'
import { useMemo, type ReactNode } from 'react'
import type { AdhocQueryResult } from '@/api/metadata'
import DataSurface from '@/components/DataSurface'
import PageToolbar from '@/components/PageToolbar'

const MAX_SQL_LENGTH = 4000
interface EditorProps {
  title: string
  description: string
  connection: ReactNode
  controls: ReactNode
  sql: string
  onChange: (sql: string) => void
  onClear: () => void
  onRun: () => void
  running?: boolean
  locked?: boolean
  disabled?: boolean
  runLabel?: string
  actions?: ReactNode
  rows?: number
}

export function SqlEditor({ title, description, connection, controls, sql, onChange, onClear, onRun, running,
  locked, disabled, runLabel = '执行查询', actions, rows = 6 }: EditorProps) {
  return (
    <DataSurface title={title} description={description} label={`SQL 编辑器 ${title}`} extra={connection}>
      <PageToolbar label={`查询操作区 ${title}`} actions={
        <>
          <Button icon={<ClearOutlined />} onClick={onClear} disabled={running || locked}>清空</Button>
          <Button type={actions ? 'default' : 'primary'} icon={<CaretRightOutlined />} loading={running}
            disabled={running || locked || disabled || !sql.trim() || sql.length > MAX_SQL_LENGTH} onClick={onRun}>
            {runLabel}
          </Button>
          {actions}
        </>
      }>
        {controls}
      </PageToolbar>
      <div className="sql-editor-area">
        <Input.TextArea rows={rows} aria-label={`${title} SQL`} spellCheck={false}
          value={sql} onChange={(event) => onChange(event.target.value)} readOnly={running || locked}
          placeholder="输入一条只读 SQL 查询" className="code-input" maxLength={MAX_SQL_LENGTH} showCount />
      </div>
    </DataSurface>
  )
}

// 用列序号访问值，同名列也能各自显示。
export function QueryTable({ result, compact = false }: {
  result: Pick<AdhocQueryResult, 'columns' | 'rows'>; compact?: boolean
}) {
  const rows = useMemo(() => result.rows.map((cells, key) => ({ key, cells })), [result.rows])
  return (
    <Table<{ key: number; cells: unknown[] }>
      size={compact ? 'small' : undefined}
      columns={result.columns.map((name, index) => ({
        title: name,
        key: index,
        width: compact ? undefined : 160,
        ellipsis: !compact,
        render: (_, { cells }) => cells[index] == null
          ? <Typography.Text type="secondary">NULL</Typography.Text>
          : <Typography.Text style={{ fontSize: 'var(--font-body)' }}>{String(cells[index])}</Typography.Text>
      }))}
      dataSource={rows}
      scroll={{ x: 'max-content' }}
      pagination={compact && result.rows.length <= 10 ? false :
        { pageSize: 10, showSizeChanger: false, showTotal: (total) => `共 ${total} 行` }}
      locale={{ emptyText: '查询没有返回数据' }}
    />
  )
}
