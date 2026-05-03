export type Clip = {
  id: string;
  filePath: string;
  title: string;
  game: string;
  recordedAt: string;
  audioTracks: number;
  unmixed: boolean;
};

export type RenameResult =
  | { ok: true; newPath: string }
  | { ok: false; error: string };
