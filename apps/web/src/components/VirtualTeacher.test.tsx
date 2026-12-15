import { render, screen } from '@testing-library/react'
import VirtualTeacher from './VirtualTeacher'

it('各状态保持同一个无姓名机器人，只用指示灯反馈语音强度', () => {
  const { rerender } = render(<VirtualTeacher mood="thinking" mouth={2} />)
  const robot = screen.getByRole('img', { name: '机器人' })
  const icon = robot.querySelector('.anticon-robot svg')
  const signal = robot.querySelector('.virtual-teacher-signal')
  expect(icon).toBeInTheDocument()
  expect(robot.querySelector('img')).toBeNull()
  expect(signal).toHaveStyle({ opacity: '0' })
  rerender(<VirtualTeacher active mood="encouraging" mouth={.3} />)
  expect(robot.querySelector('.anticon-robot svg')).toBe(icon)
  expect(signal).toHaveStyle({ opacity: '0.3' })
  rerender(<VirtualTeacher active mouth={2} />)
  expect(signal).toHaveStyle({ opacity: '1' })
  rerender(<VirtualTeacher active mouth={Number.NaN} />)
  expect(signal).toHaveStyle({ opacity: '0' })
})
