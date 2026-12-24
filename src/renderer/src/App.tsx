import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import type { Clip, Game, Library, Recording } from "@shared/types";
import { ExportReadout } from "./components/ExportReadout";
import { GearIcon, UpdateIcon } from "./components/Icons";
import { Settings } from "./components/Settings";
import { api } from "./lib/api";
import { baseName } from "./lib/format";
import { keepUnchanged } from "./lib/keepUnchanged";
import { withTransition } from "./lib/nav";
import { restartTitle } from "./lib/updateWords";
import { useExportJob } from "./lib/useExportJob";
import { useRoute } from "./lib/useRoute";
import { useUpdateStatus } from "./lib/useUpdateStatus";
import { Editor } from "./views/Editor";
import { GamePage } from "./views/GamePage";
import { Games } from "./views/Games";
import { Player } from "./views/Player";
import { Setup } from "./views/Setup";

export function App(): JSX.Element {
  const [clipsDir, setClipsDir] = useState(api.initialConfig.clipsDir);
  const [lib, setLib] = useState<Library | null>(null);
  const [scanned, setScanned] = useState(false);
  /** The library as the last scan left it, for the next scan to be compared with. */
  const scannedLib = useRef<Library | null>(null);

  const rescan = useCallback(async (): Promise<Library | null> => {
    // Re-rendering a few thousand cards for what a scan did not change would be wasted work.
    const next = keepUnchanged(scannedLib.current, await api.scan());
    if (next !== scannedLib.current) {
      scannedLib.current = next;
      setLib(next);
    }
    setScanned(true);
    return next;
  }, []);

  const { job, start: startExport, cancel: cancelExport, dismiss: dismissExport } = useExportJob(rescan);
  const { route, opened, lastGame, lastOpened, restored, go, resetToGames } = useRoute(lib, scanned);
  const update = useUpdateStatus();
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (!clipsDir) return;
    // oxlint-disable-next-line react/set-state-in-effect -- the state is set when the scan resolves, not during the effect
    void rescan();
    let last = Date.now();
    const onFocus = (): void => {
      if (Date.now() - last < 1500) return;
      last = Date.now();
      void rescan();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [clipsDir, rescan]);

  const chooseFolder = useCallback(() => {
    void (async () => {
      const dir = await api.chooseClipsDir();
      if (!dir) return;
      scannedLib.current = null;
      withTransition("fade", () => {
        setScanned(false);
        setLib(null);
        setClipsDir(dir);
        resetToGames();
        // A new folder is scanned by the effect above; the same one again changes nothing it watches.
        if (dir === clipsDir) void rescan();
      });
    })();
  }, [clipsDir, rescan, resetToGames]);

  // Stable, so a page of memoized cards does not re-render when the app does.
  const openGame = useCallback((g: Game) => go({ name: "game", game: g.name }), [go]);
  const openRecording = useCallback(
    (game: string, recording: Recording) => go({ name: "editor", game, recording: recording.path }),
    [go],
  );
  const openClip = useCallback((game: string, clip: Clip) => go({ name: "clip", game, clip: clip.path }), [go]);

  const game = route.name !== "games" ? lib?.games.find((g) => g.name === route.game) : undefined;
  const editing = route.name === "editor" ? route.recording : null;
  const playing = route.name === "clip" ? game?.clips.find((c) => c.path === route.clip) : undefined;
  /** The clips already cut from the recording that is open in the editor. */
  const cuts = useMemo(() => game?.clips.filter((c) => c.recording === editing) ?? [], [game, editing]);

  const failedRecordingExists =
    job?.state === "failed" &&
    (lib?.games.find((g) => g.name === job.game)?.recordings.some((r) => r.path === job.recording) ?? false);

  let view: JSX.Element | null = null;
  if (!clipsDir) {
    view = <Setup onChoose={chooseFolder} />;
  } else if (route.name === "editor") {
    // Only a relaunch on the editor waits here. A page turn to it reads the recording first.
    view = !opened ? (
      <div className="view" />
    ) : (
      <Editor
        key={route.recording}
        game={route.game}
        recordingPath={route.recording}
        opened={opened}
        cuts={cuts}
        onBack={() => go({ name: "game", game: route.game })}
        rendering={job?.state === "rendering" ? job.name : null}
        failure={job?.state === "failed" && job.recording === route.recording ? job : null}
        onExport={(req) => {
          startExport(req, route.game);
          // The render carries on in the title bar, and another recording can be opened meanwhile.
          // TODO: make leaving the editor a setting, for cutting several clips from one recording. See TODO.md.
          go({ name: "game", game: route.game });
        }}
      />
    );
  } else if (route.name === "clip") {
    view = (
      <Player
        key={route.clip}
        clipPath={route.clip}
        clip={playing}
        autoPlay={!restored}
        onBack={() => go({ name: "game", game: route.game })}
        onOpenRecording={(recording, part) => {
          void (async () => {
            // The recording opens on whatever selection is saved for it, so the clip's part is saved first.
            if (part) await api.setTrim(recording, part).catch(() => undefined);
            go({ name: "editor", game: route.game, recording });
          })();
        }}
      />
    );
  } else if (!scanned) {
    view = <div className="view" />;
  } else if (route.name === "game" && game) {
    view = (
      <GamePage
        key={game.name}
        game={game}
        lastOpened={lastOpened}
        renderingRecording={job?.state === "rendering" ? job.recording : null}
        onBack={() => go({ name: "games" })}
        onOpen={openRecording}
        onOpenClip={openClip}
      />
    );
  } else {
    view = <Games lib={lib} root={clipsDir} heroGame={lastGame} onOpen={openGame} onChooseFolder={chooseFolder} />;
  }

  return (
    <div className="app">
      <header className={`bar${job ? " has-job" : ""}`}>
        <div className="bar-left">
          <button
            type="button"
            className="bar-logo"
            onClick={() => clipsDir && route.name !== "games" && go({ name: "games" })}
            tabIndex={-1}
          >
            Clippet
          </button>
          <nav className="crumbs" aria-label="Location">
            {clipsDir && route.name !== "games" && (
              <>
                <button type="button" onClick={() => go({ name: "games" })}>
                  Games
                </button>
                <i>/</i>
                {route.name === "game" ? (
                  <span>{route.game}</span>
                ) : (
                  <>
                    <button type="button" onClick={() => go({ name: "game", game: route.game })}>
                      {route.game}
                    </button>
                    <i>/</i>
                    <span>{baseName(route.name === "editor" ? route.recording : route.clip)}</span>
                  </>
                )}
              </>
            )}
          </nav>
        </div>
        <ExportReadout
          job={job}
          canOpen={failedRecordingExists}
          onCancel={cancelExport}
          onDismiss={dismissExport}
          onOpen={() => job && go({ name: "editor", game: job.game, recording: job.recording })}
        />
        {/* An export has the title bar to itself, and a restart would throw a running one away. */}
        {update?.state === "ready" && !job && (
          <button
            type="button"
            className="bar-update"
            title={restartTitle(update.version)}
            aria-label="Restart to update"
            onClick={() => api.restartToUpdate()}
          >
            <UpdateIcon />
          </button>
        )}
        <button
          type="button"
          className="bar-gear"
          onClick={() => setSettingsOpen(true)}
          title="Settings"
          aria-label="Settings"
        >
          <GearIcon />
        </button>
      </header>
      {view}
      {settingsOpen && (
        <Settings
          clipsDir={clipsDir}
          update={update}
          exporting={job?.state === "rendering"}
          onChooseFolder={chooseFolder}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
