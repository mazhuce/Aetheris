import { render, screen } from '@testing-library/react'
import VirtualTeacher from './VirtualTeacher'

it('图层共享原图坐标，静止时没有眨眼，嘴型受输入范围约束', () => {
  const { container, rerender } = render(<VirtualTeacher mood="thinking" mouth={2} />)
  expect(screen.getByRole('img', { name: '林序老师' })).toHaveAttribute('data-active', 'false')
  expect(container.querySelector('img[src$="thoughtful.webp"]')).toBeTruthy()
  expect(container.querySelector('img[src$="open.webp"]')).toBeTruthy()
  expect(container.querySelector('img[src$="blink.webp"]')).toBeNull()
  const mid = container.querySelector('img[src$="mid.webp"]')
  const open = container.querySelector('img[src$="open.webp"]')
  rerender(<VirtualTeacher active mood="encouraging" mouth={.3} />)
  expect(container.querySelector('img[src$="mid.webp"]')).toBe(mid)
  expect(container.querySelector('img[src$="open.webp"]')).toBe(open)
  expect(screen.getByRole('img')).toHaveAttribute('data-mouth', 'mid')
  rerender(<VirtualTeacher active mood="encouraging" mouth={Number.NaN} />)
  expect(container.querySelector('img[src$="smile.webp"]')).toBeTruthy()
  expect(container.querySelector('img[src$="blink.webp"]')).toBeTruthy()
  expect(screen.getByRole('img')).toHaveAttribute('data-mouth', 'closed')
  expect(container.querySelector('img[src$="thoughtful.webp"]')).toHaveAttribute('data-visible', 'false')
})
