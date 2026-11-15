import { describe, expect, it } from 'vitest';
import {
  atempoChain, frameExtractArgs, imageThumbArgs, parseProgressChunk, peaksArgs, previewTranscodeArgs, rateKey,
  scaledEvenWidth, stretchArgs, thumbsExactArgs, thumbsKeyframeArgs, trialEncodeArgs,
} from '../../../shared/ffmpeg-args/media.ts';

describe('atempoChain', () => {
  it('keeps every factor in [0.5, 2] with the exact product across 0.1..100', () => {
    for (let r = 0.1; r <= 100; r *= 1.37) {
      const c = atempoChain(r);
      for (const f of c) { expect(f).toBeGreaterThanOrEqual(0.5); expect(f).toBeLessThanOrEqual(2); }
      expect(Math.abs(c.reduce((a, b) => a * b, 1) - r) / r).toBeLessThan(1e-6);
    }
    expect(atempoChain(1)).toEqual([1]);
  });
});

describe('preview transcode args', () => {
  const base = { input: '/in.mov', output: '/out.mp4', audioStream: 1, hasVideo: true, conformFps: null, interlaced: false, hdr: false, hwDecode: false };
  it('nvenc: short GOP, no B-frames, bt709 tags, AAC stereo 48k, passthrough timestamps', () => {
    const a = previewTranscodeArgs({ ...base, encoder: 'h264_nvenc' });
    const s = a.join(' ');
    expect(s).toContain('-c:v h264_nvenc');
    expect(s).toContain('-g 12 -bf 0');
    expect(s).toContain('-fps_mode passthrough');
    expect(s).toContain('-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv');
    expect(s).toContain('-c:a aac -b:a 160k -ac 2 -ar 48000');
    expect(s).toContain('-map 0:v:0 -map 0:1');
    expect(a[a.length - 1]).toBe('/out.mp4');
  });
  it('libx264 fallback, VFR conform, deinterlace, HDR tonemap, cuda decode', () => {
    const s = previewTranscodeArgs({ ...base, encoder: 'libx264', conformFps: '30000/1001', interlaced: true, hdr: true, hwDecode: true }).join(' ');
    expect(s).toContain('-hwaccel cuda');
    expect(s).toContain('-c:v libx264 -preset veryfast -tune fastdecode -crf 20 -g 12 -bf 0');
    expect(s).toContain('fps=30000/1001,yadif,zscale');
    expect(s).toContain('-fps_mode cfr -r 30000/1001');
  });
  it('omits audio mapping when there is no audio', () => {
    const s = previewTranscodeArgs({ ...base, encoder: 'libx264', audioStream: null }).join(' ');
    expect(s).not.toContain('-c:a');
    expect(s).not.toContain('-map 0:1');
  });
});

describe('other builders', () => {
  it('thumbs', () => {
    expect(thumbsKeyframeArgs('/a.mp4', '/o/thumbs_k_%03d.jpg').join(' ')).toContain('-skip_frame nokey -i /a.mp4');
    expect(thumbsKeyframeArgs('/a.mp4', '/o/k.jpg').join(' ')).toContain('fps=1:eof_action=pass,scale=-2:56,tile=10x10');
    expect(thumbsExactArgs('/a.mp4', '/o/t.jpg', 5, false).join(' ')).toContain('fps=1/5:eof_action=pass,scale=-2:56,tile=10x10');
    expect(imageThumbArgs('/a.png', '/o.jpg')).toContain('-frames:v');
    expect(scaledEvenWidth(1920, 1080)).toBe(100);
    expect(scaledEvenWidth(1080, 1920)).toBe(32);
    expect(scaledEvenWidth(1600, 1200)).toBe(74);
  });
  it('peaks, stretch, frame, trial', () => {
    expect(peaksArgs('/a.mp3', 0).join(' ')).toContain('-map 0:0 -vn -ac 1 -ar 8000 -f s16le');
    expect(stretchArgs('/a.mp3', '/o.m4a', 0, 4).join(' ')).toContain('-af atempo=2,atempo=2');
    expect(rateKey(1 / 3)).toBe('0.3333');
    expect(frameExtractArgs('/a.mp4', '/o.png', 1.5).join(' ')).toContain('-ss 1.500000 -i /a.mp4');
    expect(trialEncodeArgs('h264_vaapi', '/dev/dri/renderD128').join(' ')).toContain('-vaapi_device /dev/dri/renderD128');
    expect(trialEncodeArgs('libx264', null).join(' ')).toContain('-c:v libx264 -f null -');
  });
  it('progress parsing', () => {
    let st = parseProgressChunk('frame=10\nout_time_us=1500000\nprogress=continue', { outTimeSec: null, done: false });
    expect(st.outTimeSec).toBe(1.5);
    st = parseProgressChunk('out_time_ms=3000000\nprogress=end', st);
    expect(st).toEqual({ outTimeSec: 3, done: true });
  });
});
