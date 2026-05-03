import { useEffect, useState } from 'react';
import type { Clip } from '../../../shared/types';

function pathToClapUrl(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const parts = normalized.split('/').map(encodeURIComponent);
  return 'clap-file:///' + parts.join('/');
}

function Thumbnail({ clip }: { clip: Clip }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    window.clap.getThumbnail(clip.filePath).then((p) => {
      if (cancelled) return;
      if (p) setSrc(pathToClapUrl(p));
    });
    return () => {
      cancelled = true;
    };
  }, [clip.filePath]);

  return (
    <div className="thumb">
      {src ? <img src={src} alt="" /> : <div className="thumb-placeholder" />}
      {clip.unmixed && <span className="badge">Unmixed</span>}
    </div>
  );
}

export function ClipsGrid({
  clips,
  selectedId,
  onSelect,
}: {
  clips: Clip[] | null;
  selectedId: string | null;
  onSelect: (c: Clip) => void;
}) {
  if (clips === null) return <div className="message">Loading clips…</div>;
  if (clips.length === 0)
    return <div className="message">No clips found in your folder.</div>;
  return (
    <div className="clips-grid">
      {clips.map((clip) => (
        <button
          key={clip.id}
          className={'clip-card' + (clip.id === selectedId ? ' selected' : '')}
          onClick={() => onSelect(clip)}
        >
          <Thumbnail clip={clip} />
          <div className="clip-meta">
            <div className="clip-title" title={clip.title}>
              {clip.title}
            </div>
            <div className="clip-sub">{clip.game}</div>
          </div>
        </button>
      ))}
    </div>
  );
}
