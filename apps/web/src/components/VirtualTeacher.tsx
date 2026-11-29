import { INTERVIEW_PORTRAIT_ASSETS as base } from './interviewAssets'
import './virtual-teacher.css'

export interface VirtualTeacherProps {
  mood?: 'attentive' | 'thinking' | 'curious' | 'encouraging'
  mouth?: number
  active?: boolean
  className?: string
}

/** 同尺寸透明图层共享坐标；嘴型不移动人物，避免面部漂移。 */
export default function VirtualTeacher({ mood = 'attentive', mouth = 0, active = false, className = '' }: VirtualTeacherProps) {
  const opening = Number.isFinite(mouth) ? Math.min(1, Math.max(0, mouth)) : 0
  const expression = mood === 'encouraging' ? 'smile' : mood === 'thinking' || mood === 'curious' ? 'thoughtful' : null
  return (
    <div className={`virtual-teacher ${className}`} data-active={active} data-mood={mood} data-mouth={opening > .58 ? 'open' : opening > .12 ? 'mid' : 'closed'} role="img" aria-label="林序老师">
      <div className="virtual-teacher__portrait">
        <img src={`${base}portrait.webp`} alt="" draggable={false} />
        <img className="virtual-teacher__expression" data-visible={expression === 'thoughtful'} src={`${base}thoughtful.webp`} alt="" draggable={false} loading="eager" />
        <img className="virtual-teacher__expression" data-visible={expression === 'smile'} src={`${base}smile.webp`} alt="" draggable={false} loading="eager" />
        {active && <img className="virtual-teacher__blink" src={`${base}blink.webp`} alt="" draggable={false} />}
        {/* 始终预载两个嘴型并保留节点，发音与切换时仅修改可见性。 */}
        <img className="virtual-teacher__mouth virtual-teacher__mouth--mid" src={`${base}mid.webp`} alt="" draggable={false} loading="eager" />
        <img className="virtual-teacher__mouth virtual-teacher__mouth--open" src={`${base}open.webp`} alt="" draggable={false} loading="eager" />
      </div>
    </div>
  )
}
