/** One drawn path. `w` is the stroke width and `o` the opacity. */
export type ArtShape = {
  d: string;
  fill?: string;
  stroke?: string;
  w?: number;
  o?: number;
};

/** [time 0–1, value] pairs across one loop. */
export type ArtKeys = readonly (readonly number[])[];

export type ArtTrack =
  | "x"
  | "y"
  | "rotate"
  | "scale"
  | "scaleX"
  | "scaleY"
  | "opacity";

/** A layer: some artwork, its children, and how the group moves. */
export type ArtNode = {
  id: string;
  art?: readonly ArtShape[];
  /** Name of a shared part in `ART_PARTS`. */
  part?: string;
  /** Fixed placement of the artwork: [scale, x, y]. */
  at?: readonly number[];
  /** Point the layer turns and scales around, in scene units. */
  pivot?: readonly number[];
  /** Times this layer repeats within one scene loop. */
  loops?: number;
  tracks?: Partial<Record<ArtTrack, ArtKeys>>;
  /** Tracks that move at constant speed; the rest ease in and out. */
  linear?: readonly string[];
  kids?: readonly ArtNode[];
};

export type ArtScene = {
  title: string;
  /** Default screen-reader description. */
  label: string;
  /** Width and height of the drawing in scene units. */
  size: number;
  /** ms for one loop. */
  duration: number;
  /** Moment (0–1) shown when motion is off. */
  still: number;
  /** Moment (0–1) a play-once run starts from. */
  start?: number;
  nodes: readonly ArtNode[];
};
