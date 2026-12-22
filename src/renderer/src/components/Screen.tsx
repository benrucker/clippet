import { useState, type JSX, type RefObject, type VideoHTMLAttributes } from "react";
import { mediaUrl } from "@shared/urls";
import { posterFor } from "../lib/thumbs";

interface Props extends Omit<VideoHTMLAttributes<HTMLVideoElement>, "src" | "poster" | "onLoadedData"> {
  /** The video file to show. */
  path: string;
  video: RefObject<HTMLVideoElement | null>;
}

/** A video's picture, in the frame that the card it was opened from grows into. */
export function Screen({ path, video, ...rest }: Props): JSX.Element {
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
    </div>
  );
}
