import { useState } from 'react'
import type { AspectPreset, CanvasBackground, Project, Rational } from '../../../shared/model/types'
import { renameProject, setCanvas } from '../../../shared/commands/index'
import { FPS_PRESETS, TPS } from '../../../shared/time'
import { ColorInput, Field, Section, Segmented, SelectInput, type SelectOption } from './controls'
import { change, run } from './gesture'

const ASPECTS: SelectOption<AspectPreset>[] = [
  { value: 'original', label: 'Original' },
  { value: '16:9', label: '16:9 · Landscape' },
  { value: '9:16', label: '9:16 · Shorts / Reels' },
  { value: '1:1', label: '1:1 · Square' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '4:5', label: '4:5 · Instagram' },
  { value: '21:9', label: '21:9 · Cinema' },
  { value: '2:1', label: '2:1' },
  { value: '1.85:1', label: '1.85:1' },
  { value: 'custom', label: 'Custom…' },
]

const fpsLabel = (r: Rational) => {
  const v = r.num / r.den
  return `${Number.isInteger(v) ? v.toFixed(2) : v.toFixed(3).replace(/0$/, '')} fps`
}
const FPS_OPTIONS: SelectOption<string>[] = FPS_PRESETS.map((r) => ({ value: `${r.num}/${r.den}`, label: fpsLabel(r) }))

const even = (n: number) => Math.max(64, Math.min(8192, Math.round(n / 2) * 2))

function projectDurationSec(p: Project): number {
  let end = 0
  for (const c of Object.values(p.clips)) end = Math.max(end, c.start + c.duration)
  return end / TPS
}

export function ProjectDetails({ project }: { project: Project }) {
  const cv = project.canvas
  const [name, setName] = useState<string | null>(null)
  const [w, setW] = useState<string | null>(null)
  const [h, setH] = useState<string | null>(null)
  const commitSize = () => {
    const nw = w !== null ? parseInt(w, 10) : cv.width
    const nh = h !== null ? parseInt(h, 10) : cv.height
    setW(null)
    setH(null)
    if (!Number.isFinite(nw) || !Number.isFinite(nh)) return
    const W = even(nw)
    const H = even(nh)
    if (W !== cv.width || H !== cv.height) run(setCanvas, { patch: { aspect: 'custom', width: W, height: H } }, 'Canvas size')
  }

  const dur = projectDurationSec(project)
  return (
    <>
      <div className="lci-title">Details</div>
      <Section title="Project" testId="inspector-project">
        <Field label="Name">
          <input
            className="lci-input"
            style={{ flex: 1 }}
            value={name ?? project.name}
            data-testid="inspector-project-name"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              if (name !== null) {
                const n = name.trim()
                if (n && n !== project.name) run(renameProject, { name: n }, 'Rename project')
                setName(null)
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') setName(null)
            }}
          />
        </Field>
        <Field label="Aspect ratio">
          <SelectInput<AspectPreset>
            value={cv.aspect}
            options={ASPECTS}
            testId="inspector-aspect"
            onChange={(v) => {
              if (v === 'custom') run(setCanvas, { patch: { aspect: 'custom', width: cv.width, height: cv.height } }, 'Aspect ratio')
              else run(setCanvas, { patch: { aspect: v } }, 'Aspect ratio')
            }}
          />
        </Field>
        <Field label="Resolution">
          {cv.aspect === 'custom' ? (
            <>
              <input
                className="lci-input lci-input--num"
                value={w ?? String(cv.width)}
                aria-label="Width"
                onChange={(e) => setW(e.target.value)}
                onBlur={commitSize}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              <span className="lci-subtle">×</span>
              <input
                className="lci-input lci-input--num"
                value={h ?? String(cv.height)}
                aria-label="Height"
                onChange={(e) => setH(e.target.value)}
                onBlur={commitSize}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
            </>
          ) : (
            <span>
              {cv.width} × {cv.height}
              {cv.adapted && <span className="lci-subtle"> · adapts to first clip</span>}
            </span>
          )}
        </Field>
        <Field label="Frame rate">
          <SelectInput<string>
            value={`${cv.fps.num}/${cv.fps.den}`}
            options={FPS_OPTIONS}
            testId="inspector-fps"
            onChange={(v) => {
              const [num, den] = v.split('/').map(Number)
              run(setCanvas, { patch: { fps: { num, den } } }, 'Frame rate')
            }}
          />
        </Field>
        <Field label="Color space">
          <span>Rec. 709 SDR</span>
        </Field>
      </Section>

      <BackgroundSection project={project} />

      <Section title="Info">
        <dl className="lci-kv">
          <dt>Duration</dt>
          <dd>{dur.toFixed(2)} s</dd>
          <dt>Clips</dt>
          <dd>{Object.keys(project.clips).length}</dd>
          <dt>Media</dt>
          <dd>{Object.keys(project.assets).length}</dd>
          <dt>Imported media</dt>
          <dd>{project.mediaPolicy === 'copy' ? 'Copied into project' : 'Stay in original location'}</dd>
          <dt>Audio</dt>
          <dd>
            {cv.sampleRate / 1000} kHz · stereo
          </dd>
        </dl>
      </Section>
    </>
  )
}

/** Canvas background: colour, blurred main-track frame, or an image (SPEC F25). */
export function BackgroundSection({ project }: { project: Project }) {
  const bg = project.canvas.background
  const images = Object.values(project.assets).filter((a) => a.kind === 'image')
  const setBg = (b: CanvasBackground, label: string) => run(setCanvas, { patch: { background: b } }, label)
  return (
    <Section title="Background" testId="inspector-background">
      <Field label="Type">
        <Segmented<CanvasBackground['kind']>
          items={[
            { id: 'color', label: 'Color' },
            { id: 'blur', label: 'Blur' },
            { id: 'image', label: 'Image' },
          ]}
          value={bg.kind}
          onChange={(k) => {
            if (k === bg.kind) return
            if (k === 'color') setBg({ kind: 'color', color: '#000000' }, 'Background')
            else if (k === 'blur') setBg({ kind: 'blur', level: 2 }, 'Background')
            else if (images[0]) setBg({ kind: 'image', assetId: images[0].id }, 'Background')
          }}
        />
      </Field>
      {bg.kind === 'color' && (
        <Field label="Color">
          <ColorInput value={bg.color} onChange={(c) => change('canvas|bg', 'Background colour', setCanvas, { patch: { background: { kind: 'color', color: c } } })} />
        </Field>
      )}
      {bg.kind === 'blur' && (
        <Field label="Blur">
          <Segmented<'1' | '2' | '3' | '4'>
            items={(['1', '2', '3', '4'] as const).map((l) => ({ id: l, label: l }))}
            value={String(bg.level) as '1' | '2' | '3' | '4'}
            onChange={(l) => setBg({ kind: 'blur', level: Number(l) as 1 | 2 | 3 | 4 }, 'Background blur')}
          />
        </Field>
      )}
      {bg.kind === 'image' && (
        <Field label="Image">
          <SelectInput<string>
            value={bg.assetId}
            options={images.map((a) => ({ value: a.id, label: a.name }))}
            onChange={(id) => setBg({ kind: 'image', assetId: id }, 'Background image')}
          />
        </Field>
      )}
      {bg.kind !== 'image' && images.length === 0 && <div className="lci-subtle">Import an image to use it as the background.</div>}
    </Section>
  )
}
