import { describe, expect, it } from 'vitest'
import { produce } from 'immer'
import type { Project } from '../../../shared/model/types'
import { formatShort, formatTimecode, secToTicks, snapFps, TPS } from '../../../shared/time'
import { createProject, defaultProjectName, dimsForRatio } from '../../../shared/model/defaults'
import { migrate } from '../../../shared/model/migrate'
import { checkInvariants } from '../../../shared/model/invariants'
import { nearestCut, projectDuration, snapCandidates, trackForDrop } from '../../../shared/model/selectors'
import { addTextClip, applyTransitionToAll, defaultCtx, moveClips, setCanvas, type Command } from '../../../shared/commands'

const ctx = defaultCtx()
function run<A>(p: Project, cmd: Command<A>, args: A): Project {
  return produce(p, (d) => { cmd(d as Project, args, ctx) })
}

describe('time', () => {
  it('snaps fps and formats timecodes', () => {
    expect(snapFps(29.97003, false)).toEqual({ num: 30000, den: 1001 })
    expect(snapFps(25, true)).toEqual({ num: 30, den: 1 })
    expect(formatTimecode(secToTicks(3725) + Math.round(TPS / 30) * 12, { num: 30, den: 1 })).toBe('01:02:05:12')
    expect(formatShort(secToTicks(75.9))).toBe('01:15')
  })
})

describe('defaults', () => {
  it('creates a valid empty project', () => {
    const p = createProject({ now: '2026-11-15T10:00:00.000Z' })
    expect(p.canvas).toMatchObject({ width: 1920, height: 1080, aspect: '16:9', adapted: true })
    expect(p.visualTrackOrder).toHaveLength(1)
    expect(checkInvariants(p)).toEqual([])
    expect(defaultProjectName(['1115'], new Date(2026, 10, 15))).toBe('1115 (2)')
    expect(dimsForRatio(9 / 16)).toEqual({ width: 1080, height: 1920 })
  })

  it('migrate repairs a partial file', () => {
    const p = migrate({ id: 'x', name: 'Old', schemaVersion: 1, tracks: {}, clips: {} })
    expect(checkInvariants(p)).toEqual([])
    expect(p.editor.magnet).toBe(true)
  })
})

describe('overlay placement + selectors', () => {
  it('stacks overlapping text on a new track and snaps', () => {
    let p = createProject()
    p = run(p, addTextClip, { at: 0, text: 'A' })
    p = run(p, addTextClip, { at: secToTicks(1), text: 'B' })
    expect(p.visualTrackOrder).toHaveLength(3)
    expect(trackForDrop(p, 'text', secToTicks(10), secToTicks(3))).not.toBeNull()
    expect(projectDuration(p)).toBe(secToTicks(4))
    expect(snapCandidates(p, [], secToTicks(2))).toContain(secToTicks(2))
    expect(nearestCut(p, p.visualTrackOrder[0], 5)).toEqual({ index: 0, time: 0 })
    // move B back onto A's track where it no longer overlaps
    const b = Object.values(p.clips).find((c) => c.type === 'text' && c.text === 'B')!
    const aTrack = Object.values(p.clips).find((c) => c.type === 'text' && c.text === 'A')!.trackId
    p = run(p, moveClips, { clipIds: [b.id], delta: secToTicks(2), targetTrackId: aTrack })
    expect(p.clips[b.id].trackId).toBe(aTrack)
    expect(p.visualTrackOrder).toHaveLength(2)
    p = run(p, setCanvas, { patch: { aspect: '9:16' } })
    expect(p.canvas).toMatchObject({ width: 1080, height: 1920, adapted: false })
    p = run(p, applyTransitionToAll, { trackId: p.visualTrackOrder[0], type: 'dissolve' })
    expect(checkInvariants(p)).toEqual([])
  })
})
