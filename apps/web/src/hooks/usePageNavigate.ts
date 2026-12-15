import { App } from 'antd'
import { useNavigate, type NavigateOptions } from 'react-router-dom'

/** 按钮和菜单触发的跳转没有调用方等待结果，失败时在当前页面提示。 */
export function usePageNavigate() {
  const navigate = useNavigate()
  const { message } = App.useApp()
  return (to: string, options?: NavigateOptions) => {
    Promise.resolve(navigate(to, options)).catch(() => {
      message.error('页面打开失败，请重试。')
    })
  }
}
