/** All lengths are millimetres. Jig coordinates: origin top-left, X right, Y toward the front, Z up. */

export type Pt = [number, number];

export interface MountGrid {
  /** Distance between neighbouring holes. */
  pitch: number;
  /** Position of any one hole, in work-area coordinates (origin top-left). */
  originX: number;
  originY: number;
  /** Thread size, for display, e.g. "M4". */
  thread: string;
  notes?: string;
}

export interface LaserProfile {
  id: string;
  name: string;
  brand?: string;
  /** Usable work area width (X) and depth (Y). */
  bedWidth: number;
  bedDepth: number;
  /** Tallest object that fits under the laser head. */
  maxHeight: number;
  /** Keep-out margin from the edge of the work area. */
  margin: number;
  /** Tapped holes in the bed for screwing jigs down, if the machine has them. */
  mountGrid?: MountGrid;
  notes?: string;
}

export interface PrinterProfile {
  id: string;
  name: string;
  brand?: string;
  plateWidth: number;
  plateDepth: number;
  maxHeight: number;
  /** Keep-out margin from the edge of the build plate. */
  margin: number;
  notes?: string;
}

export interface FilamentProfile {
  id: string;
  name: string;
  /** Default gap added on every side of an item. */
  clearance: number;
  /** Colour used in the 3D view. */
  colour?: string;
}

export interface Profiles {
  lasers: LaserProfile[];
  printers: PrinterProfile[];
  filaments: FilamentProfile[];
  /** Built-in profiles the user deleted, so updates don't bring them back. */
  hidden?: string[];
}

export type ItemShape = 'circle' | 'rect' | 'rounded' | 'custom';
export type NotchSide = 'none' | 'left' | 'right' | 'top' | 'bottom' | 'sides';

export interface JigItem {
  id: string;
  name: string;
  shape: ItemShape;
  /** Circle diameter. */
  diameter: number;
  /** Rectangle width (X) and depth (Y). For custom shapes, the outline's size. */
  width: number;
  depth: number;
  /** Corner radius for rounded rectangles. */
  cornerRadius: number;
  /** Custom outline, centred on 0,0, in item size (no clearance). */
  outline?: Pt[];
  /** Item height, used for the 3D view and height checks. */
  height: number;
  quantity: number;
  /** Per-item clearance override; null uses the filament default. */
  clearance: number | null;
  /** Per-item pocket depth; null uses the jig default. */
  pocketDepth: number | null;
  /** Finger notch to lift the item out. */
  notch: NotchSide;
  notchRadius: number;
  /** A ledge inside the pocket, e.g. for a lid resting on its rim. 0 = none. */
  stepWidth: number;
  stepHeight: number;
  /** Tilts the pocket floor, in degrees, rising toward +X or +Y. */
  tilt: number;
  tiltAxis: 'x' | 'y';
}

export type EdgeStyle = 'none' | 'chamfer' | 'round';

export interface JigSettings {
  laserId: string;
  printerId: string;
  filamentId: string;
  /** Solid floor under the deepest pocket. */
  floorThickness: number;
  /** Default depth of each pocket. */
  pocketDepth: number;
  /** Minimum wall between pockets and to the jig edge. */
  wall: number;
  /** 'fit' shrinks the jig around the items, 'max' uses the largest size that fits both machines. */
  plateMode: 'fit' | 'max';
  /** Rounded vertical corners of the jig. */
  cornerRadius: number;
  /** Top outer edge. */
  edgeStyle: EdgeStyle;
  edgeSize: number;
  /** Chamfer on the top edge of every pocket, to guide items in. */
  pocketChamfer: number;
  /** Cut-outs through the floor under each pocket, leaving a ledge to sit on. */
  floorCutouts: boolean;
  cutoutLedge: number;
  /** Add counterbored screw holes that line up with the laser bed's tapped holes. */
  mountHoles: boolean;
  /** Fine adjustment of the bed's hole grid, added to the profile's origin. */
  gridShiftX: number;
  gridShiftY: number;
  /** Clearance hole for the screw shank (4.5 for M4). */
  screwHoleDiameter: number;
  /** Counterbore for the screw head. */
  screwHeadDiameter: number;
  /** Material left under the screw head. */
  seatThickness: number;
  /** Raised text on the top surface. */
  labelText: string;
  labelSize: number;
  /** Raised slot numbers beside each pocket. */
  slotNumbers: boolean;
  /** Height of raised text. */
  textHeight: number;
  /** Colour of the jig in the 3D view. */
  colour: string;
}

/** Pocket positions after the user dragged them, in work-area coordinates. */
export interface ManualLayout {
  positions: Record<string, { x: number; y: number; rotated: boolean }>;
}

export interface JigProject {
  version: 1;
  name: string;
  settings: JigSettings;
  items: JigItem[];
  manual: ManualLayout | null;
  template?: boolean;
}

export interface Placement {
  key: string;
  itemId: string;
  /** Index of this copy within its item. */
  copy: number;
  shape: ItemShape;
  /** Centre of the pocket (without notch), in jig coordinates. */
  cx: number;
  cy: number;
  /** Pocket size (item + clearance), already rotated. */
  pocketW: number;
  pocketD: number;
  /** Item size, already rotated. */
  itemW: number;
  itemD: number;
  pocketCornerRadius: number;
  itemCornerRadius: number;
  /** Custom outline (item size), already rotated, centred on 0,0. */
  outline?: Pt[];
  clearance: number;
  rotated: boolean;
  height: number;
  depth: number;
  /** Notch side after rotation. */
  notch: NotchSide;
  notchRadius: number;
  stepWidth: number;
  stepHeight: number;
  tilt: number;
  tiltAxis: 'x' | 'y';
}

export interface MountHole {
  /** Centre in jig coordinates. */
  x: number;
  y: number;
}

export interface TextMark {
  text: string;
  /** Left of the baseline box, top-left of its bounding box, in jig coordinates. */
  x: number;
  y: number;
  size: number;
}

export interface Layout {
  /** Top-left corner of the jig on the laser work area. */
  offsetX: number;
  offsetY: number;
  plateWidth: number;
  plateDepth: number;
  /** Total jig height. */
  height: number;
  /** Largest jig footprint allowed by the laser bed and the print plate. */
  maxWidth: number;
  maxDepth: number;
  placements: Placement[];
  /** itemId -> copies that did not fit. */
  overflow: Record<string, number>;
  strategy: 'grid' | 'hex' | 'mixed' | 'manual' | 'empty';
  mountHoles: MountHole[];
  /** Suggested screw length for the mount holes, if any. */
  screwLength: number | null;
  texts: TextMark[];
  /** Effective, clamped finishing sizes. */
  cornerRadius: number;
  edgeSize: number;
  pocketChamfer: number;
  warnings: string[];
}
