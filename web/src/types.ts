/** All lengths are millimetres. */

export interface LaserProfile {
  id: string;
  name: string;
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

export interface PrinterProfile {
  id: string;
  name: string;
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
}

export interface Profiles {
  lasers: LaserProfile[];
  printers: PrinterProfile[];
  filaments: FilamentProfile[];
}

export type ItemShape = 'circle' | 'rect' | 'rounded';

export interface JigItem {
  id: string;
  name: string;
  shape: ItemShape;
  /** Circle diameter. */
  diameter: number;
  /** Rectangle width (X) and depth (Y). */
  width: number;
  depth: number;
  /** Corner radius for rounded rectangles. */
  cornerRadius: number;
  /** Item height, used for the 3D view and height checks. */
  height: number;
  quantity: number;
  /** Per-item clearance override; null uses the filament default. */
  clearance: number | null;
}

export interface JigSettings {
  laserId: string;
  printerId: string;
  filamentId: string;
  /** Solid floor under the pockets. */
  floorThickness: number;
  /** Depth of each pocket above the floor. */
  pocketDepth: number;
  /** Minimum wall between pockets and to the jig edge. */
  wall: number;
  /** 'fit' shrinks the jig around the items, 'max' uses the largest size that fits both machines. */
  plateMode: 'fit' | 'max';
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
}

export interface JigProject {
  version: 1;
  name: string;
  settings: JigSettings;
  items: JigItem[];
}

export interface Placement {
  itemId: string;
  /** Index of this copy within its item. */
  copy: number;
  shape: ItemShape;
  /** Centre of the pocket, in jig coordinates (origin top-left, X right, Y down). */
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
  rotated: boolean;
  height: number;
}

export interface MountHole {
  /** Centre in jig coordinates. */
  x: number;
  y: number;
}

export interface Layout {
  /** Top-left corner of the jig on the laser work area. */
  offsetX: number;
  offsetY: number;
  plateWidth: number;
  plateDepth: number;
  /** Largest jig footprint allowed by the laser bed and the print plate. */
  maxWidth: number;
  maxDepth: number;
  placements: Placement[];
  /** itemId -> copies that did not fit. */
  overflow: Record<string, number>;
  strategy: 'grid' | 'hex' | 'mixed' | 'empty';
  mountHoles: MountHole[];
  /** Suggested screw length for the mount holes, if any. */
  screwLength: number | null;
  warnings: string[];
}
