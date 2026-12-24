import type { JSX, SVGProps } from "react";

const base = (p: SVGProps<SVGSVGElement>): SVGProps<SVGSVGElement> => ({
  width: 16,
  height: 16,
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "square",
  "aria-hidden": true,
  ...p,
});

export const BackIcon = (p: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg {...base(p)}>
    <path d="M9.5 3 4.5 8l5 5M5 8h8" />
  </svg>
);

export const CloseIcon = (p: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg {...base(p)}>
    <path d="m3.5 3.5 9 9M12.5 3.5l-9 9" />
  </svg>
);

export const FolderIcon = (p: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg {...base(p)}>
    <path d="M1.8 3.5h4.4l1.5 1.8h6.5v7.2H1.8z" />
  </svg>
);

export const PlayIcon = (p: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg {...base(p)} fill="currentColor" stroke="none">
    <path d="M4 2.2v11.6L13.6 8z" />
  </svg>
);

/** A stop to start from, then the play mark. */
export const FromStartIcon = (p: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg {...base(p)} fill="currentColor" stroke="none">
    <path d="M2.6 2.5h2.5v11H2.6zM7 2.5v11L14 8z" />
  </svg>
);

/** A keyboard: three keys over a space bar. */
export const KeyboardIcon = (p: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg {...base(p)} strokeWidth={1.5}>
    <path d="M1.4 3.6h13.2v8.8H1.4zM4.3 6.6h.01M8 6.6h.01M11.7 6.6h.01M5 9.5h6" />
  </svg>
);

/** Three quarters of a ring, which the stylesheet turns. */
export const SpinnerIcon = (p: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg {...base(p)} className="spinner" strokeWidth={2.2}>
    <path d="M8 2.2a5.8 5.8 0 1 1-5.8 5.8" />
  </svg>
);

export const PauseIcon = (p: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg {...base(p)} fill="currentColor" stroke="none">
    <path d="M3.5 2.5h3.2v11H3.5zM9.3 2.5h3.2v11H9.3z" />
  </svg>
);

/** An arrow up and out to the right, on what opens in the browser. */
export const OutIcon = (p: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg {...base(p)} width={11} height={11} viewBox="0 0 12 12" strokeWidth={1.6}>
    <path d="M2.5 9.5 9.3 2.7M4.2 2.5h5.3v5.3" />
  </svg>
);

/** A filter that takes the lows out, as a graph draws one: a slope up from the left, a bend, then flat. */
export const LowCutIcon = (p: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg {...base(p)} width={14} height={14} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 13.5 5.83 5.84Q6.5 4.5 8 4.5h6.5" />
  </svg>
);

/** An arrow down onto a line, on the button that puts a downloaded version in. */
export const UpdateIcon = (p: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg {...base(p)}>
    <path d="M8 2.2v7.6M4.6 6.9 8 10.3l3.4-3.4M3 13.6h10" />
  </svg>
);

/** A gear, for the settings. */
export const GearIcon = (p: SVGProps<SVGSVGElement>): JSX.Element => (
  <svg {...base(p)} strokeWidth={1.5} strokeLinejoin="round">
    <path d="M6.9 3.23 7.1 1.56h1.8l.2 1.67 1.5.61 1.31-1.03 1.28 1.28-1.03 1.31.61 1.5 1.67.2v1.8l-1.67.2-.61 1.5 1.03 1.31-1.28 1.28-1.31-1.03-1.5.61-.2 1.67H7.1l-.2-1.67-1.5-.61-1.31 1.03-1.28-1.28 1.03-1.31-.61-1.5-1.67-.2V7.1l1.67-.2.61-1.5-1.03-1.31 1.28-1.28 1.31 1.03z" />
    <circle cx="8" cy="8" r="1.9" />
  </svg>
);
