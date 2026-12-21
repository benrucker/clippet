import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import type { Clip, Game, Library } from "@shared/types";
import { ExportReadout } from "./components/ExportReadout";
import { api } from "./lib/api";
import { baseName } from "./lib/format";
import { withTransition } from "./lib/nav";
import { useExportJob } from "./lib/useExportJob";
import { useRoute } from "./lib/useRoute";
import { Clips } from "./views/Clips";
import { Editor } from "./views/Editor";
import { Games } from "./views/Games";
import { Setup } from "./views/Setup";

export function App(): JSX.Element {
  const [clipsDir, setClipsDir] = useState(api.initialConfig.clipsDir);
  const [lib, setLib] = useState<Library | null>(null);
  const [scanned, setScanned] = useState(false);
  const libJson = useRef("");

  const rescan = useCallback(async (): Promise<Library | null> => {
    const next = await api.scan();
    // Re-rendering a few thousand cards for an identical scan would be wasted work.
    const json = JSON.stringify(next);
    if (json !== libJson.current) {
      libJson.current = json;
      setLib(next);
    }
    setScanned(true);
    return next;
  }, []);

  const { job, start: startExport, cancel: cancelExport, dismiss: dismissExport } = useExportJob(rescan);
  // TODO: let a clip be opened while it renders. Blocked on the file location migration: until then
  // the export moves the clip's file when it finishes, out from under an editor that has it open.
  /** The clip being exported. Its file is about to be replaced, so it stays closed until the render is over. */
  const renderingClip = job?.state === "rendering" ? job.clip : null;
  const { route, lastGame, lastClip, go, resetToGames } = useRoute(lib, scanned, renderingClip);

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
      libJson.current = "";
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

  // Stable, so a page of memoised cards does not re-render when the app does.
  const openGame = useCallback((g: Game) => go({ name: "clips", game: g.name }), [go]);
  const openClip = useCallback((g: Game, clip: Clip) => go({ name: "editor", game: g.name, clip: clip.path }), [go]);

  const game = route.name !== "games" ? lib?.games.find((g) => g.name === route.game) : undefined;

  const failedClipExists =
    job?.state === "failed" &&
    (lib?.games.find((g) => g.name === job.game)?.clips.some((c) => c.path === job.clip) ?? false);

  let view: JSX.Element | null = null;
  if (!clipsDir) {
    view = <Setup onChoose={chooseFolder} />;
  } else if (route.name === "editor") {
    view = (
      <Editor
        key={route.clip}
        clipPath={route.clip}
        onBack={() => go({ name: "clips", game: route.game })}
        rendering={job?.state === "rendering" ? job.name : null}
        failure={job?.state === "failed" && job.clip === route.clip ? job : null}
        onExport={(req) => {
          startExport(req, route.game);
          // The render carries on in the title bar, and the next clip can be opened meanwhile.
          go({ name: "clips", game: route.game });
        }}
      />
    );
  } else if (!scanned) {
    view = <div className="view" />;
  } else if (route.name === "clips" && game) {
    view = (
      <Clips
        key={game.name}
        game={game}
        heroClip={lastClip}
        renderingClip={renderingClip}
        onBack={() => go({ name: "games" })}
        onOpen={openClip}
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
            clippet
          </button>
          <nav className="crumbs" aria-label="Location">
            {clipsDir && route.name !== "games" && (
              <>
                <button type="button" onClick={() => go({ name: "games" })}>
                  Games
                </button>
                <i>/</i>
                {route.name === "clips" ? (
                  <span>{route.game}</span>
                ) : (
                  <>
                    <button type="button" onClick={() => go({ name: "clips", game: route.game })}>
                      {route.game}
                    </button>
                    <i>/</i>
                    <span>{baseName(route.clip)}</span>
                  </>
                )}
              </>
            )}
          </nav>
        </div>
        <ExportReadout
          job={job}
          canOpen={failedClipExists}
          onCancel={cancelExport}
          onDismiss={dismissExport}
          onOpen={() => job && go({ name: "editor", game: job.game, clip: job.clip })}
        />
      </header>
      {view}
    </div>
  );
}
