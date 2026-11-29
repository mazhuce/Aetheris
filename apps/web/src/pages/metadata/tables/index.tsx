import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, App, Button, Form, Input, InputNumber, Modal, Select, Space, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import { isAxiosError } from 'axios'
import { CloudSyncOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { useLocation } from 'react-router-dom'
import PageHeader from '@/components/PageHeader'
import PageToolbar from '@/components/PageToolbar'
import DataSurface from '@/components/DataSurface'
import StatusBadge from '@/components/StatusBadge'
import RowActions from '@/components/RowActions'
import {
  createTable,
  deleteTable,
  listDataSources,
  listBusinessDomains,
  listTablesPage,
  syncMetadataTables,
  updateTable,
  warehouseLayerLabel,
  WAREHOUSE_LAYERS,
  type DataSource,
  type BusinessDomain,
  type MetadataTable,
  type MetadataTableInput,
  type WarehouseLayer
} from '@/api/metadata'
import { formatDateTime } from '@/utils/format'
import { canManagePlatform } from '@/utils/access'
import { useResponsivePageSize } from '@/hooks/useResponsivePageSize'
import { useVisibleListPage } from '@/hooks/useVisibleListPage'

export default function MetadataTablePage() {
  const { message, modal } = App.useApp()
  const canManage = canManagePlatform()
  const location = useLocation()
  const [keyword, setKeyword] = useState('')
  const [layerFilter, setLayerFilter] = useState<WarehouseLayer | undefined>()
  const [domainFilter, setDomainFilter] = useState<number | undefined>()
  const [sourceFilter, setSourceFilter] = useState<string | undefined>()
  const [domains, setDomains] = useState<BusinessDomain[]>([])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<MetadataTable | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [form] = Form.useForm<MetadataTableInput>()
  const [syncOpen, setSyncOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [dataSources, setDataSources] = useState<DataSource[]>([])
  const [syncForm] = Form.useForm<{ datasourceId: number; schemaName?: string }>()
  const pageSize = useResponsivePageSize(8, 6, 5, 3)
  const listing = useVisibleListPage((cursor, signal) => listTablesPage(
    { keyword, layer: layerFilter, businessDomainId: domainFilter, source: sourceFilter }, { cursor, size: pageSize, signal }),
    JSON.stringify([keyword, layerFilter, domainFilter, sourceFilter, pageSize]))

  const refresh = useCallback(async () => {
    listing.refresh()
    try {
      setDomains(await listBusinessDomains(undefined, 'active'))
    } catch { message.error('业务域加载失败') }
  }, [listing.refresh, message])

  useEffect(() => {
    let active = true
    listBusinessDomains(undefined, 'active').then((values) => { if (active) setDomains(values) }).catch(() => { if (active) message.error('业务域加载失败') })
    return () => { active = false }
  }, [message])
  useEffect(() => { if (open) { if (editing) form.setFieldsValue(editing); else form.resetFields() } }, [open, editing, form])

  // 从全局搜索跳转过来时，把命中的表名预填到筛选框，让结果直接落到具体表上。
  useEffect(() => {
    const searchKeyword = (location.state as { searchKeyword?: string } | null)?.searchKeyword
    if (searchKeyword) setKeyword(searchKeyword)
  }, [location.state])

  const openSync = async () => {
    setSyncOpen(true)
    syncForm.resetFields()
    try { setDataSources(await listDataSources()) } catch { message.error('数据源列表加载失败') }
  }

  const handleSync = async (values: { datasourceId: number; schemaName?: string }) => {
    setSyncing(true)
    try {
      const result = await syncMetadataTables(values.datasourceId, values.schemaName?.trim() || undefined)
      setSyncOpen(false)
      await refresh()
      modal.info({
        title: '采集完成',
        content: (
          <div>
            <div>数据源：{result.datasourceName}</div>
            <div>采集范围：{result.schemas.join('、') || '—'}</div>
            <div>发现表 {result.scanned} 张：新增 {result.created}、更新 {result.updated}、标记消失 {result.removed}、跳过 {result.skipped}</div>
            {result.failures.length > 0 && (
              <div className="sync-warning">采集提示：{result.failures.join('；')}</div>
            )}
          </div>
        )
      })
    } catch (error) {
      message.error(isAxiosError(error) && error.response?.status === 403
        ? '当前账号没有采集此数据源所需的权限'
        : '采集失败，请稍后重试')
    } finally {
      setSyncing(false)
    }
  }

  const domainOptions = useMemo(() => domains.map((item) => ({ value: item.id, label: item.domainName })), [domains])

  const handleSubmit = async (values: MetadataTableInput) => {
    setSubmitting(true)
    try {
      if (editing) { await updateTable(editing.id, values); message.success('表信息已更新') }
      else { await createTable(values); message.success('表信息已添加') }
      setOpen(false); setEditing(null); await refresh()
    } catch { message.error('保存失败') } finally { setSubmitting(false) }
  }

  const handleDelete = async (id: number) => {
    try { await deleteTable(id); message.success('已删除'); await refresh() } catch { message.error('删除失败') }
  }

  const columns: TableColumnsType<MetadataTable> = [
    { title: '数据源', dataIndex: 'datasourceName', key: 'datasourceName', width: 150 },
    {
      title: '分层',
      dataIndex: 'layer',
      key: 'layer',
      width: 100,
      render: (v?: string, record?: MetadataTable) => {
        const layer = v ?? 'other'
        // 人工指定过的层级加下划线提示，避免误以为是采集推断的结果。
        return (
          <Tag className={record?.layerSource === 'manual' ? 'is-manual' : undefined}>
            {warehouseLayerLabel(layer)}
          </Tag>
        )
      }
    },
    { title: '业务域', dataIndex: 'domain', key: 'domain', width: 120, render: (v?: string) => v || '—' },
    { title: 'Schema', dataIndex: 'schemaName', key: 'schemaName', width: 110, render: (v?: string) => v || '—' },
    { title: '表名', dataIndex: 'tableName', key: 'tableName', width: 150 },
    { title: '说明', dataIndex: 'tableComment', key: 'tableComment', render: (v?: string) => v || '—' },
    { title: '字段数', dataIndex: 'columnCount', key: 'columnCount', width: 90, render: (v?: number) => v ?? '—' },
    {
      title: '来源',
      dataIndex: 'source',
      key: 'source',
      width: 100,
      filters: [{ text: '自动采集', value: 'auto' }, { text: '手工登记', value: 'manual' }],
      filteredValue: sourceFilter ? [sourceFilter] : null,
      render: (v?: string) => v === 'auto' ? <Tag>自动采集</Tag> : <Tag>手工登记</Tag>
    },
    { title: '负责人', dataIndex: 'owner', key: 'owner', width: 100, render: (v?: string) => v || '—' },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (v?: string) => {
        if (v === 'active') return <StatusBadge tone="success">正常</StatusBadge>
        if (v === 'stale') return <StatusBadge tone="warning">已消失</StatusBadge>
        return <StatusBadge tone="neutral">停用</StatusBadge>
      }
    },
    { title: '采集时间', dataIndex: 'syncedAt', key: 'syncedAt', width: 170, render: (v?: string) => formatDateTime(v) }
  ]

  if (canManage) columns.push({
      title: '操作',
      key: 'action',
      width: 56,
      align: 'right',
      render: (_, record) => (
        <RowActions items={[
          { key: 'edit', label: '编辑', onClick: () => { setEditing(record); setOpen(true) } },
          {
            key: 'delete',
            label: '删除',
            danger: true,
            onClick: () => modal.confirm({
              title: `删除表“${record.tableName}”？`,
              content: '这只会删除平台中的元数据登记，不会删除源数据库中的物理表。',
              okText: '确认删除',
              okButtonProps: { danger: true },
              onOk: () => handleDelete(record.id)
            })
          }
        ]} />
      )
    })

  return (
    <>
      <PageHeader
        description="从数据源自动采集库表元数据，同时支持手工登记；手工登记的记录不会被采集结果覆盖。"
        extra={canManage ? (
          <Space>
            <Button icon={<CloudSyncOutlined />} onClick={() => void openSync()}>采集元数据</Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => { setEditing(null); setOpen(true) }}>登记表</Button>
          </Space>
        ) : <Tag>只读访问</Tag>}
      />
      <PageToolbar>
        <div className="filter-bar">
          <div className="filter-item"><span>数据源/表名</span><Input placeholder="搜索数据源或表名" value={keyword} onChange={(e) => setKeyword(e.target.value)} allowClear className="filter-control-3xl" /></div>
          <div className="filter-item">
            <span>分层</span>
            <Select
              placeholder="全部分层"
              value={layerFilter}
              onChange={setLayerFilter}
              allowClear
              className="filter-control-md"
              options={WAREHOUSE_LAYERS.map((l) => ({ value: l.value, label: l.label }))}
            />
          </div>
          <div className="filter-item">
            <span>业务域</span>
            <Select
              placeholder="全部业务域"
              value={domainFilter}
              onChange={setDomainFilter}
              allowClear
              className="filter-control-lg"
              options={domainOptions}
              notFoundContent="暂无业务域"
            />
          </div>
          <Button icon={<ReloadOutlined />} onClick={() => void refresh()}>刷新</Button>
        </div>
      </PageToolbar>
      <DataSurface label="元数据表列表">
        {listing.error && <Alert type="error" message={listing.error} />}
        <Table<MetadataTable> size="small" rowKey="id" columns={columns} dataSource={listing.items} loading={listing.loading} scroll={{ x: 1220 }} pagination={false}
          onChange={(_, filters) => { const value = filters.source?.[0]; setSourceFilter(value === 'auto' || value === 'manual' ? value : undefined) }}
          locale={{ emptyText: listing.hasMore ? '暂未找到可见记录，可继续查看' : '暂无元数据' }} />
        <Space style={{ marginTop: 12 }}>
          <Button disabled={!listing.canPrevious || listing.loading} onClick={listing.previous}>上一页</Button>
          <span>第 {listing.pageNumber} 页 · 本页 {listing.items.length} 条</span>
          <Button disabled={!listing.hasMore || listing.loading || !!listing.error} onClick={listing.next}>下一页</Button>
        </Space>
      </DataSurface>
      <Modal title={editing ? '编辑表信息' : '登记表'} open={open} onCancel={() => { setOpen(false); setEditing(null) }} onOk={() => form.submit()} confirmLoading={submitting} width={560}>
        <Form form={form} layout="vertical" initialValues={{ status: 'active' }} onFinish={(v) => void handleSubmit(v)}>
          <Form.Item name="datasourceName" label="数据源" rules={[{ required: true, message: '请输入数据源' }]}><Input /></Form.Item>
          <Form.Item name="schemaName" label="Schema"><Input placeholder="例如：public" /></Form.Item>
          <Form.Item name="tableName" label="表名" rules={[{ required: true, message: '请输入表名' }]}><Input /></Form.Item>
          <Form.Item name="tableComment" label="说明"><Input /></Form.Item>
          <Form.Item name="businessDomainId" label="业务域"><Select allowClear showSearch optionFilterProp="label" placeholder="选择正式业务域" options={domainOptions} /></Form.Item>
          <Form.Item name="layer" label="数仓分层"><Select options={WAREHOUSE_LAYERS.map((item) => ({ value: item.value, label: item.label }))} /></Form.Item>
          <Form.Item name="owner" label="负责人"><Input /></Form.Item>
          <Form.Item name="rowCount" label="行数"><InputNumber min={0} className="full-width-control" /></Form.Item>
          <Form.Item name="status" label="状态">
            <Select options={[{ value: 'active', label: '正常' }, { value: 'inactive', label: '停用' }, { value: 'stale', label: '已消失' }]} />
          </Form.Item>
        </Form>
      </Modal>
      <Modal
        title="采集元数据"
        open={syncOpen}
        onCancel={() => setSyncOpen(false)}
        onOk={() => syncForm.submit()}
        confirmLoading={syncing}
        okText="开始采集"
        width={520}
      >
        <Form form={syncForm} layout="vertical" onFinish={(v) => void handleSync(v)}>
          <Form.Item name="datasourceId" label="数据源" rules={[{ required: true, message: '请选择数据源' }]}>
            <Select
              placeholder="选择要采集的数据源"
              options={dataSources.map((d) => ({ value: d.id, label: `${d.name}（${d.type}）` }))}
            />
          </Form.Item>
          <Form.Item
            name="schemaName"
            label="库 / Schema"
            extra="留空则采集该数据源下全部非系统库，表数量多时耗时较长。"
          >
            <Input placeholder="例如：public，留空采集全部" allowClear />
          </Form.Item>
        </Form>
      </Modal>
    </>
  )
}
