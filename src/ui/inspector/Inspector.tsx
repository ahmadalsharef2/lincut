// Context-sensitive inspector (SPEC §13.2 "Inspector", docs/UI-REFERENCE.md §6).
import type { KeyboardEvent, ReactNode } from 'react'
import type { Clip, Project, Ticks, VisualClip } from '../../../shared/model/types'
import { useEditorStore } from '../../store/editor'
import { Empty, HeaderTabs, type TabDef } from './controls'
import { frameTicks, usePlayheadT, useProject } from './hooks'
import { hasAudio, isVisual } from './model'
import { KeyRow } from './rows'
import { ProjectDetails } from './ProjectDetails'
import { VideoTab } from './tabs/VideoTab'
import { AdjustTab, AudioTab, SpeedTab } from './tabs/AudioSpeedAdjust'
import { ClipEffectsTab, ClipFilterTab, EffectClipTab, FilterClipTab } from './tabs/FilterEffects'
import { AnimationTab } from './tabs/AnimationTab'
import { TextTab } from './tabs/TextTab'
import { TransitionPanel } from './tabs/TransitionPanel'
import { KeyframeSection } from './tabs/KeyframeSection'
import { BlendSection, TransformSection } from './tabs/TransformSection'
import './inspector.css'

const T = (id: string, label: string): TabDef => ({ id, label })

function tabsFor(clip: Clip): TabDef[] {
  switch (clip.type) {
    case 'video':
      return [T('video', 'Video'), T('audio', 'Audio'), T('speed', 'Speed'), T('adjust', 'Adjust'), T('filter', 'Filter'), T('effects', 'Effects'), T('animation', 'Animation')]
    case 'image':
      return [T('video', 'Image'), T('adjust', 'Adjust'), T('filter', 'Filter'), T('effects', 'Effects'), T('animation', 'Animation')]
    case 'audio':
      return [T('audio', 'Audio'), T('speed', 'Speed')]
    case 'text':
      return [T('text', 'Text'), T('animation', 'Animation')]
    case 'sticker':
      return [T('sticker', 'Sticker'), T('animation', 'Animation')]
    case 'effect':
      return [T('effect', 'Effect')]
    case 'filter':
      return [T('filter', 'Filter')]
    case 'adjustment':
      return [T('adjust', 'Adjust')]
  }
}

function setTab(id: string): void {
  useEditorStore.getState().setInspectorTab(id)
}

function ClipInspector({ clip, project, t, frame }: { clip: Clip; project: Project; t: Ticks; frame: Ticks }) {
  const stored = useEditorStore((s) => s.inspectorTab)
  const tabs = tabsFor(clip)
  const active = tabs.some((x) => x.id === stored) ? (stored as string) : tabs[0].id
  const base = { project, t, frame }

  let body: ReactNode = null
  switch (clip.type) {
    case 'video':
    case 'image':
      if (active === 'video') body = <VideoTab key={clip.id} clip={clip} {...base} />
      else if (active === 'audio' && clip.type === 'video') body = <AudioTab clips={[clip]} {...base} />
      else if (active === 'speed' && clip.type === 'video') body = <SpeedTab key={clip.id} clip={clip} />
      else if (active === 'adjust') body = <AdjustTab clips={[clip]} {...base} />
      else if (active === 'filter') body = <ClipFilterTab clip={clip} {...base} />
      else if (active === 'effects') body = <ClipEffectsTab key={clip.id} clip={clip} {...base} />
      else if (active === 'animation') body = <AnimationTab key={clip.id} clip={clip} t={t} frame={frame} />
      break
    case 'audio':
      body = active === 'speed' ? <SpeedTab key={clip.id} clip={clip} /> : <AudioTab clips={[clip]} {...base} />
      break
    case 'text':
      body = active === 'animation' ? <AnimationTab key={clip.id} clip={clip} t={t} frame={frame} /> : <TextTab clip={clip} {...base} />
      break
    case 'sticker':
      body =
        active === 'animation' ? (
          <AnimationTab key={clip.id} clip={clip} t={t} frame={frame} />
        ) : (
          <>
            <TransformSection key={clip.id} clips={[clip]} {...base} />
            <BlendSection clips={[clip]} {...base} />
          </>
        )
      break
    case 'effect':
      body = <EffectClipTab clip={clip} {...base} />
      break
    case 'filter':
      body = <FilterClipTab clip={clip} {...base} />
      break
    case 'adjustment':
      body = <AdjustTab clips={[clip]} {...base} />
      break
  }

  return (
    <>
      <HeaderTabs tabs={tabs} active={active} onChange={setTab} />
      <div className="lci-body" data-testid="inspector-body" data-clip-type={clip.type}>
        {project.tracks[clip.trackId]?.locked && <div className="lci-banner">This track is locked. Unlock it in the timeline to edit.</div>}
        <KeyframeSection clip={clip} project={project} />
        {body}
      </div>
    </>
  )
}

function MultiInspector({ clips, project, t, frame }: { clips: Clip[]; project: Project; t: Ticks; frame: Ticks }) {
  const visual = clips.every(isVisual) ? (clips as VisualClip[]) : null
  const audio = clips.every(hasAudio) ? clips : null
  const ids = clips.map((c) => c.id).join(',')
  return (
    <>
      <HeaderTabs tabs={[T('multi', `${clips.length} clips`)]} active="multi" onChange={() => {}} />
      <div className="lci-body" data-testid="inspector-body" data-clip-type="multi">
        <div className="lci-title">
          {clips.length} clips selected
        </div>
        {visual && (
          <>
            <TransformSection key={ids} clips={visual} project={project} t={t} frame={frame} />
            <BlendSection clips={visual} project={project} t={t} frame={frame} />
          </>
        )}
        {audio && <KeyRow clips={audio} t={t} frame={frame} prop="volume" label="Volume" min={-60} max={20} step={0.1} unit="dB" def={0} />}
        {!visual && !audio && <Empty>The selected clips have no properties in common.</Empty>}
      </div>
    </>
  )
}

/** Top-right properties panel. Nothing selected → project details. */
export function Inspector() {
  const project = useProject()
  const selection = useEditorStore((s) => s.selection)
  const t = usePlayheadT()

  if (!project) return <div className="lci"><Empty>No project open</Empty></div>
  const frame = frameTicks(project)
  const transition = selection.transitionId ? project.transitions[selection.transitionId] : undefined
  const clips = selection.clipIds.map((id) => project.clips[id]).filter((c): c is Clip => !!c)

  let content: ReactNode
  if (transition) {
    content = (
      <>
        <HeaderTabs tabs={[T('transition', 'Transition')]} active="transition" onChange={() => {}} />
        <div className="lci-body" data-testid="inspector-body" data-clip-type="transition">
          <TransitionPanel tr={transition} project={project} />
        </div>
      </>
    )
  } else if (clips.length === 1) {
    content = <ClipInspector clip={clips[0]} project={project} t={t} frame={frame} />
  } else if (clips.length > 1) {
    content = <MultiInspector clips={clips} project={project} t={t} frame={frame} />
  } else {
    content = (
      <>
        <HeaderTabs tabs={[T('project', 'Project')]} active="project" onChange={() => {}} />
        <div className="lci-body" data-testid="inspector-body" data-clip-type="none">
          <ProjectDetails project={project} />
        </div>
      </>
    )
  }
  return (
    <div className="lci" data-testid="inspector" onKeyDown={onKeyframeKey}>
      {content}
    </div>
  )
}

/** Alt+Shift+K toggles the keyframe of the focused property row (SPEC §14 reconciliation note). */
function onKeyframeKey(e: KeyboardEvent<HTMLDivElement>): void {
  if (!(e.altKey && e.shiftKey && e.code === 'KeyK')) return
  const row = (e.target as HTMLElement).closest('[data-prop]')
  const btn = row?.querySelector<HTMLButtonElement>('.lc-kf__btn:not(.lc-kf__btn--arrow)')
  if (btn) {
    e.preventDefault()
    e.stopPropagation()
    btn.click()
  }
}
