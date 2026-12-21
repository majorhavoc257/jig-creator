import { useEffect, useMemo } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { buildJigGeometry, itemPath } from './geometry';
import type { JigItem, Layout, LaserProfile, PrinterProfile } from './types';

export type ViewMode = '3d' | 'top';

interface Props {
  layout: Layout;
  laser: LaserProfile;
  printer: PrinterProfile;
  items: JigItem[];
  floorThickness: number;
  pocketDepth: number;
  showItems: boolean;
  view: ViewMode;
}

export const ITEM_COLOURS = ['#f2a93b', '#4fb0ff', '#e05d8a', '#7bd88f', '#c792ea', '#ffd866'];

function CameraRig({ view, size }: { view: ViewMode; size: number }) {
  const { camera } = useThree();
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null;
  useEffect(() => {
    if (view === 'top') {
      camera.position.set(0, size * 1.6, 0.001);
    } else {
      camera.position.set(size * 0.55, size * 0.9, size * 1.05);
    }
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    if (controls) {
      controls.target.set(0, 0, 0);
      controls.update();
    }
  }, [view, size, camera, controls]);
  return null;
}

function JigMesh({ layout, floorThickness, pocketDepth }: Pick<Props, 'layout' | 'floorThickness' | 'pocketDepth'>) {
  const geo = useMemo(() => buildJigGeometry(layout, floorThickness, pocketDepth), [layout, floorThickness, pocketDepth]);
  useEffect(() => () => {
    geo.floor.dispose();
    geo.walls?.dispose();
  }, [geo]);
  return (
    <group>
      <mesh geometry={geo.floor} castShadow receiveShadow>
        <meshStandardMaterial color="#d9dde3" roughness={0.75} />
      </mesh>
      {geo.walls && (
        <mesh geometry={geo.walls} castShadow receiveShadow>
          <meshStandardMaterial color="#eef1f5" roughness={0.7} />
        </mesh>
      )}
    </group>
  );
}

function Items({ layout, items, floorThickness }: Pick<Props, 'layout' | 'items' | 'floorThickness'>) {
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

export function Jig3D({ layout, laser, printer, items, floorThickness, pocketDepth, showItems, view }: Props) {
  const size = Math.max(laser.bedWidth, laser.bedDepth);
  const m = laser.margin;
  const printable = { w: printer.plateWidth - 2 * printer.margin, d: printer.plateDepth - 2 * printer.margin };
  return (
    <Canvas shadows camera={{ fov: 40, near: 1, far: 5000, position: [size * 0.55, size * 0.9, size * 1.05] }}>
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
        {/* Printer limit, anchored at the jig corner */}
        <Rect x={m} y={m} w={printable.w} d={printable.d} colour="#7ee787" dashed lift={0.1} />
        <group position={[m, 0, m]}>
          <JigMesh layout={layout} floorThickness={floorThickness} pocketDepth={pocketDepth} />
          {showItems && <Items layout={layout} items={items} floorThickness={floorThickness} />}
        </group>
      </group>
    </Canvas>
  );
}
