// Synthetic fixtures for probe/transcode/parity tests (SPEC §16): `npm run gen:fixtures` → tests/fixtures/gen/.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.join(here, 'gen')
mkdirSync(out, { recursive: true })
const ffmpeg = process.env.LINCUT_FFMPEG || 'ffmpeg'
const force = process.argv.includes('--force')

const src = (s, size = '1280x720', rate = 30) => ['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=${rate}:duration=${s}`]
const tone = (s) => ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${s}`]
const x264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p']

const fixtures = {
  // Clockwise display rotation 90 (ffmpeg's -display_rotation is counter-clockwise).
  'rotated90.mp4': [...src(3, '1280x720'), ...x264, '-an', 'tmp_rot.mp4'],
  'vfr.mp4': [...src(4, '1280x720', 60), '-vf', "select='not(mod(n\\,3))+lt(mod(n\\,7)\\,2)'", ...x264, '-fps_mode', 'vfr', '-an'],
  'offset.ts': [...src(3), ...tone(3), ...x264, '-c:a', 'aac', '-output_ts_offset', '1.5', '-muxdelay', '0', '-muxpreload', '0', '-f', 'mpegts'],
  'hevc_1080p.mp4': [...src(3, '1920x1080'), ...tone(3), '-c:v', 'libx265', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1', '-c:a', 'aac'],
  'uhd_longgop.mp4': [...src(12, '3840x2160'), ...x264, '-g', '300', '-an'],
  'bars709.mp4': ['-f', 'lavfi', '-i', 'smptehdbars=size=1920x1080:rate=30:duration=3', ...x264,
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-an'],
  'pcm.mov': [...src(2), ...tone(2), ...x264, '-c:a', 'pcm_s24le'],
  'tone.wav': [...tone(5), '-c:a', 'pcm_s16le'],
}

function run(args) {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-nostdin', '-y', '-v', 'error', ...args], { stdio: ['ignore', 'inherit', 'inherit'] })
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${args.join(' ')}`)
}

for (const [name, args] of Object.entries(fixtures)) {
  const file = path.join(out, name)
  if (existsSync(file) && !force) { console.log(`skip ${name}`); continue }
  if (name === 'rotated90.mp4') {
    const tmp = path.join(out, 'tmp_rot.mp4')
    run(args.slice(0, -1).concat(tmp))
    run(['-display_rotation', '270', '-i', tmp, '-c', 'copy', file])
    spawnSync('rm', ['-f', tmp])
  } else {
    run([...args, file])
  }
  console.log(`made ${name}`)
}
