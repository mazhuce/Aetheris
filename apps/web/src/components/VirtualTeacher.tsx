import { RobotOutlined } from '@ant-design/icons'
import './virtual-teacher.css'

export interface VirtualTeacherProps {
  mood?: 'attentive' | 'thinking' | 'curious' | 'encouraging'
  mouth?: number
  active?: boolean
  className?: string
}

export default function VirtualTeacher({ mood = 'attentive', mouth = 0, active = false, className = '' }: VirtualTeacherProps) {
  const level = active && Number.isFinite(mouth) ? Math.min(1, Math.max(0, mouth)) : 0
  return (
    <div className={`virtual-teacher ${className}`} data-mood={mood} role="img" aria-label="机器人">
      <RobotOutlined aria-hidden="true" />
      <span className="virtual-teacher-signal" aria-hidden="true" style={{ opacity: level }} />
    </div>
  )
}
