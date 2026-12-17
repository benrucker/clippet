import type { AudioTrackInfo, ClipInfo } from '@shared/types';
import { FFPROBE, run } from './ffmpeg';

interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  channels?: number;
  sample_rate?: string;
  duration?: string;
  tags?: Record<string, string>;
}

function rate(s: string | undefined): number {
  if (!s) return 0;
  const [a, b] = s.split('/').map(Number);
  return b ? a / b : a || 0;
}

// Muxers stamp these on every track; they say nothing about the content.
const GENERIC = /^(sound|audio|video|media)\s*handler?$|^soundhandle$|^iso media/i;

function nameTracks(streams: ProbeStream[]): AudioTrackInfo[] {
  return streams.map((s, index) => {
    const title = s.tags?.title?.trim();
    const handler = s.tags?.handler_name?.trim();
    let name = title || (handler && !GENERIC.test(handler) ? handler : '');
    let hint = `Track ${index + 1}`;
    if (!name) {
      // ShadowPlay leaves its tracks untitled; with "separate both tracks" on,
      // it writes system audio first and the microphone second.
      if (streams.length === 2) {
        name = index === 0 ? 'System audio' : 'Microphone';
      } else {
        name = `Track ${index + 1}`;
        hint = s.codec_name?.toUpperCase() ?? '';
      }
    }
    return {
      index,
      mic: /\bmic(rophone)?\b/i.test(name),
      name,
      hint,
      channels: s.channels || 2,
      sampleRate: Number(s.sample_rate) || 48000,
      codec: s.codec_name ?? '',
    };
  });
}

export async function probe(file: string): Promise<ClipInfo> {
  const r = await run(FFPROBE, [
    '-v', 'error',
    '-show_entries',
    'stream=codec_type,codec_name,width,height,pix_fmt,r_frame_rate,avg_frame_rate,channels,sample_rate,duration:stream_tags=title,handler_name:format=duration',
    '-of', 'json',
    file,
  ]);
  if (r.code !== 0) throw new Error(r.stderr.trim().split('\n').pop() || 'Could not read this clip');
  const data = JSON.parse(r.stdout) as { streams?: ProbeStream[]; format?: { duration?: string } };
  const streams = data.streams ?? [];
  const video = streams.find((s) => s.codec_type === 'video');
  if (!video) throw new Error('This file has no video stream');
  const duration = Number(data.format?.duration) || Number(video.duration) || 0;
  if (!(duration > 0)) throw new Error('Could not determine the clip length');
  return {
    path: file,
    duration,
    width: video.width ?? 0,
    height: video.height ?? 0,
    fps: rate(video.avg_frame_rate) || rate(video.r_frame_rate),
    videoCodec: video.codec_name ?? '',
    pixFmt: video.pix_fmt ?? '',
    audio: nameTracks(streams.filter((s) => s.codec_type === 'audio')),
  };
}
