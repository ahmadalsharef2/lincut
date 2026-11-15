import { describe, expect, it } from 'vitest'
import { produce } from 'immer'
import type { MediaAsset, Project, VideoClip } from '../../../shared/model/types'
import { createProject } from '../../../shared/model/defaults'
import { checkInvariants } from '../../../shared/model/invariants'
import { secToTicks, ticksPerFrame } from '../../../shared/time'
import {
  addAssets, addTextClip, addTransition, defaultCtx, deleteClips, deleteLeft, duplicateClips, insertMediaClip, moveClips,
  setSpeed, splitClips, toggleKeyframe, trimClip, type Command,
} from '../../../shared/commands'
import { useProjectStore } from '../../../src/store/project'

const S = secToTicks

function asset(id: string, sec: number, w = 1920, h = 1080, kind: MediaAsset['kind'] = 'video'): MediaAsset {
  return {
    id, kind, name: id + '.mp4', path: '/tmp/' + id, origin: 'user', size: 1, mtimeMs: 0, fingerprint: 'fp' + id,
    importedAt: '', duration: kind === 'image' ? 0 : S(sec), startOffset: 0, container: 'mp4',
    video: kind === 'audio' ? null : {
      width: w, height: h, codedWidth: w, codedHeight: h, rotation: 0, sar: { num: 1, den: 1 }, codec: 'h264', profile: null,
      pixFmt: 'yuv420p', bitDepth: 8, hasAlpha: false, fps: { num: 30, den: 1 }, isVFR: false, interlaced: false,
      color: { matrix: 'bt709', transfer: 'bt709', primaries: 'bt709', range: 'tv' }, hdr: false, frameCount: 0,
    },
    audio: kind === 'image' ? null : { codec: 'aac', sampleRate: 48000, channels: 2, streamIndex: 1 },
  }
}

const ctx = defaultCtx()
function run<A>(p: Project, cmd: Command<A>, args: A) {
  let res: ReturnType<Command<A>> = undefined
  const next = produce(p, (d) => { res = cmd(d as Project, args, ctx) })
  return { p: next, res: res as unknown as { ok: boolean; createdIds?: string[] } }
}
const mainClips = (p: Project) => p.tracks[p.visualTrackOrder[0]].clipIds.map((id) => p.clips[id])

function base() {
  let p = createProject({ name: 't' })
  p = run(p, addAssets, { assets: [asset('a', 10), asset('b', 4, 1080, 1920)] }).p
  return p
}

describe('commands', () => {
  it('inserts on the magnetic main track and adapts the canvas', () => {
    let p = base()
    p = run(p, insertMediaClip, { assetId: 'b', target: 'auto', at: 0 }).p
    expect(p.canvas.width).toBe(1080)
    expect(p.canvas.height).toBe(1920)
    expect(p.canvas.adapted).toBe(false)
    p = run(p, insertMediaClip, { assetId: 'a', target: 'auto', at: S(100) }).p
    const m = mainClips(p)
    expect(m.map((c) => c.start)).toEqual([0, S(4)])
    // insert at 1 s snaps to the nearest cut (0) and ripples
    p = run(p, insertMediaClip, { assetId: 'a', target: 'main', at: S(1) }).p
    expect(mainClips(p).map((c) => (c as VideoClip).assetId)).toEqual(['a', 'b', 'a'])
    expect(checkInvariants(p)).toEqual([])
  })

  it('splits, ripple-deletes and trims', () => {
    let p = base()
    p = run(p, insertMediaClip, { assetId: 'a', target: 'auto', at: 0 }).p
    const r = run(p, splitClips, { clipIds: 'auto', at: S(4) })
    p = r.p
    expect(r.res.ok).toBe(true)
    const [l, rt] = mainClips(p) as VideoClip[]
    expect(l.duration).toBe(S(4))
    expect(rt.start).toBe(S(4))
    expect(rt.sourceIn).toBe(S(4))
    p = run(p, deleteClips, { clipIds: [l.id] }).p
    const [only] = mainClips(p) as VideoClip[]
    expect(only.start).toBe(0)
    expect(only.sourceIn).toBe(S(4))
    p = run(p, trimClip, { clipId: only.id, edge: 'end', to: S(2) }).p
    expect(p.clips[only.id].duration).toBe(S(2))
    p = run(p, trimClip, { clipId: only.id, edge: 'start', to: S(1) }).p
    expect((p.clips[only.id] as VideoClip).sourceIn).toBe(S(5))
    expect(p.clips[only.id].start).toBe(0)
    expect(checkInvariants(p)).toEqual([])
  })

  it('linkage shifts attached text when main clips ripple', () => {
    let p = base()
    p = run(p, insertMediaClip, { assetId: 'a', target: 'auto', at: 0 }).p
    p = run(p, insertMediaClip, { assetId: 'a', target: 'auto', at: S(10) }).p
    const t = run(p, addTextClip, { at: S(12), text: 'Hello' })
    p = t.p
    const textId = t.res.createdIds![0]
    const first = mainClips(p)[0]
    p = run(p, deleteClips, { clipIds: [first.id] }).p
    expect(p.clips[textId].start).toBe(S(2))
    expect(checkInvariants(p)).toEqual([])
  })

  it('transitions, duplicate, move, delete-left, speed, keyframes stay valid', () => {
    let p = base()
    p = run(p, insertMediaClip, { assetId: 'a', target: 'auto', at: 0 }).p
    p = run(p, splitClips, { clipIds: 'auto', at: S(5) }).p
    const [a, b] = mainClips(p)
    const tr = run(p, addTransition, { trackId: p.visualTrackOrder[0], fromClipId: a.id, toClipId: b.id, type: 'dissolve' })
    p = tr.p
    expect(tr.res.ok).toBe(true)
    expect(Object.keys(p.transitions)).toHaveLength(1)
    p = run(p, duplicateClips, { clipIds: [a.id] }).p
    expect(mainClips(p)).toHaveLength(3)
    p = run(p, moveClips, { clipIds: [b.id], delta: -S(10), targetTrackId: p.visualTrackOrder[0] }).p
    expect(mainClips(p)[0].id).toBe(b.id)
    p = run(p, deleteLeft, { at: S(1), clipIds: [b.id] }).p
    expect(p.clips[b.id].duration).toBe(S(4))
    p = run(p, setSpeed, { clipId: b.id, rate: 2 }).p
    expect(p.clips[b.id].duration).toBe(S(2))
    p = run(p, toggleKeyframe, { clipId: b.id, prop: 'opacity', at: 0 }).p
    expect(p.clips[b.id].keyframes.opacity).toHaveLength(1)
    expect(checkInvariants(p)).toEqual([])
    expect(ticksPerFrame(p.canvas.fps)).toBeGreaterThan(0)
  })

  it('store apply / undo / redo / gestures', () => {
    const st = useProjectStore.getState()
    st.load(base())
    st.apply(insertMediaClip, { assetId: 'a', target: 'auto', at: 0 })
    expect(Object.keys(useProjectStore.getState().project!.clips)).toHaveLength(1)
    const id = Object.keys(useProjectStore.getState().project!.clips)[0]
    st.apply(splitClips, { clipIds: [id], at: S(3) })
    expect(Object.keys(useProjectStore.getState().project!.clips)).toHaveLength(2)
    st.undo()
    expect(Object.keys(useProjectStore.getState().project!.clips)).toHaveLength(1)
    st.redo()
    expect(Object.keys(useProjectStore.getState().project!.clips)).toHaveLength(2)
    st.begin('Trim')
    st.update(trimClip, { clipId: id, edge: 'end', to: S(1) })
    st.update(trimClip, { clipId: id, edge: 'end', to: S(2) })
    st.commit()
    expect(useProjectStore.getState().project!.clips[id].duration).toBe(S(2))
    st.undo()
    expect(useProjectStore.getState().project!.clips[id].duration).toBe(S(3))
    expect(useProjectStore.getState().canRedo).toBe(true)
  })
})
