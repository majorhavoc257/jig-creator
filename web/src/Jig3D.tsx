import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { CameraControls, ContactShadows, Edges, Environment, Grid, Lightformer, Line, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { buildItemGeometry, buildJigGeometry, pocketPolygon, type JigBuildOptions } from './geometry';
import type { JigItem, Layout, LaserProfile, Placement, PrinterProfile } from './types';

export type ViewMode = '3d' | 'top';
export type Theme = 'light' | 'dark';

export const ITEM_COLOURS = ['#f5a524', '#3b9eff', '#f0568c', '#3ccf91', '#a78bfa', '#facc15', '#22d3ee', '#fb7185'];

const PALETTE = {
  dark: { bed: '#1d2330', bedSide: '#151a24', cell: '#283043', section: '#36405a', area: '#5b9cff', print: '#3ccf91', hole: '#0b0e14', shadow: '#000000', edge: '#000000', edgeOpacity: 0.45 },
  light: { bed: '#dfe4ec', bedSide: '#c9d0db', cell: '#c9d0dc', section: '#aeb7c7', area: '#2f6fed', print: '#16a36a', hole: '#7d8696', shadow: '#1b2333', edge: '#1b2333', edgeOpacity: 0.28 },
};

interface Props {
  layout: Layout;
  laser: LaserProfile;
  printer: PrinterProfile;
  items: JigItem[];
  build: JigBuildOptions;
  gridShift: [number, number];
  showItems: boolean;
  view: ViewMode;
  /** Increment to re-frame the camera. */
  frameKey: number;
  theme: Theme;
  jigColour: string;
  arrange: boolean;
  onMove: (key: string, x: number, y: number) => void;
  onRotate: (key: string) => void;
}

const VIEWS: Record<ViewMode, { az: number; polar: number; fov: number }> = {
  '3d': { az: 0.55, polar: 0.95, fov: 32 },
  // A narrow lens from far away looks flat, so the bed holes and jig holes line up.
  top: { az: 0, polar: 0.0001, fov: 7 },
};

const deg = THREE.MathUtils.degToRad;

function CameraRig({ view, size, frameKey, controls }: { view: ViewMode; size: number; frameKey: number; controls: React.RefObject<CameraControls> }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const fov = useRef(VIEWS[view].fov);
  const first = useRef(true);
  const frameDistance = (f: number) => (size * 0.62) / Math.tan(deg(f / 2));
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const v = VIEWS[view];
    fov.current = v.fov;
    if (first.current) {
      first.current = false;
      camera.fov = v.fov;
      camera.updateProjectionMatrix();
      c.setTarget(0, 0, 0, false);
      c.rotateTo(v.az, v.polar, false);
      c.dollyTo(frameDistance(v.fov), false);
      return;
    }
    c.setTarget(0, 0, 0, true);
    c.rotateTo(v.az, v.polar, true);
    // When the lens changes, useFrame keeps the bed framed while it eases.
    if (Math.abs(camera.fov - v.fov) < 0.01) c.dollyTo(frameDistance(v.fov), true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, frameKey, size, camera, controls]);
  useFrame((_, dt) => {
    const c = controls.current;
    if (!c || Math.abs(camera.fov - fov.current) < 0.01) return;
    // Dolly zoom: change the lens while keeping the bed the same size on screen.
    camera.fov += (fov.current - camera.fov) * Math.min(1, dt * 5);
    if (Math.abs(camera.fov - fov.current) < 0.02) camera.fov = fov.current;
    camera.updateProjectionMatrix();
    c.dollyTo(frameDistance(camera.fov), false);
  });
  return null;
}

const JigMesh = memo(function JigMesh({ layout, build, colour, edge, edgeOpacity }: { layout: Layout; build: JigBuildOptions; colour: string; edge: string; edgeOpacity: number }) {
  const solids = useMemo(() => buildJigGeometry(layout, build), [layout, build]);
  useEffect(() => () => solids.forEach((g) => g.dispose()), [solids]);
  return (
    <group>
      {solids.map((g, i) => (
        <mesh key={i} geometry={g} castShadow receiveShadow>
          <meshStandardMaterial color={colour} roughness={0.62} metalness={0.02} envMapIntensity={0.7} />
          <Edges threshold={28} color={edge} transparent opacity={edgeOpacity} lineWidth={1} />
        </mesh>
      ))}
    </group>
  );
});

function BedHoles({ laser, shift, colour }: { laser: LaserProfile; shift: [number, number]; colour: string }) {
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
        <mesh key={`${x}-${y}`} position={[x, 0.06, y]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[2, 28]} />
          <meshBasicMaterial color={colour} />
        </mesh>
      ))}
    </group>
  );
}

type Drag = { key: string; x: number; y: number; dx: number; dy: number; moved: boolean };

function Items({ layout, items, drag }: { layout: Layout; items: JigItem[]; drag: Drag | null }) {
  const colours = useMemo(() => new Map(items.map((it, i) => [it.id, ITEM_COLOURS[i % ITEM_COLOURS.length]])), [items]);
  const geos = useMemo(() => layout.placements.map((p) => ({ p, g: buildItemGeometry(layout, p), colour: colours.get(p.itemId) ?? ITEM_COLOURS[0] })), [layout, colours]);
  useEffect(() => () => geos.forEach(({ g }) => g.dispose()), [geos]);
  return (
    <group>
      {geos.map(({ p, g, colour }) => {
        const off = drag && drag.key === p.key ? [drag.x - layout.offsetX - p.cx, 2, drag.y - layout.offsetY - p.cy] : [0, 0, 0];
        return (
          <mesh key={p.key} geometry={g} position={off as [number, number, number]} castShadow>
            <meshStandardMaterial color={colour} roughness={0.32} metalness={0.45} envMapIntensity={1} transparent opacity={0.94} />
          </mesh>
        );
      })}
    </group>
  );
}

function outlinePts(p: Placement, y: number): [number, number, number][] {
  const ring = pocketPolygon(p);
  return [...ring, ring[0]].map(([x, z]) => [x - p.cx, y, z - p.cy]);
}

/** Flat grab handles over each pocket for dragging in arrange mode. */
function Handles({ layout, laser, drag, setDrag, onMove, onRotate, controls, accent, lift }: {
  lift: number;
  layout: Layout;
  laser: LaserProfile;
  drag: Drag | null;
  setDrag: (d: Drag | null) => void;
  onMove: Props['onMove'];
  onRotate: Props['onRotate'];
  controls: React.RefObject<CameraControls>;
  accent: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  // Drawn above the items so they stay visible, but dragged on the jig's top surface.
  const y = layout.height + lift + 0.4;
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -layout.height), [layout.height]);
  const shapes = useMemo(
    () =>
      layout.placements.map((p) => {
        const s = new THREE.Shape(pocketPolygon(p).map(([x, z]) => new THREE.Vector2(x - p.cx, -(z - p.cy))));
        const g = new THREE.ShapeGeometry(s);
        g.rotateX(-Math.PI / 2);
        return { p, g, line: outlinePts(p, 0.05) };
      }),
    [layout],
  );
  useEffect(() => () => shapes.forEach(({ g }) => g.dispose()), [shapes]);
  const hit = new THREE.Vector3();
  const toBed = (e: ThreeEvent<PointerEvent>) => {
    if (!e.ray.intersectPlane(plane, hit)) return null;
    return { x: hit.x + laser.bedWidth / 2, y: hit.z + laser.bedDepth / 2 };
  };
  useEffect(() => {
    document.body.style.cursor = drag ? 'grabbing' : hover ? 'grab' : '';
    return () => {
      document.body.style.cursor = '';
    };
  }, [drag, hover]);

  return (
    <group>
      {shapes.map(({ p, g, line }) => {
        const active = drag?.key === p.key;
        const px = active ? drag.x - layout.offsetX : p.cx;
        const pz = active ? drag.y - layout.offsetY : p.cy;
        return (
          <group key={p.key} position={[px, y, pz]}>
            <mesh
              geometry={g}
              renderOrder={9}
              onPointerOver={(e) => {
                e.stopPropagation();
                setHover(p.key);
              }}
              onPointerOut={() => setHover((h) => (h === p.key ? null : h))}
              onPointerDown={(e) => {
                e.stopPropagation();
                const b = toBed(e);
                if (!b) return;
                (e.target as unknown as Element).setPointerCapture?.(e.pointerId);
                if (controls.current) controls.current.enabled = false;
                const cx = p.cx + layout.offsetX, cy = p.cy + layout.offsetY;
                setDrag({ key: p.key, x: cx, y: cy, dx: cx - b.x, dy: cy - b.y, moved: false });
              }}
              onPointerMove={(e) => {
                if (!drag || drag.key !== p.key) return;
                const b = toBed(e);
                if (!b) return;
                const x = Math.round((b.x + drag.dx) * 2) / 2, yy = Math.round((b.y + drag.dy) * 2) / 2;
                const moved = drag.moved || Math.hypot(x - (p.cx + layout.offsetX), yy - (p.cy + layout.offsetY)) > 0.6;
                setDrag({ ...drag, x, y: yy, moved });
              }}
              onPointerUp={(e) => {
                (e.target as unknown as Element).releasePointerCapture?.(e.pointerId);
                if (controls.current) controls.current.enabled = true;
                if (drag && drag.key === p.key && drag.moved) onMove(p.key, drag.x, drag.y);
                setDrag(null);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onRotate(p.key);
              }}
            >
              <meshBasicMaterial color={accent} transparent opacity={active ? 0.32 : hover === p.key ? 0.22 : 0.1} depthWrite={false} depthTest={false} />
            </mesh>
            <Line points={line} color={accent} lineWidth={active || hover === p.key ? 2.6 : 1.6} transparent opacity={active || hover === p.key ? 1 : 0.7} depthTest={false} renderOrder={10} />
          </group>
        );
      })}
    </group>
  );
}

function Rect({ x, y, w, d, colour, dashed = false, lift = 0.08, width = 1.4 }: { x: number; y: number; w: number; d: number; colour: string; dashed?: boolean; lift?: number; width?: number }) {
  const pts: [number, number, number][] = [
    [x, lift, y],
    [x + w, lift, y],
    [x + w, lift, y + d],
    [x, lift, y + d],
    [x, lift, y],
  ];
  return <Line points={pts} color={colour} lineWidth={width} dashed={dashed} dashSize={4} gapSize={3} transparent opacity={0.9} />;
}

export function Jig3D(props: Props) {
  const { layout, laser, printer, items, build, gridShift, showItems, view, frameKey, theme, jigColour, arrange, onMove, onRotate } = props;
  const pal = PALETTE[theme];
  const size = Math.max(laser.bedWidth, laser.bedDepth);
  const m = laser.margin;
  const ox = layout.offsetX, oy = layout.offsetY;
  const printable = { w: printer.plateWidth - 2 * printer.margin, d: printer.plateDepth - 2 * printer.margin };
  const controls = useRef<CameraControls>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const accent = theme === 'dark' ? '#7aa7ff' : '#2f6fed';

  return (
    <Canvas shadows dpr={[1, 2]} gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }} camera={{ fov: VIEWS[view].fov, near: 2, far: 40000, position: [0, size, size] }}>
      <CameraControls ref={controls} makeDefault minPolarAngle={0} maxPolarAngle={Math.PI / 2 - 0.06} minDistance={40} maxDistance={size * 40} smoothTime={0.35} />
      <CameraRig view={view} size={size} frameKey={frameKey} controls={controls} />

      <hemisphereLight args={[theme === 'dark' ? '#cfd8ff' : '#ffffff', theme === 'dark' ? '#1a1f2b' : '#b9c2d0', theme === 'dark' ? 0.55 : 0.8]} />
      <directionalLight position={[size * 0.25, size * 1.6, size * 0.35]} intensity={theme === 'dark' ? 1.6 : 1.9} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-radius={4}>
        <orthographicCamera attach="shadow-camera" args={[-size * 0.8, size * 0.8, size * 0.8, -size * 0.8, 1, size * 5]} />
      </directionalLight>
      <Environment resolution={256} frames={1}>
        <Lightformer intensity={2} position={[0, 5, -9]} scale={[10, 4, 1]} />
        <Lightformer intensity={1.2} position={[-6, 3, 4]} rotation-y={Math.PI / 2} scale={[8, 3, 1]} />
        <Lightformer intensity={0.8} position={[6, 2, 2]} rotation-y={-Math.PI / 2} scale={[6, 2, 1]} />
        <Lightformer form="ring" intensity={1.5} position={[0, 8, 0]} rotation-x={Math.PI / 2} scale={4} />
      </Environment>

      <group position={[-laser.bedWidth / 2, 0, -laser.bedDepth / 2]}>
        <RoundedBox args={[laser.bedWidth + 24, 8, laser.bedDepth + 24]} radius={4} smoothness={4} position={[laser.bedWidth / 2, -4, laser.bedDepth / 2]} receiveShadow>
          <meshStandardMaterial color={pal.bed} roughness={0.85} metalness={0.05} />
        </RoundedBox>
        <Grid
          position={[laser.bedWidth / 2, 0.03, laser.bedDepth / 2]}
          args={[laser.bedWidth, laser.bedDepth]}
          cellSize={10}
          sectionSize={50}
          cellThickness={0.6}
          sectionThickness={1}
          cellColor={pal.cell}
          sectionColor={pal.section}
          fadeDistance={size * 60}
          fadeStrength={0}
        />
        <Rect x={0} y={0} w={laser.bedWidth} d={laser.bedDepth} colour={pal.area} />
        <Rect x={m} y={m} w={laser.bedWidth - 2 * m} d={laser.bedDepth - 2 * m} colour={pal.area} dashed width={1} />
        <BedHoles laser={laser} shift={gridShift} colour={pal.hole} />
        <Rect x={ox} y={oy} w={printable.w} d={printable.d} colour={pal.print} dashed lift={0.12} width={1} />
        <ContactShadows position={[laser.bedWidth / 2, 0.05, laser.bedDepth / 2]} scale={size * 1.4} far={Math.max(30, layout.height * 3)} blur={2.2} opacity={theme === 'dark' ? 0.7 : 0.45} color={pal.shadow} resolution={512} />
        <group position={[ox, 0, oy]}>
          <JigMesh layout={layout} build={build} colour={jigColour} edge={pal.edge} edgeOpacity={pal.edgeOpacity} />
          {showItems && <Items layout={layout} items={items} drag={drag} />}
          {arrange && <Handles layout={layout} laser={laser} drag={drag} setDrag={setDrag} onMove={onMove} onRotate={onRotate} controls={controls} accent={accent} lift={showItems ? Math.max(0, ...layout.placements.map((p) => p.height - p.depth)) : 0} />}
        </group>
      </group>
    </Canvas>
  );
}
