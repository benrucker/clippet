import { useLayoutEffect, useRef, type JSX } from "react";
import type { UpdateStatus } from "@shared/types";
import { api } from "../lib/api";
import { restartTitle } from "../lib/updateWords";
import { CloseIcon, FolderIcon, OutIcon } from "./Icons";
import { Sheet } from "./Sheet";

interface Props {
  clipsDir: string | null;
  /** How far an update has got. `null` until the app has said. */
  update: UpdateStatus | null;
  /** An export is running, so the app does not restart. */
  exporting: boolean;
  onChooseFolder: () => void;
  onClose: () => void;
}

/** What is said of updating, under the version. */
function updateLine(update: UpdateStatus | null): string {
  switch (update?.state) {
    case "checking":
      return "Checking for updates…";
    case "current":
      return "Up to date";
    case "downloading":
      return `Downloading v${update.version}…`;
    case "ready":
      return `Ready to install v${update.version}`;
    case "failed":
      return "Could not find an update";
    // A copy that never looks has nothing to say of it.
    case "off":
    case "unchecked":
    case undefined:
      return "";
  }
}

/** The settings, as a dialog over whichever page is open. docs/settings.md has what they hold. */
export function Settings({ clipsDir, update, exporting, onChooseFolder, onClose }: Props): JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  // As a modal, it keeps the focus and the keys, and Esc asks to close it.
  useLayoutEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  const state = update?.state;
  const canCheck = state === "unchecked" || state === "current" || state === "failed";
  const line = updateLine(update);

  return (
    <dialog
      ref={dialog}
      className="settings"
      aria-labelledby="settings-title"
      // Esc. The dialog is taken away here, not closed and left in the page.
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // A click that lands on the dialog itself is on the dimmed page around the sheet.
      onClick={(e) => e.target === dialog.current && onClose()}
    >
      <Sheet seed="settings" tear={{ top: 5, bottom: 8, left: 4, right: 4 }} className="settings-sheet">
        <header className="settings-head">
          <h2 id="settings-title">Settings</h2>
          <button type="button" className="settings-x" onClick={onClose} title="Close" aria-label="Close">
            <CloseIcon />
          </button>
        </header>

        {/* One box holds the folder and the way to change it, and carries its name on its edge. Before a folder is chosen, the first run's page is the place to choose one. */}
        {clipsDir !== null && (
          <div className="settings-folder" role="group" aria-labelledby="settings-folder-name">
            <span id="settings-folder-name" className="settings-folder-name kicker">
              Clips folder
            </span>
            <span className="settings-path" title={clipsDir}>
              {/* Read left to right whatever it holds, though it is cut short at its start. */}
              <bdi dir="ltr">{clipsDir}</bdi>
            </span>
            <button type="button" onClick={onChooseFolder}>
              <FolderIcon /> <span>Change</span>
            </button>
          </div>
        )}

        <section className="settings-about" aria-label="About Clippet">
          <div className="settings-version">
            <b>
              Clippet v{api.version}
              {api.localBuild && " (local build)"}
            </b>
            {line && <span role="status">{line}</span>}
            {update?.state === "ready" ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={exporting}
                title={
                  exporting
                    ? "Cannot update while an export is in progress"
                    : api.localBuild
                      ? restartTitle(update.version)
                      : undefined
                }
                onClick={() => api.restartToUpdate()}
              >
                <span>Restart to update</span>
              </button>
            ) : (
              canCheck && (
                <button type="button" className="btn" onClick={() => api.checkForUpdates()}>
                  <span>Check for updates</span>
                </button>
              )
            )}
          </div>
          <ul className="settings-links">
            <li>
              <button type="button" onClick={() => api.openLink("releases")}>
                <span>Release notes</span> <OutIcon />
              </button>
            </li>
            <li>
              <button type="button" onClick={() => api.openLink("issues")}>
                <span>Report a problem</span> <OutIcon />
              </button>
            </li>
          </ul>
        </section>
      </Sheet>
    </dialog>
  );
}
