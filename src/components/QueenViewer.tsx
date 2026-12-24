import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { QueenFallbackSvg } from './QueenFallbackSvg';

type PieceKind = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen';

interface PieceProfile {
  H: number;
  Rw: number;
  R1: number;
  T: number;
  p: number;
  q: number;
}

const ORDER: PieceKind[] = ['pawn', 'knight', 'bishop', 'rook', 'queen'];

const PR: Record<PieceKind, PieceProfile> = {
  pawn: { H: 2.0, Rw: 0.24, R1: 0.4, T: 0.1, p: 3.2, q: 3.6 },
  knight: { H: 0.64, Rw: 0.72, R1: 0.66, T: 2.25, p: 1.8, q: 1.8 },
  bishop: { H: 3.0, Rw: 0.24, R1: 0.46, T: 0.5, p: 3.4, q: 3.6 },
  rook: { H: 2.6, Rw: 0.3, R1: 0.62, T: 0.36, p: 3.0, q: 3.0 },
  queen: { H: 3.5, Rw: 0.22, R1: 0.52, T: 0.3, p: 3.4, q: 2.8 },
};

const HINT_DEFAULT = 'Drag to rotate · flick to promote';
const HINT_MAP: Partial<Record<PieceKind, string>> = {
  queen: 'Flick to start over',
};
const BASE_Y = 0.12;
const MORPH_DURATION_MS = 950;

function capitalize(name: PieceKind): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function lerpProfile(a: PieceProfile, b: PieceProfile, e: number): PieceProfile {
  return {
    H: a.H + (b.H - a.H) * e,
    Rw: a.Rw + (b.Rw - a.Rw) * e,
    R1: a.R1 + (b.R1 - a.R1) * e,
    T: a.T + (b.T - a.T) * e,
    p: a.p + (b.p - a.p) * e,
    q: a.q + (b.q - a.q) * e,
  };
}

function buildProfilePoints(P: PieceProfile): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [new THREE.Vector2(0, BASE_Y)];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    const radius = P.Rw + (1 - P.Rw) * Math.pow(1 - t, P.p) + (P.R1 - P.Rw) * Math.pow(t, P.q);
    pts.push(new THREE.Vector2(radius, BASE_Y + P.H * t));
  }
  pts.push(new THREE.Vector2(0, BASE_Y + P.H));
  return pts;
}

function createSlantedCylinder(R: number, h: number, tilt: number): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(R, R, h, 48, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > 0) {
      pos.setY(i, pos.getY(i) + pos.getX(i) * tilt);
    }
  }
  g.computeVertexNormals();
  return g;
}

function createStauntonKnightBust(): THREE.ExtrudeGeometry {
  // Smooth, sculptural Staunton knight silhouette matching reference:
  // deep rounded chest, sweeping arched mane, gently tapered snout, clean chin tuck
  const s = new THREE.Shape();
  s.moveTo(-0.48, -0.02);
  s.bezierCurveTo(-0.58, 0.42, -0.52, 1.18, -0.18, 1.72); // sweeping arched mane up to crown
  s.bezierCurveTo(0.06, 1.74, 0.38, 1.48, 0.58, 1.14); // forehead & nasal bridge
  s.lineTo(0.76, 0.86); // snout bridge
  s.bezierCurveTo(0.84, 0.74, 0.74, 0.58, 0.58, 0.58); // rounded nose tip
  s.bezierCurveTo(0.4, 0.58, 0.26, 0.62, 0.16, 0.66); // gentle chin underside
  s.bezierCurveTo(0.32, 0.44, 0.56, 0.24, 0.48, -0.02); // proud rounded chest to collar
  s.closePath();

  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.22,
    bevelSize: 0.14,
    bevelSegments: 8,
    curveSegments: 36,
  });
  g.translate(0, 0, -0.17);

  // Taper width smoothly toward the snout (+x) and crest (+y) so it feels carved in 3D
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const snoutTaper = x > 0.1 ? Math.max(0.54, 1 - (x - 0.1) * 0.52) : 1;
    const heightTaper = y > 0.8 ? Math.max(0.68, 1 - (y - 0.8) * 0.28) : 1;
    const chestFullness = y < 0.45 ? 1.12 : 1;
    pos.setZ(i, z * snoutTaper * heightTaper * chestFullness);
  }
  g.computeVertexNormals();
  return g;
}

function createKnightEar(): THREE.ConeGeometry {
  const g = new THREE.ConeGeometry(0.11, 0.38, 24);
  g.scale(1.15, 1, 0.72);
  return g;
}

function checkWebGLAvailable(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}

export default function QueenViewer() {
  const hostRef = useRef<HTMLDivElement | null>(null);

  const [webglSupported, setWebglSupported] = useState<boolean>(() => checkWebGLAvailable());
  const [pieceName, setPieceName] = useState<PieceKind>('pawn');
  const [hintText, setHintText] = useState<string>(HINT_DEFAULT);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || !webglSupported) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      queueMicrotask(() => setWebglSupported(false));
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const cv = renderer.domElement;
    cv.tabIndex = 0;
    cv.setAttribute('role', 'img');
    cv.setAttribute(
      'aria-label',
      'Interactive 3D chess piece. Drag to rotate, flick or press P to promote.'
    );
    el.innerHTML = '';
    el.appendChild(cv);

    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 80);

    scene.add(new THREE.HemisphereLight(0xfff1e6, 0x2a1208, 0.85));

    const key = new THREE.DirectionalLight(0xffffff, 1.35);
    key.position.set(4, 8, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, {
      left: -4,
      right: 4,
      top: 8,
      bottom: -2,
      near: 1,
      far: 30,
    });
    key.shadow.bias = -0.0004;
    scene.add(key);

    const rim = new THREE.PointLight(0xff6a2a, 1.2, 40);
    rim.position.set(-6, 4, -5);
    scene.add(rim);

    const fill = new THREE.PointLight(0xffd9c2, 0.6, 40);
    fill.position.set(-5, 2, 6);
    scene.add(fill);

    const floorGeo = new THREE.PlaneGeometry(16, 16);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.3 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xf4f0ea,
      roughness: 0.42,
      clearcoat: 0.6,
      clearcoatRoughness: 0.25,
    });
    const ringMat = new THREE.MeshPhysicalMaterial({
      color: 0xff5a1f,
      metalness: 0.4,
      roughness: 0.3,
      clearcoat: 1,
    });

    const piece = new THREE.Group();
    scene.add(piece);

    const ringGeo = new THREE.CylinderGeometry(1.04, 1.04, 0.12, 64);
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.06;
    ring.castShadow = true;
    ring.receiveShadow = true;
    piece.add(ring);

    const body = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    body.castShadow = true;
    body.receiveShadow = true;
    piece.add(body);

    const disposableGeometries: THREE.BufferGeometry[] = [floorGeo, ringGeo];
    const tops: Record<PieceKind, THREE.Group> = {
      pawn: new THREE.Group(),
      knight: new THREE.Group(),
      bishop: new THREE.Group(),
      rook: new THREE.Group(),
      queen: new THREE.Group(),
    };

    const addTopMesh = (
      group: THREE.Group,
      geo: THREE.BufferGeometry,
      y: number,
      x = 0,
      m: THREE.Material = mat,
      z = 0
    ) => {
      disposableGeometries.push(geo);
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      group.add(mesh);
    };

    addTopMesh(tops.pawn, new THREE.CylinderGeometry(0.46, 0.46, 0.1, 48), 0.04);

    // Rook: turret + 4 distinct crenellations so rotation is clearly visible
    addTopMesh(tops.rook, new THREE.CylinderGeometry(PR.rook.R1 * 1.14, PR.rook.R1 * 1.02, 0.24, 48), 0.11);
    const merlonGeo = new THREE.BoxGeometry(0.24, 0.16, 0.2);
    disposableGeometries.push(merlonGeo);
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const merlon = new THREE.Mesh(merlonGeo, mat);
      merlon.position.set(
        Math.cos(angle) * (PR.rook.R1 * 0.88),
        0.28,
        Math.sin(angle) * (PR.rook.R1 * 0.88)
      );
      merlon.rotation.y = -angle;
      merlon.castShadow = true;
      tops.rook.add(merlon);
    }

    addTopMesh(tops.bishop, createSlantedCylinder(PR.bishop.R1, 0.5, 0.55), 0.23);

    // Rounded Staunton collar + sculpted bust + twin ears (no eyes, no flat cut-off)
    const knightCollarGeo = new THREE.TorusGeometry(0.61, 0.095, 24, 64);
    disposableGeometries.push(knightCollarGeo);
    const knightCollar = new THREE.Mesh(knightCollarGeo, mat);
    knightCollar.rotation.x = Math.PI / 2;
    knightCollar.position.y = 0.02;
    knightCollar.castShadow = true;
    tops.knight.add(knightCollar);

    addTopMesh(tops.knight, createStauntonKnightBust(), 0.08, -0.04);

    const earGeo = createKnightEar();
    disposableGeometries.push(earGeo);
    [-1, 1].forEach((zSign) => {
      const ear = new THREE.Mesh(earGeo, mat);
      ear.position.set(-0.14, 1.9, zSign * 0.15);
      ear.rotation.z = -0.14;
      ear.castShadow = true;
      tops.knight.add(ear);
    });

    // Queen: flared coronet + 8 orbiting crown points + top finial orb so rotation is unmistakable
    addTopMesh(
      tops.queen,
      new THREE.CylinderGeometry(PR.queen.R1 * 1.5, PR.queen.R1 * 1.05, 0.16, 64),
      0.07
    );
    addTopMesh(
      tops.queen,
      new THREE.CylinderGeometry(PR.queen.R1 * 0.8, PR.queen.R1 * 0.8, 0.12, 48),
      0.22
    );
    const crownPointGeo = new THREE.SphereGeometry(0.07, 16, 12);
    const crownFinialGeo = new THREE.SphereGeometry(0.11, 20, 16);
    disposableGeometries.push(crownPointGeo, crownFinialGeo);
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const orb = new THREE.Mesh(crownPointGeo, mat);
      orb.position.set(
        Math.cos(angle) * (PR.queen.R1 * 1.24),
        0.19,
        Math.sin(angle) * (PR.queen.R1 * 1.24)
      );
      orb.castShadow = true;
      tops.queen.add(orb);
    }
    const queenFinial = new THREE.Mesh(crownFinialGeo, mat);
    queenFinial.position.set(0, 0.35, 0);
    queenFinial.castShadow = true;
    tops.queen.add(queenFinial);

    ORDER.forEach((kind) => piece.add(tops[kind]));

    const flashGeo = new THREE.TorusGeometry(1.1, 0.04, 12, 80);
    disposableGeometries.push(flashGeo);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xff5a1f,
      transparent: true,
      opacity: 0,
    });
    const flash = new THREE.Mesh(flashGeo, flashMat);
    flash.rotation.x = Math.PI / 2;
    flash.position.y = 0.14;
    scene.add(flash);

    const setBody = (profile: PieceProfile) => {
      const old = body.geometry;
      body.geometry = new THREE.LatheGeometry(buildProfilePoints(profile), 64);
      old.dispose();
    };

    let live: PieceProfile = { ...PR.pawn };
    let cur: PieceKind = 'pawn';
    let shownName: PieceKind = 'pawn';
    let A: PieceProfile = live;
    let B: PieceProfile = live;
    let outKind: PieceKind = 'pawn';
    let incKind: PieceKind = 'pawn';
    let m = 1;
    let startTime = 0;
    let spin = 0;
    let reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    const showTops = () => {
      ORDER.forEach((kind) => {
        const s =
          kind === outKind && m < 1
            ? Math.max(0.0001, 1 - Math.min(1, m / 0.5))
            : kind === incKind
              ? m < 1
                ? Math.max(0.0001, Math.min(1, (m - 0.5) / 0.5))
                : 1
              : 0.0001;
        tops[kind].scale.setScalar(s);
        tops[kind].visible = s > 0.01;
        tops[kind].position.y = BASE_Y + live.H;
      });
    };

    setBody(live);
    showTops();

    // Theme: dark mode = warm white piece, light mode = soft black piece
    const root = document.documentElement;
    const targetColor = new THREE.Color();
    let rimTarget = 2.4;

    const syncTheme = (snap: boolean) => {
      const isDark = root.dataset.theme !== 'light';
      targetColor.set(isDark ? 0xf4f0ea : 0x1c1a18);
      rimTarget = isDark ? 2.4 : 0.7;
      if (snap) {
        mat.color.copy(targetColor);
        rim.intensity = rimTarget;
      }
    };

    syncTheme(true);
    const themeObserver = new MutationObserver(() => syncTheme(false));
    themeObserver.observe(root, { attributes: true, attributeFilter: ['data-theme'] });

    const promote = () => {
      if (m < 1) return;
      const next = ORDER[(ORDER.indexOf(cur) + 1) % ORDER.length];
      A = { ...live };
      B = PR[next];
      outKind = cur;
      incKind = next;
      cur = next;
      m = 0;
      startTime = performance.now();
    };

    // Gestures: slow drag = rotate, fast flick or P key = promote
    let yaw = 0.5;
    let vel = 0;
    let dragging = false;
    let lastX = 0;
    let idleAt = performance.now();
    let raf = 0;
    let isIntersecting = true;
    let samples: Array<{ x: number; y: number; t: number }> = [];

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      vel = 0;
      samples = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
      cv.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      yaw += dx * 0.012;
      vel = dx * 0.012;
      const now = performance.now();
      samples.push({ x: e.clientX, y: e.clientY, t: now });
      while (samples.length > 2 && now - samples[0].t > 120) {
        samples.shift();
      }
    };

    const onPointerUp = () => {
      dragging = false;
      idleAt = performance.now();
      const first = samples[0];
      const last = samples[samples.length - 1];
      if (first && last && last !== first) {
        const dt = Math.max(1, last.t - first.t);
        const dist = Math.hypot(last.x - first.x, last.y - first.y);
        if (dist / dt > 1.6 && dist > 70) {
          vel = 0;
          promote();
        }
      }
    };

    const onPointerCancel = () => {
      dragging = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      idleAt = performance.now();
      if (e.key === 'ArrowLeft') yaw -= 0.18;
      else if (e.key === 'ArrowRight') yaw += 0.18;
      else if (e.key === 'p' || e.key === 'P') promote();
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(raf);
      setWebglSupported(false);
    };

    cv.addEventListener('pointerdown', onPointerDown);
    cv.addEventListener('pointermove', onPointerMove);
    cv.addEventListener('pointerup', onPointerUp);
    cv.addEventListener('pointercancel', onPointerCancel);
    cv.addEventListener('keydown', onKeyDown);
    cv.addEventListener('webglcontextlost', onContextLost, false);

    const updateSize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight || w;
      if (w <= 0 || h <= 0) return;
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    };

    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(el);
    updateSize();

    const renderFrame = () => {
      raf = requestAnimationFrame(renderFrame);
      const now = performance.now();

      if (m < 1) {
        m = Math.min(1, (now - startTime) / (reduce ? 1 : MORPH_DURATION_MS));
        const eased = m < 0.5 ? 4 * m * m * m : 1 - Math.pow(-2 * m + 2, 3) / 2;
        live = lerpProfile(A, B, eased);
        setBody(live);
        spin = reduce ? 0 : eased * Math.PI * 2;
        piece.scale.y = 1 + 0.07 * Math.sin(m * Math.PI);

        const u = Math.max(0, (m - 0.4) / 0.6);
        flash.scale.setScalar(1 + u * 1.6);
        flashMat.opacity = m < 1 && m > 0.4 ? (1 - u) * 0.9 : 0;

        if (m >= 0.5 && shownName !== cur) {
          shownName = cur;
          setPieceName(cur);
          setHintText(HINT_MAP[cur] ?? HINT_DEFAULT);
        }
        if (m >= 1) {
          spin = 0;
          piece.scale.y = 1;
          flashMat.opacity = 0;
        }
      }

      showTops();

      if (!dragging) {
        vel *= 0.94;
        yaw += vel;
        if (!reduce && now - idleAt < 12000) {
          yaw += 0.004;
        }
      }

      piece.rotation.y = yaw + spin;
      mat.color.lerp(targetColor, 0.1);
      rim.intensity += (rimTarget - rim.intensity) * 0.1;

      const totalH = live.H + live.T;
      const targetY = (BASE_Y + totalH + 0.3) / 2;
      cam.position.set(0, targetY + 0.7, 6 + totalH * 1.45);
      cam.lookAt(0, targetY, 0);

      renderer.render(scene, cam);
    };

    const syncLoop = () => {
      cancelAnimationFrame(raf);
      if (isIntersecting && !document.hidden) {
        renderFrame();
      }
    };

    const intersectionObserver = new IntersectionObserver(([entry]) => {
      isIntersecting = Boolean(entry?.isIntersecting);
      syncLoop();
    });
    intersectionObserver.observe(el);

    const onVisibilityChange = () => syncLoop();
    document.addEventListener('visibilitychange', onVisibilityChange);

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onMotionChange = (e: MediaQueryListEvent) => {
      reduce = e.matches;
    };
    mq?.addEventListener('change', onMotionChange);

    syncLoop();

    return () => {
      cancelAnimationFrame(raf);
      themeObserver.disconnect();
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      mq?.removeEventListener('change', onMotionChange);

      cv.removeEventListener('pointerdown', onPointerDown);
      cv.removeEventListener('pointermove', onPointerMove);
      cv.removeEventListener('pointerup', onPointerUp);
      cv.removeEventListener('pointercancel', onPointerCancel);
      cv.removeEventListener('keydown', onKeyDown);
      cv.removeEventListener('webglcontextlost', onContextLost);

      body.geometry.dispose();
      disposableGeometries.forEach((g) => g.dispose());
      mat.dispose();
      ringMat.dispose();
      floorMat.dispose();
      flashMat.dispose();
      renderer.dispose();
      el.innerHTML = '';
    };
  }, [webglSupported]);

  if (!webglSupported) {
    return (
      <div
        className="queen-stage"
        role="img"
        aria-label="Interactive 3D chess piece. Drag to rotate"
      >
        <QueenFallbackSvg className="queen-fallback-svg" />
      </div>
    );
  }

  return (
    <div className="queen-promo-wrap">
      <div className="queen-headline">Every queen started as a pawn.</div>
      <div ref={hostRef} className="queen-canvas-host" />
      <div className="queen-hud">
        <div aria-live="polite" className="queen-hud-text">
          <strong>{capitalize(pieceName)}</strong>
          <span>{hintText}</span>
        </div>
      </div>
    </div>
  );
}
