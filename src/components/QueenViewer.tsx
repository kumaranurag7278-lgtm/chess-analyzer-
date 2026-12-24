import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { QueenFallbackSvg } from './QueenFallbackSvg';

function checkWebGLAvailable(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}

function getInitialReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const CROWN_BALL_COUNT = 8;
const CROWN_RADIUS = 0.37;
const CROWN_Y = 1.24;

function QueenMesh() {
  const latheGeometry = useMemo(() => {
    // Sleek minimalist Staunton queen profile (slender waist, crisp collar, clean coronet)
    const profile: THREE.Vector2[] = [
      // Flat bottom + crisp stepped pedestal
      new THREE.Vector2(0.0, -1.45),
      new THREE.Vector2(0.60, -1.45),
      new THREE.Vector2(0.62, -1.36),
      new THREE.Vector2(0.58, -1.26),
      new THREE.Vector2(0.50, -1.21),
      new THREE.Vector2(0.52, -1.15),
      new THREE.Vector2(0.42, -1.07),
      // Slender concave stem
      new THREE.Vector2(0.28, -0.78),
      new THREE.Vector2(0.20, -0.35),
      new THREE.Vector2(0.17, 0.10),
      new THREE.Vector2(0.18, 0.42),
      // Clean single architectural collar
      new THREE.Vector2(0.32, 0.48),
      new THREE.Vector2(0.34, 0.53),
      new THREE.Vector2(0.31, 0.58),
      new THREE.Vector2(0.20, 0.62),
      // Flared coronet head
      new THREE.Vector2(0.24, 0.84),
      new THREE.Vector2(0.35, 1.07),
      new THREE.Vector2(0.41, 1.19),
      new THREE.Vector2(0.34, 1.20),
      // Inner recessed crown dome
      new THREE.Vector2(0.23, 1.13),
      new THREE.Vector2(0.13, 1.19),
      new THREE.Vector2(0.0, 1.22),
    ];
    return new THREE.LatheGeometry(profile, 72);
  }, []);

  useEffect(() => {
    return () => {
      latheGeometry.dispose();
    };
  }, [latheGeometry]);

  const crownPositions = useMemo(() => {
    return Array.from({ length: CROWN_BALL_COUNT }, (_, idx) => {
      const angle = (idx / CROWN_BALL_COUNT) * Math.PI * 2;
      return [
        Math.cos(angle) * CROWN_RADIUS,
        CROWN_Y,
        Math.sin(angle) * CROWN_RADIUS,
      ] as [number, number, number];
    });
  }, []);

  return (
    <group position={[0, 0.04, 0]}>
      <mesh geometry={latheGeometry} castShadow receiveShadow>
        <meshPhysicalMaterial
          color="#FF5A1F"
          metalness={0.3}
          roughness={0.35}
          clearcoat={0.6}
          clearcoatRoughness={0.18}
        />
      </mesh>

      {crownPositions.map((pos, idx) => (
        <mesh key={idx} position={pos} castShadow>
          <sphereGeometry args={[0.052, 24, 24]} />
          <meshPhysicalMaterial
            color="#FF5A1F"
            metalness={0.3}
            roughness={0.35}
            clearcoat={0.6}
            clearcoatRoughness={0.18}
          />
        </mesh>
      ))}

      <mesh position={[0, 1.32, 0]} castShadow>
        <sphereGeometry args={[0.092, 32, 32]} />
        <meshPhysicalMaterial
          color="#FF5A1F"
          metalness={0.3}
          roughness={0.35}
          clearcoat={0.6}
          clearcoatRoughness={0.18}
        />
      </mesh>
    </group>
  );
}

export default function QueenViewer() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglSupported, setWebglSupported] = useState<boolean>(() => checkWebGLAvailable());
  const [isVisible, setIsVisible] = useState<boolean>(true);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(
    getInitialReducedMotion
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsVisible(entry.isIntersecting);
        }
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const frameloop = !isVisible ? 'never' : prefersReducedMotion ? 'demand' : 'always';

  return (
    <div
      ref={containerRef}
      className="queen-stage"
      role="img"
      aria-label="Interactive 3D chess queen. Drag to rotate"
    >
      {webglSupported ? (
        <Canvas
          dpr={[1, 2]}
          frameloop={frameloop}
          camera={{ position: [0, 0.95, 5.4], fov: 32 }}
          gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
          style={{ width: '100%', height: '100%', background: 'transparent' }}
          onCreated={({ gl }) => {
            const canvasEl = gl.domElement;
            const handleLost = (e: Event) => {
              e.preventDefault();
              setWebglSupported(false);
            };
            canvasEl.addEventListener('webglcontextlost', handleLost, false);
          }}
        >
          <ambientLight intensity={0.42} />
          <directionalLight position={[3.5, 5.5, 4.5]} intensity={1.55} color="#fff7f0" />
          <directionalLight position={[-4, 2, 2.5]} intensity={0.5} color="#dce8ff" />
          <directionalLight position={[-3.5, 3, -4]} intensity={2.0} color="#FF5A1F" />

          <Environment resolution={128}>
            <Lightformer
              form="rect"
              intensity={2.4}
              color="#fff6ec"
              position={[3.2, 3.5, 3.5]}
              scale={[1.4, 5, 1]}
              target={[0, 0, 0]}
            />
            <Lightformer
              form="rect"
              intensity={1.6}
              color="#FF5A1F"
              position={[-3.8, 1.5, -3]}
              scale={[2.5, 4, 1]}
              target={[0, 0, 0]}
            />
            <Lightformer
              form="ring"
              intensity={0.75}
              color="#e4ecf8"
              position={[0, 4.5, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              scale={[3.2, 3.2, 1]}
            />
          </Environment>

          <QueenMesh />

          <ContactShadows
            position={[0, -1.42, 0]}
            opacity={0.38}
            scale={3.6}
            blur={2.5}
            far={3.0}
          />

          <OrbitControls
            target={[0, -0.04, 0]}
            enableZoom={false}
            enablePan={false}
            enableDamping
            dampingFactor={0.05}
            autoRotate={!prefersReducedMotion}
            autoRotateSpeed={1.0}
            minPolarAngle={Math.PI / 3}
            maxPolarAngle={(5 * Math.PI) / 9}
          />
        </Canvas>
      ) : (
        <QueenFallbackSvg className="queen-fallback-svg" />
      )}
    </div>
  );
}
