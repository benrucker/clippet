import { useState, type JSX, type RefObject, type VideoHTMLAttributes } from "react";
import { mediaUrl } from "@shared/urls";
import { posterFor } from "../lib/thumbs";

interface Props extends Omit<VideoHTMLAttributes<HTMLVideoElement>, "src" | "poster" | "onLoadedData"> {
  /** The video file to show. */
  path: string;
  video: RefObject<HTMLVideoElement | null>;
  /** A canvas over the video, for the picture during a drag on the timeline. */
  dragCanvas?: RefObject<HTMLCanvasElement | null>;
}

/** A video's picture, in the frame that the card it was opened from grows into. */
export function Screen({ path, video, dragCanvas, ...rest }: Props): JSX.Element {
  const [decoded, setDecoded] = useState(false);
  return (
    <div className="screen" style={{ viewTransitionName: "hero-clip" }}>
      <video
        ref={video}
        src={mediaUrl(path)}
        // The thumbnail stands in only until the first real frame is ready.
        poster={decoded ? undefined : posterFor(path)}
        onLoadedData={() => setDecoded(true)}
        playsInline
        preload="auto"
        disablePictureInPicture
        {...rest}
      />
      {dragCanvas && <canvas ref={dragCanvas} hidden />}
    </div>
  );
}
