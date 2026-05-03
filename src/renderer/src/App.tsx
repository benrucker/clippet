import { useCallback, useEffect, useState } from 'react';
import { Tabs, type TabValue } from './components/Tabs';
import { ClipsGrid } from './components/ClipsGrid';
import { ClipPreview } from './components/ClipPreview';
import { GamesView } from './components/GamesView';
import { Splitter } from './components/Splitter';
import type { Clip } from '../../shared/types';

export function App() {
  const [folder, setFolder] = useState<string | null | undefined>(undefined);
  const [tab, setTab] = useState<TabValue>('all');
  const [clips, setClips] = useState<Clip[] | null>(null);
  const [selected, setSelected] = useState<Clip | null>(null);

  useEffect(() => {
    window.clap.getClipsFolder().then(setFolder);
  }, []);

  const refreshClips = useCallback(async () => {
    const list = await window.clap.listClips();
    setClips(list);
    return list;
  }, []);

  useEffect(() => {
    if (!folder) return;
    refreshClips();
  }, [folder, refreshClips]);

  const handleChooseFolder = async () => {
    const f = await window.clap.selectClipsFolder();
    if (f) setFolder(f);
  };

  const handleRename = async (clip: Clip, newTitle: string) => {
    const result = await window.clap.renameClip(clip.filePath, newTitle);
    if (result.ok) {
      const updated = await refreshClips();
      const next = updated.find((c) => c.filePath === result.newPath) ?? null;
      setSelected(next);
    } else {
      // Surface the error inline; for now alert is fine.
      window.alert(result.error);
    }
  };

  if (folder === undefined) return null;

  if (folder === null) {
    return (
      <div className="setup">
        <h1>clap</h1>
        <p>Pick the folder where your clips are saved to get started.</p>
        <button className="primary" onClick={handleChooseFolder}>
          Choose folder…
        </button>
      </div>
    );
  }

  const handleTabChange = (next: TabValue) => {
    setTab(next);
    setSelected(null);
  };

  return (
    <div className="app">
      <header className="header">
        <Tabs value={tab} onChange={handleTabChange} />
      </header>
      <main className="main">
        {tab === 'all' ? (
          selected ? (
            <Splitter
              storageKey="clap-split"
              defaultPercent={50}
              minPercent={25}
              left={
                <div className="panel-scroll">
                  <ClipsGrid
                    clips={clips}
                    selectedId={selected.id}
                    onSelect={setSelected}
                  />
                </div>
              }
              right={
                <ClipPreview
                  clip={selected}
                  onRename={(title) => handleRename(selected, title)}
                  onClose={() => setSelected(null)}
                />
              }
            />
          ) : (
            <div className="panel-scroll">
              <ClipsGrid clips={clips} selectedId={null} onSelect={setSelected} />
            </div>
          )
        ) : (
          <GamesView clips={clips} />
        )}
      </main>
    </div>
  );
}
