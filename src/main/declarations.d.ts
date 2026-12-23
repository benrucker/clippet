/** True in an installer that the release workflow built. `electron.vite.config.ts` sets it. */
declare const __RELEASE__: boolean;

declare module "ffprobe-static" {
  const ffprobe: { path: string };
  export default ffprobe;
}
