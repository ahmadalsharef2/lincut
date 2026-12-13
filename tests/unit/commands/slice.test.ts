import { afterAll, describe, expect, it, vi } from 'vitest'
import type { MediaAsset, Project } from '../../../shared/model/types'
import { createProject } from '../../../shared/model/defaults'
import { checkInvariants } from '../../../shared/model/invariants'
import { secToTicks } from '../../../shared/time'
import {
  addAssets, addEffectToClip, addTextClip, addTransition, applyFilterToClip, deleteClips, insertMediaClip, splitClips, updateClip,
} from '../../../shared/commands'

const saves: Project[] = []
;(globalThis as unknown as { window: unknown }).window = {
  lincut: {
    projects: { save: async (p: Project) => { saves.push(p); return { ok: true, modifiedAt: new Date().toISOString(), bytes: 1 } } },
    media: { onDerived: () => () => {}, peaks: async () => null, derived: async () => [] },
  },
}

const S = secToTicks
const mk = (id: string, kind: MediaAsset['kind'], sec: number): MediaAsset => ({
  id, kind, name: id, path: '/f/' + id, origin: 'user', size: 1, mtimeMs: 0, fingerprint: id, importedAt: '',
  duration: kind === 'image' ? 0 : S(sec), startOffset: 0, container: 'x',
  video: kind === 'audio' ? null : {
    width: 1920, height: 1080, codedWidth: 1920, codedHeight: 1080, rotation: 0, sar: { num: 1, den: 1 }, codec: 'h264',
    profile: null, pixFmt: 'yuv420p', bitDepth: 8, hasAlpha: false, fps: kind === 'image' ? { num: 0, den: 1 } : { num: 30, den: 1 },
    isVFR: false, interlaced: false, color: { matrix: 'bt709', transfer: 'bt709', primaries: 'bt709', range: 'tv' }, hdr: false, frameCount: 0,
  },
  audio: kind === 'image' ? null : { codec: 'aac', sampleRate: 48000, channels: 2, streamIndex: 0 },
})

describe('vertical slice through the store', () => {
  afterAll(() => { vi.useRealTimers() })
  it('import → add → split → delete → text → filter/effect/transition → autosave', async () => {
    vi.useFakeTimers()
    const store = await import('../../../src/store')
    const st = store.useProjectStore.getState()
    st.load(createProject({ name: 'slice' }))
    const ok = (r: { ok: boolean; error?: string; createdIds?: string[] }) => { expect(r.error ?? 'ok').toBe('ok'); return r }
    ok(st.apply(addAssets, { assets: [mk('clip', 'video', 10), mk('music', 'audio', 30), mk('photo', 'image', 0)] }))
    ok(st.apply(insertMediaClip, { assetId: 'clip', target: 'auto', at: 0 }))
    ok(st.apply(insertMediaClip, { assetId: 'photo', target: 'auto', at: S(10) }))
    ok(st.apply(insertMediaClip, { assetId: 'music', target: 'auto', at: 0 }))
    let p = store.useProjectStore.getState().project!
    expect(p.audioTrackOrder).toHaveLength(1)
    const clipId = p.tracks[p.visualTrackOrder[0]].clipIds[0]
    store.useEditorStore.getState().select([clipId])
    const split = ok(st.apply(splitClips, { clipIds: 'auto', at: S(4) }))
    ok(st.apply(deleteClips, { clipIds: [clipId] }))
    p = store.useProjectStore.getState().project!
    expect(store.useEditorStore.getState().selection.clipIds).toEqual([]) // pruned
    const main = p.tracks[p.visualTrackOrder[0]].clipIds
    expect(main[0]).toBe(split.createdIds![0])
    const text = ok(st.apply(addTextClip, { at: 0 }))
    ok(st.apply(updateClip, { clipId: text.createdIds![0], patch: { text: 'Hello' } }))
    ok(st.apply(applyFilterToClip, { clipId: main[0], presetId: 'vivid' }))
    ok(st.apply(addEffectToClip, { clipId: main[0], effectType: 'blur' }))
    ok(st.apply(addTransition, { trackId: p.visualTrackOrder[0], fromClipId: main[0], toClipId: main[1], type: 'dissolve' }))
    p = store.useProjectStore.getState().project!
    expect(p.clips[text.createdIds![0]].name).toBe('Hello')
    expect(checkInvariants(p)).toEqual([])
    expect(store.useProjectStore.getState().dirty).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(saves.length).toBeGreaterThan(0)
    expect(store.useProjectStore.getState().dirty).toBe(false)
    expect(store.saveStatusStore.getState().state).toBe('saved')
  })
})
