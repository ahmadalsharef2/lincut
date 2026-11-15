import { describe, expect, test } from 'vitest';
import {
  atempoChain, buildAudioDecoderArgs, buildEncoderArgs, buildVideoDecoderArgs, encoderArgs, encoderChain,
  estimateBytes, exportSize, partPath, withExtension,
} from '../../../shared/ffmpeg-args/export.ts';

describe('exportSize (SPEC §9.3 table)', () => {
  test.each([
    [{ width: 1920, height: 1080 }, 1080, 1920, 1080],
    [{ width: 1080, height: 1920 }, 1080, 1080, 1920],
    [{ width: 1920, height: 1080 }, 480, 856, 480],
    [{ width: 2520, height: 1080 }, 1080, 2520, 1080],
    [{ width: 1080, height: 1920 }, 720, 720, 1280],
    [{ width: 1920, height: 1080 }, 2160, 3840, 2160],
  ])('%o @ %ip', (canvas, res, w, h) => {
    expect(exportSize(canvas, res)).toEqual({ width: w, height: h });
  });
  test('W multiple of 8, H multiple of 4', () => {
    const s = exportSize({ width: 1000, height: 1234 }, 720);
    expect(s.width % 8).toBe(0);
    expect(s.height % 4).toBe(0);
  });
});

describe('encoderChain', () => {
  const caps = { h264_nvenc: { available: true, reason: null }, h264_vaapi: { available: false, reason: 'x' }, hevc_nvenc: { available: true, reason: null } };
  test('hardware first, software last', () => {
    expect(encoderChain('h264', 'auto', caps)).toEqual(['h264_nvenc', 'libx264']);
    expect(encoderChain('hevc', 'hardware', caps)).toEqual(['hevc_nvenc', 'libx265']);
  });
  test('software only', () => expect(encoderChain('h264', 'software', caps)).toEqual(['libx264']));
  test('no capabilities → software', () => expect(encoderChain('h264', 'auto', null)).toEqual(['libx264']));
});

describe('rate control', () => {
  test('presets', () => {
    expect(encoderArgs('h264_nvenc', { mode: 'recommended' }).join(' ')).toContain('-cq 21');
    expect(encoderArgs('hevc_nvenc', { mode: 'higher' }).join(' ')).toContain('-tag:v hvc1');
    expect(encoderArgs('libx264', { mode: 'lower' }).join(' ')).toContain('-crf 24');
    expect(encoderArgs('libx265', { mode: 'recommended' }).join(' ')).toContain('-crf 24');
  });
  test('custom VBR / CBR', () => {
    expect(encoderArgs('libx264', { mode: 'custom', kbps: 8000, rc: 'vbr' }).join(' ')).toContain('-b:v 8000k -maxrate 12000k -bufsize 16000k');
    const cbr = encoderArgs('libx264', { mode: 'custom', kbps: 8000, rc: 'cbr' }).join(' ');
    expect(cbr).toContain('nal-hrd=cbr');
    expect(encoderArgs('h264_nvenc', { mode: 'custom', kbps: 8000, rc: 'cbr' }).join(' ')).toContain('-rc cbr');
  });
});

describe('encoder args', () => {
  const base = {
    encoder: 'h264_nvenc' as const, width: 1920, height: 1080, fps: { num: 30000, den: 1001 }, inputPixFmt: 'rgba' as const,
    audioPath: '/tmp/a.f32', audioKbps: 192, bitrate: { mode: 'recommended' as const }, container: 'mp4' as const,
    outPath: '/tmp/x.part.mp4', vaapiDevice: null,
  };
  test('tags, audio, faststart, output last', () => {
    const a = buildEncoderArgs(base);
    const s = a.join(' ');
    expect(s).toContain('-f rawvideo -pix_fmt rgba -s 1920x1080 -framerate 30000/1001 -i pipe:0');
    expect(s).toContain('-f f32le -ar 48000 -ac 2 -i /tmp/a.f32');
    expect(s).toContain('-map 1:a -c:a aac -b:a 192k');
    expect(s).toContain('-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv');
    expect(s).toContain('out_color_matrix=bt709');
    expect(s).toContain('-movflags +faststart');
    expect(s).toContain('-g 60');
    expect(a[a.length - 1]).toBe('/tmp/x.part.mp4');
  });
  test('no audio', () => {
    const s = buildEncoderArgs({ ...base, audioPath: null }).join(' ');
    expect(s).not.toContain('1:a');
    expect(s).not.toContain('f32le');
  });
});

describe('decoders', () => {
  test('video decoder: seek before -i, fps conform, explicit matrix, rgba', () => {
    const a = buildVideoDecoderArgs({ path: '/v.mp4', seekSec: 1.5, fps: { num: 30, den: 1 }, width: 1920, height: 1080, matrix: 'bt709', range: 'tv', noAutorotate: false, hwaccel: false, vflip: true });
    const s = a.join(' ');
    expect(a.indexOf('-ss')).toBeLessThan(a.indexOf('-i'));
    expect(s).toContain('fps=30/1,scale=1920:1080:flags=bicubic:in_color_matrix=bt709:in_range=tv,format=rgba,vflip');
    expect(s).toContain('-f rawvideo -pix_fmt rgba pipe:1');
  });
  test('atempo chain stays within 0.5..2', () => {
    expect(atempoChain(1)).toEqual([]);
    for (const rate of [4, 0.25, 3, 0.3, 100, 0.1]) {
      const f = atempoChain(rate).map((x) => Number(x.split('=')[1]));
      for (const v of f) expect(v >= 0.5 && v <= 2).toBe(true);
      expect(f.reduce((a, b) => a * b, 1)).toBeCloseTo(rate, 4);
    }
  });
  test('audio decoder limits source duration before -i', () => {
    const a = buildAudioDecoderArgs({ path: '/m.mp3', seekSec: 2, durSec: 3, streamIndex: 1, rate: 1, preservePitch: true });
    expect(a.indexOf('-t')).toBeLessThan(a.indexOf('-i'));
    expect(a.join(' ')).toContain('-map 0:1');
    expect(a.join(' ')).toContain('-f f32le -ar 48000 -ac 2 pipe:1');
  });
});

test('paths and estimate', () => {
  expect(partPath('/a/b/video.mp4', 'mp4')).toBe('/a/b/video.part.mp4');
  expect(withExtension('/a/b/video', 'mov')).toBe('/a/b/video.mov');
  const bytes = estimateBytes({ codec: 'h264', bitrate: { mode: 'recommended' }, width: 1920, height: 1080, fps: { num: 30, den: 1 }, durationSec: 10, audioKbps: 192 });
  expect(Math.round(bytes / 1e6)).toBe(Math.round((0.1 * 1920 * 1080 * 30 * 10 + 192000 * 10) / 8 / 1e6));
});
