import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import type { Clip, Game, Library } from "@shared/types";
import { Toast, type ToastData } from "./components/Toast";
import { api } from "./lib/api";
import { baseName } from "./lib/format";
import { withTransition } from "./lib/nav";
import { useRoute } from "./lib/useRoute";
import { Clips } from "./views/Clips";
import { Editor } from "./views/Editor";
import { Games } from "./views/Games";
import { Setup } from "./views/Setup";

export function App(): JSX.Element {
  const [clipsDir, setClipsDir] = useState(api.initialConfig.clipsDir);
  const [lib, setLib] = useState<Library | null>(null);
  const [scanned, setScanned] = useState(false);
  const [toast, setToast] = useState<ToastData | null>(null);
  /** An export is running: the title bar stops navigating until it is over. */
  const [exporting, setExporting] = useState(false);
  const libJson = useRef("");
  const { route, lastGame, lastClip, go, resetToGames } = useRoute(lib, scanned, exporting);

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

  const dismissToast = useCallback(() => setToast(null), []);

  // Stable, so a page of memoised cards does not re-render when the app does.
  const openGame = useCallback((g: Game) => go({ name: "clips", game: g.name }), [go]);
  const openClip = useCallback((g: Game, clip: Clip) => go({ name: "editor", game: g.name, clip: clip.path }), [go]);

  const game = route.name !== "games" ? lib?.games.find((g) => g.name === route.game) : undefined;

  let view: JSX.Element | null = null;
  if (!clipsDir) {
    view = <Setup onChoose={chooseFolder} />;
  } else if (route.name === "editor") {
    view = (
      <Editor
        key={route.clip}
        clipPath={route.clip}
        onBack={() => go({ name: "clips", game: route.game })}
        onExporting={setExporting}
        onExported={async (result) => {
          await rescan();
          go({ name: "clips", game: route.game });
          setToast({
            id: Date.now(),
            message: `Saved ${baseName(result.outputPath)}.mp4 · original moved to archived`,
            action: { label: "Show in folder", run: () => api.showInFolder(result.outputPath) },
          });
        }}
      />
    );
  } else if (!scanned) {
    view = <div className="view" />;
  } else if (route.name === "clips" && game) {
    view = (
      <Clips key={game.name} game={game} heroClip={lastClip} onBack={() => go({ name: "games" })} onOpen={openClip} />
    );
  } else {
    view = <Games lib={lib} root={clipsDir} heroGame={lastGame} onOpen={openGame} onChooseFolder={chooseFolder} />;
  }

  return (
    <div className="app">
      <header className="bar">
        <button
          type="button"
          className="bar-logo"
          onClick={() => clipsDir && route.name !== "games" && go({ name: "games" })}
          disabled={exporting}
          tabIndex={-1}
        >
          clippet
        </button>
        <nav className="crumbs" aria-label="Location">
          {clipsDir && route.name !== "games" && (
            <>
              <button type="button" onClick={() => go({ name: "games" })} disabled={exporting}>
                Games
              </button>
              <i>/</i>
              {route.name === "clips" ? (
                <span>{route.game}</span>
              ) : (
                <>
                  <button type="button" onClick={() => go({ name: "clips", game: route.game })} disabled={exporting}>
                    {route.game}
                  </button>
                  <i>/</i>
                  <span>{baseName(route.clip)}</span>
                </>
              )}
            </>
          )}
        </nav>
      </header>
      {view}
      <Toast toast={toast} onDone={dismissToast} />
    </div>
  );
}
