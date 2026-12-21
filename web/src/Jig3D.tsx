import { useEffect, useMemo } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { buildJigGeometry, itemPath, type JigBuildOptions } from './geometry';
import type { JigItem, Layout, LaserProfile, PrinterProfile } from './types';

export type ViewMode = '3d' | 'top';

interface Props {
  layout: Layout;
  laser: LaserProfile;
  printer: PrinterProfile;
  items: JigItem[];
  build: JigBuildOptions;
  /** Shift applied to the laser's screw hole grid. */
  gridShift: [number, number];
  showItems: boolean;
  view: ViewMode;
}

export const ITEM_COLOURS = ['#f2a93b', '#4fb0ff', '#e05d8a', '#7bd88f', '#c792ea', '#ffd866'];

function CameraRig({ view, size }: { view: ViewMode; size: number }) {
  const { camera } = useThree();
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null;
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    if (view === 'top') {
      // A narrow field of view from far away looks almost flat, so holes line up straight down.
      cam.fov = 6;
      camera.position.set(0, (size * 0.62) / Math.tan(THREE.MathUtils.degToRad(3)), 0.001);
    } else {
      cam.fov = 40;
      camera.position.set(size * 0.55, size * 0.9, size * 1.05);
    }
    cam.updateProjectionMatrix();
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    if (controls) {
      controls.target.set(0, 0, 0);
      controls.update();
    }
  }, [view, size, camera, controls]);
  return null;
}

function JigMesh({ layout, build }: Pick<Props, 'layout' | 'build'>) {
  const slabs = useMemo(() => buildJigGeometry(layout, build), [layout, build]);
  useEffect(() => () => slabs.forEach((g) => g.dispose()), [slabs]);
  return (
    <group>
      {slabs.map((g, i) => (
        <mesh key={i} geometry={g} castShadow receiveShadow>
          <meshStandardMaterial color="#e6e9ee" roughness={0.72} />
        </mesh>
      ))}
    </group>
  );
}

/** Tapped holes in the laser bed. */
function BedHoles({ laser, shift }: { laser: LaserProfile; shift: [number, number] }) {
  const g = laser.mountGrid;
  const points = useMemo(() => {
    if (!g) return [];
    const ox = g.originX + shift[0], oy = g.originY + shift[1];
    const first = (o: number) => o - Math.floor(o / g.pitch) * g.pitch;
    const pts: Array<[number, number]> = [];
    for (let x = first(ox); x <= laser.bedWidth + 1e-6; x += g.pitch) for (let y = first(oy); y <= laser.bedDepth + 1e-6; y += g.pitch) pts.push([x, y]);
    return pts;
  }, [g, shift, laser.bedWidth, laser.bedDepth]);
  return (
    <group>
      {points.map(([x, y]) => (
        <mesh key={`${x}-${y}`} position={[x, 0.04, y]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[2, 24]} />
          <meshBasicMaterial color="#0b0e13" />
        </mesh>
      ))}
    </group>
  );
}

function Items({ layout, items, floorThickness }: Pick<Props, 'layout' | 'items'> & { floorThickness: number }) {
  const colours = useMemo(() => new Map(items.map((it, i) => [it.id, ITEM_COLOURS[i % ITEM_COLOURS.length]])), [items]);
  const geos = useMemo(
    () =>
      layout.placements.map((p) => {
        const shape = new THREE.Shape(itemPath(p));
        const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.3, p.height), bevelEnabled: false });
        g.rotateX(-Math.PI / 2);
        g.translate(0, floorThickness, 0);
        return { g, colour: colours.get(p.itemId) ?? ITEM_COLOURS[0] };
      }),
    [layout, floorThickness, colours],
  );
  useEffect(() => () => geos.forEach(({ g }) => g.dispose()), [geos]);
  return (
    <group>
      {geos.map(({ g, colour }, i) => (
        <mesh key={i} geometry={g} castShadow>
          <meshStandardMaterial color={colour} transparent opacity={0.85} roughness={0.4} metalness={0.2} />
        </mesh>
      ))}
    </group>
  );
}

function Rect({ x, y, w, d, colour, dashed = false, lift = 0.05 }: { x: number; y: number; w: number; d: number; colour: string; dashed?: boolean; lift?: number }) {
  const pts: [number, number, number][] = [
    [x, lift, y],
    [x + w, lift, y],
    [x + w, lift, y + d],
    [x, lift, y + d],
    [x, lift, y],
  ];
  return <Line points={pts} color={colour} lineWidth={1.5} dashed={dashed} dashSize={4} gapSize={3} />;
}

export function Jig3D({ layout, laser, printer, items, build, gridShift, showItems, view }: Props) {
  const size = Math.max(laser.bedWidth, laser.bedDepth);
  const m = laser.margin;
  const ox = layout.offsetX, oy = layout.offsetY;
  const printable = { w: printer.plateWidth - 2 * printer.margin, d: printer.plateDepth - 2 * printer.margin };
  return (
    <Canvas shadows camera={{ fov: 40, near: 1, far: 20000, position: [size * 0.55, size * 0.9, size * 1.05] }}>
      <color attach="background" args={['#14181f']} />
      <ambientLight intensity={0.55} />
      <directionalLight position={[size * 0.6, size * 1.4, size * 0.8]} intensity={1.3} castShadow shadow-mapSize={[2048, 2048]}>
        <orthographicCamera attach="shadow-camera" args={[-size, size, size, -size, 1, size * 4]} />
      </directionalLight>
      <directionalLight position={[-size, size * 0.5, -size * 0.6]} intensity={0.35} />
      <OrbitControls makeDefault enableDamping />
      <CameraRig view={view} size={size} />
      <group position={[-laser.bedWidth / 2, 0, -laser.bedDepth / 2]}>
        {/* Laser work area */}
        <mesh position={[laser.bedWidth / 2, -0.6, laser.bedDepth / 2]} receiveShadow>
          <boxGeometry args={[laser.bedWidth, 1.2, laser.bedDepth]} />
          <meshStandardMaterial color="#2a313c" roughness={0.9} />
        </mesh>
        <gridHelper args={[size, size / 10, '#3b4452', '#323a46']} position={[laser.bedWidth / 2, 0.02, laser.bedDepth / 2]} />
        <Rect x={0} y={0} w={laser.bedWidth} d={laser.bedDepth} colour="#58a6ff" />
        <Rect x={m} y={m} w={laser.bedWidth - 2 * m} d={laser.bedDepth - 2 * m} colour="#58a6ff" dashed />
        <BedHoles laser={laser} shift={gridShift} />
        {/* Printer limit, anchored at the jig corner */}
        <Rect x={ox} y={oy} w={printable.w} d={printable.d} colour="#7ee787" dashed lift={0.1} />
        <group position={[ox, 0, oy]}>
          <JigMesh layout={layout} build={build} />
          {showItems && <Items layout={layout} items={items} floorThickness={build.floorThickness} />}
        </group>
      </group>
    </Canvas>
  );
}
