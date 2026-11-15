import { Trash2 } from 'lucide-react'
import type { Clip, Ease, Project } from '../../../../shared/model/types'
import { removeKeyframe, setKeyframeEase } from '../../../../shared/commands/index'
import { TPS } from '../../../../shared/time'
import { useEditorStore } from '../../../store/editor'
import { Field, Section, SelectInput, type SelectOption } from '../controls'
import { run } from '../gesture'

type SimpleEase = 'linear' | 'hold' | 'easeIn' | 'easeOut' | 'easeInOut'
const EASES: SelectOption<SimpleEase>[] = [
  { value: 'linear', label: 'Linear' },
  { value: 'easeIn', label: 'Ease in' },
  { value: 'easeOut', label: 'Ease out' },
  { value: 'easeInOut', label: 'Ease in-out' },
  { value: 'hold', label: 'Hold' },
]
const easeId = (e: Ease): SimpleEase => (typeof e === 'string' ? e : 'linear')

/** Easing of the keyframe selected on the timeline (SPEC F13). */
export function KeyframeSection({ clip, project }: { clip: Clip; project: Project }) {
  const sel = useEditorStore((s) => s.selection.keyframe)
  if (!sel || sel.clipId !== clip.id) return null
  const key = clip.keyframes[sel.prop]?.find((k) => k.id === sel.keyId)
  if (!key) return null
  const fps = project.canvas.fps.num / project.canvas.fps.den
  const frames = Math.round((key.t / TPS) * fps)
  return (
    <Section
      title={`Keyframe · ${sel.prop}`}
      testId="inspector-keyframe"
      right={
        <button
          type="button"
          className="lci-icon-btn is-danger"
          title="Delete keyframe"
          onClick={() => {
            if (run(removeKeyframe, { clipId: clip.id, prop: sel.prop, keyId: sel.keyId }, 'Delete keyframe')) {
              useEditorStore.getState().selectKeyframe(null)
            }
          }}
        >
          <Trash2 size={13} strokeWidth={1.75} />
        </button>
      }
    >
      <Field label="Time">
        <span className="lc-mono">
          {(key.t / TPS).toFixed(2)}s · frame {frames}
        </span>
      </Field>
      <Field label="Easing">
        <SelectInput<SimpleEase>
          value={easeId(key.ease)}
          options={EASES}
          onChange={(ease) => run(setKeyframeEase, { clipId: clip.id, prop: sel.prop, keyId: sel.keyId, ease }, 'Keyframe easing')}
        />
      </Field>
    </Section>
  )
}
