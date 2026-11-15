// Smoke test: every inspector view renders for every selection kind without throwing.
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'

vi.mock('../../engine', () => ({ previewEngine: { seek: () => {} } }))

import { createProject } from '../../../shared/model/defaults'
import type { MediaAsset } from '../../../shared/model/types'
import {
  addAdjustmentClip,
  addAssets,
  addEffectClip,
  addFilterClip,
  addStickerClip,
  addTextClip,
  addTransition,
  insertMediaClip,
  splitClips,
} from '../../../shared/commands/index'
import { secToTicks } from '../../../shared/time'
import { useProjectStore } from '../../store/project'
import { useEditorStore } from '../../store/editor'
import { Inspector } from './Inspector'
import { change, commitGesture, run } from './gesture'
import { setValueMany, toggleKeyMany } from './cmds'
import { keyStateAt, valueAt } from './model'

// SSR reads zustand's initial-state snapshot; copy the live state into it before each render.
function render(): string {
  Object.assign(useProjectStore.getInitialState(), useProjectStore.getState())
  Object.assign(useEditorStore.getInitialState(), useEditorStore.getState())
  return renderToString(createElement(Inspector))
}

const asset = (id: string, kind: 'video' | 'image' | 'audio'): MediaAsset => ({
  id,
  kind,
  name: `${id}.bin`,
  path: `/tmp/${id}`,
  origin: 'user',
  size: 1,
  mtimeMs: 1,
  fingerprint: id,
  importedAt: new Date().toISOString(),
  duration: kind === 'image' ? 0 : secToTicks(10),
  startOffset: 0,
  container: 'mov',
  video:
    kind === 'audio'
      ? null
      : {
          width: 1920, height: 1080, codedWidth: 1920, codedHeight: 1080, rotation: 0, sar: { num: 1, den: 1 },
          codec: 'h264', profile: null, pixFmt: 'yuv420p', bitDepth: 8, hasAlpha: false,
          fps: kind === 'image' ? { num: 0, den: 1 } : { num: 30, den: 1 }, isVFR: false, interlaced: false,
          color: { matrix: 'bt709', transfer: 'bt709', primaries: 'bt709', range: 'tv' }, hdr: false, frameCount: 300,
        },
  audio: kind === 'image' ? null : { codec: 'aac', sampleRate: 48000, channels: 2, streamIndex: 1 },
})

const TABS = ['video', 'audio', 'speed', 'adjust', 'filter', 'effects', 'animation', 'text', 'sticker', 'effect', 'project', 'none']

describe('Inspector', () => {
  it('renders every selection kind and tab', () => {
    const store = useProjectStore.getState()
    store.load(createProject({ name: 'Smoke' }))
    const ap = useProjectStore.getState().apply
    ap(addAssets, { assets: [asset('v1', 'video'), asset('i1', 'image'), asset('a1', 'audio')] })
    ap(insertMediaClip, { assetId: 'v1', target: 'main', at: 0 })
    ap(insertMediaClip, { assetId: 'i1', target: 'main', at: secToTicks(10) })
    ap(insertMediaClip, { assetId: 'a1', target: 'auto', at: 0 })
    ap(addTextClip, { at: 0, text: 'Hello' })
    ap(addStickerClip, { at: 0, source: { kind: 'emoji', char: '😀' } })
    ap(addEffectClip, { at: 0, effectType: 'glitch' })
    ap(addFilterClip, { at: 0, presetId: 'vivid' })
    ap(addAdjustmentClip, { at: 0 })
    ap(splitClips, { clipIds: 'all', at: secToTicks(5) })
    const p0 = useProjectStore.getState().project!
    const main = p0.tracks[p0.visualTrackOrder[0]]
    ap(addTransition, { trackId: main.id, fromClipId: main.clipIds[0], toClipId: main.clipIds[1], type: 'dissolve' })

    const p = useProjectStore.getState().project!
    const html: string[] = []
    // Nothing selected.
    useEditorStore.setState({ selection: { clipIds: [], transitionId: null, keyframe: null } })
    html.push(render())
    expect(html[0]).toContain('Details')
    // Each clip, each tab.
    const types = new Set<string>()
    for (const c of Object.values(p.clips)) {
      types.add(c.type)
      for (const tab of TABS) {
        useEditorStore.setState({ selection: { clipIds: [c.id], transitionId: null, keyframe: null }, inspectorTab: tab })
        html.push(render())
      }
    }
    expect(types.size).toBe(8)
    // Multi + transition.
    useEditorStore.setState({ selection: { clipIds: Object.keys(p.clips), transitionId: null, keyframe: null } })
    html.push(render())
    const trId = Object.keys(p.transitions)[0]
    expect(trId).toBeTruthy()
    useEditorStore.setState({ selection: { clipIds: [], transitionId: trId, keyframe: null } })
    const trHtml = render()
    expect(trHtml).toContain('Apply to all')
    expect(html.every((h) => h.length > 50)).toBe(true)
  })

  it('one gesture is one undo step; keyframes toggle at the playhead', () => {
    useProjectStore.getState().load(createProject({ name: 'Gesture' }))
    useProjectStore.getState().apply(addTextClip, { at: 0, text: 'Hi' })
    const id = Object.keys(useProjectStore.getState().project!.clips)[0]
    const opacity = () => {
      const c = useProjectStore.getState().project!.clips[id]
      return c.type === 'text' ? c.opacity : NaN
    }
    change('k', 'Change opacity', setValueMany, { clipIds: [id], prop: 'opacity', value: 0.5, at: 0 })
    change('k', 'Change opacity', setValueMany, { clipIds: [id], prop: 'opacity', value: 0.3, at: 0 })
    commitGesture()
    expect(opacity()).toBeCloseTo(0.3)
    useProjectStore.getState().undo()
    expect(opacity()).toBeCloseTo(1)

    const at = secToTicks(1)
    run(toggleKeyMany, { clipIds: [id], prop: 'transform.x', at }, 'Keyframe')
    run(setValueMany, { clipIds: [id], prop: 'transform.x', value: 0.25, at: secToTicks(2) }, 'Move')
    const c = useProjectStore.getState().project!.clips[id]
    const frame = secToTicks(1 / 30)
    expect(keyStateAt(c, 'transform.x', at, frame)).toBe('here')
    expect(keyStateAt(c, 'transform.x', secToTicks(1.5), frame)).toBe('other')
    expect(valueAt(c, 'transform.x', secToTicks(1.5))).toBeCloseTo(0.125)
  })
})
