import { app, nativeImage, type NativeImage, type WebContents } from "electron";
import { madeThumb } from "./thumbs";

/** How wide the picture that follows the pointer is. */
const WIDTH = 160;

/** The file's thumbnail if it has one yet, and otherwise the icon the system gives such a file. */
async function picture(file: string): Promise<NativeImage> {
  const thumb = await madeThumb(file);
  const image = thumb ? nativeImage.createFromPath(thumb) : nativeImage.createEmpty();
  return image.isEmpty() ? app.getFileIcon(file) : image.resize({ width: WIDTH });
}

/**
 * Hands a file to the system as a drag that the window has just begun, so it
 * can be dropped on another program as it could from its folder. The file is
 * only ever copied from.
 */
export async function dragOut(from: WebContents, file: string): Promise<void> {
  const icon = await picture(file);
  if (!from.isDestroyed()) from.startDrag({ file, icon });
}
