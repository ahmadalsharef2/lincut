import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { setPath: () => {}, getPath: () => '/tmp' }, protocol: {} }));

const { parseProbe, normalizeFps } = await import('../../../electron/main/media/probe.ts');
const { decidePreview } = await import('../../../electron/main/media/transcode.ts');

const TPS = 705_600_000;
const vstream = (o: Record<string, unknown> = {}) => ({
  index: 0, codec_type: 'video', codec_name: 'h264', profile: 'High', width: 1920, height: 1080, pix_fmt: 'yuv420p',
  sample_aspect_ratio: '1:1', r_frame_rate: '30/1', avg_frame_rate: '30/1', field_order: 'progressive', start_time: '0.000000', nb_frames: '180', ...o,
});
const astream = (o: Record<string, unknown> = {}) => ({ index: 1, codec_type: 'audio', codec_name: 'aac', sample_rate: '48000', channels: 2, start_time: '0.0', ...o });
const fmt = (o: Record<string, unknown> = {}) => ({ format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '6.000000', start_time: '0.0', ...o });

describe('parseProbe', () => {
  it('video with audio', () => {
    const a = parseProbe({ streams: [vstream(), astream()], format: fmt() });
    expect(a.kind).toBe('video');
    expect(a.duration).toBe(6 * TPS);
    expect(a.video?.fps).toEqual({ num: 30, den: 1 });
    expect(a.audio?.streamIndex).toBe(1);
    expect(a.video?.isVFR).toBe(false);
    expect(decidePreview({ ...a }, 1)).toEqual({ source: 'original', reason: null });
  });
  it('rotation (display matrix -90 = 90° clockwise) swaps the display size', () => {
    const a = parseProbe({ streams: [vstream({ side_data_list: [{ side_data_type: 'Display Matrix', rotation: -90 }] })], format: fmt() });
    expect(a.video?.rotation).toBe(90);
    expect([a.video?.width, a.video?.height]).toEqual([1080, 1920]);
    expect(decidePreview(a, 1).reason).toBe('rotation');
  });
  it('VFR heuristic and start offset', () => {
    const a = parseProbe({ streams: [vstream({ r_frame_rate: '60/1', avg_frame_rate: '720/17', start_time: '1.5' })], format: fmt() });
    expect(a.video?.isVFR).toBe(true);
    expect(a.startOffset).toBe(1.5 * TPS);
    expect(decidePreview(a, 1).reason).toBe('vfr');
  });
  it('images by codec / format', () => {
    const a = parseProbe({ streams: [vstream({ codec_name: 'png', pix_fmt: 'rgba', start_time: 'N/A', nb_frames: undefined })], format: { format_name: 'png_pipe' } });
    expect(a.kind).toBe('image');
    expect(a.duration).toBe(0);
    expect(a.video?.hasAlpha).toBe(true);
    expect(a.video?.fps).toEqual({ num: 0, den: 1 });
  });
  it('audio only and transcode reasons', () => {
    const a = parseProbe({ streams: [astream({ index: 0, codec_name: 'pcm_s16le' })], format: { format_name: 'wav', duration: '5.0' } });
    expect(a.kind).toBe('audio');
    expect(decidePreview(a, null)).toEqual({ source: 'transcode', reason: 'audio:pcm_s16le' });
    const hevc = parseProbe({ streams: [vstream({ codec_name: 'hevc' })], format: fmt() });
    expect(decidePreview(hevc, 1).reason).toBe('hevc');
    const prores = parseProbe({ streams: [vstream({ codec_name: 'prores', pix_fmt: 'yuv444p12le' })], format: fmt() });
    expect(decidePreview(prores, 1).reason).toBe('prores');
    const uhd = parseProbe({ streams: [vstream({ width: 3840, height: 2160 })], format: fmt() });
    expect(decidePreview(uhd, 1).reason).toBe('>1080p');
    const longGop = parseProbe({ streams: [vstream()], format: fmt({ duration: '60' }) });
    expect(decidePreview(longGop, 10).reason).toBe('long-gop');
  });
  it('fps normalisation prefers presets', () => {
    expect(normalizeFps({ num: 2997, den: 100 })).toEqual({ num: 30000, den: 1001 });
    expect(normalizeFps({ num: 25, den: 1 })).toEqual({ num: 25, den: 1 });
    expect(normalizeFps({ num: 720, den: 17 })).toEqual({ num: 720, den: 17 });
  });
});
