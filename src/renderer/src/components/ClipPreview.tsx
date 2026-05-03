import { useEffect, useState } from 'react';
import type { Clip } from '../../../shared/types';

function pathToClapUrl(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const parts = normalized.split('/').map(encodeURIComponent);
  return 'clap-file:///' + parts.join('/');
}

export function ClipPreview({
  clip,
  onRename,
  onClose,
}: {
  clip: Clip;
  onRename: (title: string) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(clip.title);
  useEffect(() => setTitle(clip.title), [clip.id, clip.title]);

  const date = new Date(clip.recordedAt).toLocaleString();

  return (
    <div className="preview">
      <div className="preview-header">
        <button className="icon-btn" aria-label="Close preview" onClick={onClose}>
          ×
        </button>
      </div>
      <video
        key={clip.id}
        className="player"
        src={pathToClapUrl(clip.filePath)}
        controls
      />
      <div className="preview-meta">
        <input
          className="title-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => {
            const trimmed = title.trim();
            if (trimmed && trimmed !== clip.title) onRename(trimmed);
            else setTitle(clip.title);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              setTitle(clip.title);
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
        <div className="preview-sub">
          <span>{clip.game}</span>
          <span className="dot">·</span>
          <span>{date}</span>
        </div>
      </div>
    </div>
  );
}
