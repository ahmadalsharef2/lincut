// shared/model/invariants.ts — W1. SPEC §5.4 checks. Returns human-readable violations (empty = valid).
import type { AnimProp, Project } from './types.ts';
import { TRACK_ACCEPTS } from './types.ts';
import { secToTicks, ticksPerFrame } from '../time.ts';
import { propRange } from './props.ts';

export function checkInvariants(p: Project): string[] {
  const errs: string[] = [];
  const tpf = ticksPerFrame(p.canvas.fps);
  // 1. main track + orders
  const mainId = p.visualTrackOrder[0];
  const main = mainId ? p.tracks[mainId] : undefined;
  if (!main) errs.push('1: no main track at visualTrackOrder[0]');
  else if (!main.isMain || main.kind !== 'video') errs.push('1: visualTrackOrder[0] is not a main video track');
  const seen = new Map<string, number>();
  for (const id of [...p.visualTrackOrder, ...p.audioTrackOrder]) seen.set(id, (seen.get(id) ?? 0) + 1);
  for (const [id, t] of Object.entries(p.tracks)) {
    if (seen.get(id) !== 1) errs.push(`1: track ${id} appears ${seen.get(id) ?? 0}× in orders`);
    if (t.isMain && id !== mainId) errs.push(`1: extra main track ${id}`);
    if (t.kind === 'audio' && !p.audioTrackOrder.includes(id)) errs.push(`1: audio track ${id} not in audioTrackOrder`);
    if (t.kind !== 'audio' && p.audioTrackOrder.includes(id)) errs.push(`1: visual track ${id} in audioTrackOrder`);
  }
  for (const id of seen.keys()) if (!p.tracks[id]) errs.push(`1: order references missing track ${id}`);
  // 2–4. clips on tracks
  const owner = new Map<string, string>();
  for (const t of Object.values(p.tracks)) {
    let prevEnd = -Infinity;
    for (const cid of t.clipIds) {
      const c = p.clips[cid];
      if (!c) { errs.push(`2: track ${t.id} lists missing clip ${cid}`); continue; }
      if (owner.has(cid)) errs.push(`2: clip ${cid} on two tracks`);
      owner.set(cid, t.id);
      if (c.trackId !== t.id) errs.push(`2: clip ${cid} trackId mismatch`);
      if (!TRACK_ACCEPTS[t.kind].includes(c.type)) errs.push(`2: ${c.type} clip ${cid} on ${t.kind} track`);
      if (c.start < prevEnd) errs.push(`3: clip ${cid} overlaps/unsorted on ${t.id}`);
      prevEnd = c.start + c.duration;
      if (c.start % tpf !== 0 && Math.abs(Math.round(c.start / tpf) * tpf - c.start) > 1) errs.push(`4: clip ${cid} start not frame-aligned`);
      if (c.duration < tpf) errs.push(`4: clip ${cid} shorter than a frame`);
    }
  }
  for (const id of Object.keys(p.clips)) if (!owner.has(id)) errs.push(`2: clip ${id} on no track`);
  // 5. media bounds
  for (const c of Object.values(p.clips)) {
    if (c.type !== 'video' && c.type !== 'audio') continue;
    const a = p.assets[c.assetId];
    if (!a) { errs.push(`5: clip ${c.id} references missing asset`); continue; }
    if (c.sourceIn < 0) errs.push(`5: clip ${c.id} sourceIn < 0`);
    if (c.sourceIn + c.duration * c.speed.rate > a.duration + tpf * Math.max(1, c.speed.rate) + 1) errs.push(`5: clip ${c.id} exceeds media`);
  }
  // 6. magnetic main
  if (main && p.editor.magnet) {
    let t = 0;
    for (const cid of main.clipIds) {
      const c = p.clips[cid];
      if (!c) continue;
      if (c.start !== t) { errs.push(`6: main track gap/overlap at clip ${cid}`); break; }
      t = c.start + c.duration;
    }
  }
  // 7. transitions
  const cuts = new Set<string>();
  for (const tr of Object.values(p.transitions)) {
    const a = p.clips[tr.fromClipId], b = p.clips[tr.toClipId];
    if (!a || !b || a.trackId !== tr.trackId || b.trackId !== tr.trackId) { errs.push(`7: transition ${tr.id} clips invalid`); continue; }
    if (a.start + a.duration !== b.start) errs.push(`7: transition ${tr.id} clips not adjacent`);
    const k = tr.fromClipId + '>' + tr.toClipId;
    if (cuts.has(k)) errs.push(`7: two transitions on cut ${k}`);
    cuts.add(k);
    const max = Math.min(secToTicks(5), a.duration, b.duration);
    if (tr.duration < secToTicks(0.1) - tpf || tr.duration > max) errs.push(`7: transition ${tr.id} duration out of range`);
  }
  // 8. empty non-main tracks
  for (const t of Object.values(p.tracks)) if (!t.isMain && t.clipIds.length === 0) errs.push(`8: empty track ${t.id}`);
  // 9. keyframes
  for (const c of Object.values(p.clips)) {
    for (const [prop, keys] of Object.entries(c.keyframes)) {
      if (!keys) continue;
      for (let i = 0; i < keys.length; i++) {
        if (i > 0 && keys[i].t <= keys[i - 1].t) errs.push(`9: clip ${c.id} ${prop} keys unsorted/duplicate`);
        const r = propRange(prop as AnimProp, c);
        if (keys[i].v < r.min || keys[i].v > r.max) errs.push(`9: clip ${c.id} ${prop} value out of range`);
      }
    }
  }
  // 10. fades + animations
  for (const c of Object.values(p.clips)) {
    if ('fadeIn' in c && c.fadeIn + c.fadeOut > c.duration) errs.push(`10: clip ${c.id} fades exceed duration`);
    if ('anim' in c && (c.anim.in?.duration ?? 0) + (c.anim.out?.duration ?? 0) > c.duration) errs.push(`10: clip ${c.id} anims exceed duration`);
  }
  return errs;
}

export function assertInvariants(p: Project): void {
  const errs = checkInvariants(p);
  if (errs.length) throw new Error('Project invariants violated:\n' + errs.join('\n'));
}
