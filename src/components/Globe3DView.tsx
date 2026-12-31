import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { ExternalLink, Globe, MapPin, Pause, Play, RotateCcw } from 'lucide-react';
import {
  CATEGORY_MAP,
  DISTANCE_MAP,
  type AppSettings,
  type PlaceRecord,
} from '../types';
import { buildGoogleMapsUrl } from '../lib/geocode';

interface Globe3DViewProps {
  places: PlaceRecord[];
  settings: AppSettings;
  isDark: boolean;
  onOpenPlace: (place: PlaceRecord) => void;
}

const GLOBE_RADIUS = 1.65;

function latLngToVec3(lat: number, lng: number, radius = GLOBE_RADIUS): THREE.Vector3 {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lng + 180) * Math.PI) / 180;
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

/**
 * Interactive Three.js 3D Trip Arcs Globe showing glowing routes from
 * the user's home city (e.g. Bengaluru) to every pinned place & getaway.
 * Uses pure procedural geometry (zero external textures — works 100% offline).
 */
export function Globe3DView({
  places,
  settings,
  isDark,
  onOpenPlace,
}: Globe3DViewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const autoRotateRef = useRef(true);
  const targetRotRef = useRef<{ x: number; y: number } | null>(null);

  const pinned = useMemo(
    () => places.filter((p) => p.lat !== null && p.lng !== null),
    [places]
  );

  // Emphasize unique destinations (spread slightly when inside city so arcs read clearly)
  const selectedPlace = useMemo(
    () => pinned.find((p) => p.id === selectedId) ?? pinned[0] ?? null,
    [pinned, selectedId]
  );

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  // Compute rotation angles to center any lat/lng facing the camera
  const focusLatLng = (lat: number, lng: number) => {
    const v = latLngToVec3(lat, lng, 1);
    const rotY = Math.atan2(v.x, v.z);
    const rotX = -Math.asin(THREE.MathUtils.clamp(v.y, -1, 1));
    targetRotRef.current = { x: rotX * 0.85, y: -rotY };
    setAutoRotate(false);
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 480;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0, 4.9);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const group = new THREE.Group();
    scene.add(group);

    // Orient globe initially so Bengaluru/India faces the viewer!
    const homeVec = latLngToVec3(settings.homeLat, settings.homeLng, 1);
    const initY = -Math.atan2(homeVec.x, homeVec.z);
    const initX = Math.asin(THREE.MathUtils.clamp(homeVec.y, -1, 1)) * 0.82;
    group.rotation.set(initX, initY, 0);

    // Lighting
    const ambient = new THREE.AmbientLight(0xffffff, isDark ? 0.65 : 0.85);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(isDark ? 0xffe4d6 : 0xfff8ee, 1.35);
    keyLight.position.set(5, 4, 6);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(isDark ? 0x5e9e7a : 0xc8553d, 0.55);
    rimLight.position.set(-5, -2, -4);
    scene.add(rimLight);

    // Core sphere
    const sphereGeo = new THREE.SphereGeometry(GLOBE_RADIUS, 48, 48);
    const sphereMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x13172c : 0xeef1ff,
      roughness: isDark ? 0.72 : 0.8,
      metalness: isDark ? 0.25 : 0.08,
    });
    const sphere = new THREE.Mesh(sphereGeo, sphereMat);
    group.add(sphere);

    // Subtle latitude/longitude grid wireframe
    const wireGeo = new THREE.SphereGeometry(GLOBE_RADIUS + 0.008, 28, 18);
    const wireMat = new THREE.MeshBasicMaterial({
      color: isDark ? 0x5b3df5 : 0x8f7eff,
      wireframe: true,
      transparent: true,
      opacity: isDark ? 0.32 : 0.28,
    });
    group.add(new THREE.Mesh(wireGeo, wireMat));

    // Fibonacci dot cloud giving a sleek editorial globe texture
    const dotCount = 1300;
    const dotPositions = new Float32Array(dotCount * 3);
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < dotCount; i++) {
      const y = 1 - (i / (dotCount - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = golden * i;
      dotPositions[i * 3] = Math.cos(theta) * r * (GLOBE_RADIUS + 0.012);
      dotPositions[i * 3 + 1] = y * (GLOBE_RADIUS + 0.012);
      dotPositions[i * 3 + 2] = Math.sin(theta) * r * (GLOBE_RADIUS + 0.012);
    }
    const dotsGeo = new THREE.BufferGeometry();
    dotsGeo.setAttribute('position', new THREE.BufferAttribute(dotPositions, 3));
    const dotsMat = new THREE.PointsMaterial({
      color: isDark ? 0xb8ff3b : 0x5b3df5,
      size: 0.022,
      transparent: true,
      opacity: isDark ? 0.52 : 0.36,
    });
    group.add(new THREE.Points(dotsGeo, dotsMat));

    // Atmospheric Fresnel glow halo
    const haloGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.12, 36, 36);
    const haloMat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        glowColor: { value: new THREE.Color(isDark ? 0x5b3df5 : 0x7c63ff) },
      },
      vertexShader: `
        varying vec3 vNormal;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 glowColor;
        varying vec3 vNormal;
        void main() {
          float intensity = pow(0.62 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.8);
          gl_FragColor = vec4(glowColor, max(0.0, intensity) * 0.55);
        }
      `,
    });
    group.add(new THREE.Mesh(haloGeo, haloMat));

    // Home city beacon (pulsing ring + pin)
    const homePos = latLngToVec3(settings.homeLat, settings.homeLng, GLOBE_RADIUS + 0.025);
    const homeMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 16, 16),
      new THREE.MeshBasicMaterial({ color: isDark ? 0xf5efe6 : 0x1e1b16 })
    );
    homeMarker.position.copy(homePos);
    group.add(homeMarker);

    const pulseRingGeo = new THREE.RingGeometry(0.065, 0.09, 28);
    const pulseRingMat = new THREE.MeshBasicMaterial({
      color: 0xc8553d,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const pulseRing = new THREE.Mesh(pulseRingGeo, pulseRingMat);
    pulseRing.position.copy(homePos);
    pulseRing.lookAt(homePos.clone().multiplyScalar(2));
    group.add(pulseRing);

    // Pins & glowing Bézier trip arcs for every saved place
    const travelers: { curve: THREE.QuadraticBezierCurve3; mesh: THREE.Mesh; speed: number; offset: number }[] = [];

    pinned.forEach((p, idx) => {
      if (p.lat === null || p.lng === null) return;
      const cat = CATEGORY_MAP[p.category];
      const isFar = p.distanceBucket === 'far';
      const isNearby = p.distanceBucket === 'nearby';

      // Exaggerate local/nearby spread subtly on world globe so arcs read beautifully
      const spreadScale = isFar ? 1.0 : isNearby ? 1.65 : 2.2;
      const dLat = (p.lat - settings.homeLat) * spreadScale;
      const dLng = (p.lng - settings.homeLng) * spreadScale;
      const dispLat = isFar ? p.lat : settings.homeLat + dLat;
      const dispLng = isFar ? p.lng : settings.homeLng + dLng;

      const destPos = latLngToVec3(dispLat, dispLng, GLOBE_RADIUS + 0.028);
      const pinColor = new THREE.Color(cat.color);
      const pinMesh = new THREE.Mesh(
        new THREE.SphereGeometry(isFar ? 0.046 : 0.036, 14, 14),
        new THREE.MeshBasicMaterial({ color: pinColor })
      );
      pinMesh.position.copy(destPos);
      group.add(pinMesh);

      // Arc height proportional to distance
      const chord = homePos.distanceTo(destPos);
      if (chord > 0.04) {
        const mid = homePos
          .clone()
          .add(destPos)
          .multiplyScalar(0.5)
          .normalize()
          .multiplyScalar(GLOBE_RADIUS + Math.min(0.68, chord * 0.42 + 0.14));
        const curve = new THREE.QuadraticBezierCurve3(homePos, mid, destPos);
        const curvePts = curve.getPoints(36);
        const lineGeo = new THREE.BufferGeometry().setFromPoints(curvePts);
        const lineMat = new THREE.LineBasicMaterial({
          color: pinColor,
          transparent: true,
          opacity: isDark ? 0.72 : 0.65,
        });
        group.add(new THREE.Line(lineGeo, lineMat));

        // Animated traveling spark dot
        const spark = new THREE.Mesh(
          new THREE.SphereGeometry(0.02, 8, 8),
          new THREE.MeshBasicMaterial({ color: isDark ? 0xffffff : cat.color })
        );
        group.add(spark);
        travelers.push({
          curve,
          mesh: spark,
          speed: 0.28 + (idx % 5) * 0.05,
          offset: (idx * 0.19) % 1,
        });
      }
    });

    // Pointer drag orbit + wheel zoom
    let dragging = false;
    let prevX = 0;
    let prevY = 0;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      prevX = e.clientX;
      prevY = e.clientY;
      targetRotRef.current = null;
      renderer.domElement.style.cursor = 'grabbing';
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      prevX = e.clientX;
      prevY = e.clientY;
      group.rotation.y += dx * 0.007;
      group.rotation.x = THREE.MathUtils.clamp(
        group.rotation.x + dy * 0.007,
        -1.25,
        1.25
      );
    };
    const onUp = () => {
      dragging = false;
      renderer.domElement.style.cursor = 'grab';
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camera.position.z = THREE.MathUtils.clamp(
        camera.position.z + e.deltaY * 0.0025,
        2.7,
        6.5
      );
    };

    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    // Resize observer
    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    // Animation loop
    let raf = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      raf = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();

      if (targetRotRef.current) {
        group.rotation.x += (targetRotRef.current.x - group.rotation.x) * 0.08;
        group.rotation.y += (targetRotRef.current.y - group.rotation.y) * 0.08;
      } else if (autoRotateRef.current && !dragging) {
        group.rotation.y += 0.0018;
      }

      // Pulse home beacon
      const s = 1 + Math.sin(t * 3.2) * 0.42;
      pulseRing.scale.set(s, s, 1);
      pulseRingMat.opacity = 0.85 - Math.sin(t * 3.2) * 0.35;

      // Move arc sparks
      for (const tr of travelers) {
        const u = (t * tr.speed + tr.offset) % 1;
        tr.mesh.position.copy(tr.curve.getPointAt(u));
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.dispose();
    };
  }, [pinned, settings.homeLat, settings.homeLng, isDark]);

  return (
    <div className="relative overflow-hidden rounded-3xl border border-[#E8E0D3] shadow-sm">
      <div
        className={`relative h-[62vh] min-h-[440px] w-full ${
          isDark
            ? 'bg-[radial-gradient(circle_at_50%_45%,#1d174a_0%,#0c0f1d_65%,#070910_100%)]'
            : 'bg-[radial-gradient(circle_at_50%_45%,#ffffff_0%,#eaedff_62%,#d7dcff_100%)]'
        }`}
      >
        {/* Three.js canvas host */}
        <div ref={mountRef} className="h-full w-full" />

        {/* Top-left floating glass badge */}
        <div className="pointer-events-none absolute left-4 top-4 rounded-2xl border border-white/20 bg-white/75 px-3.5 py-2 shadow-sm backdrop-blur-md dark:bg-[#1a1714]/75">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#1E1B16]">
            <Globe className="h-3.5 w-3.5 text-[#C8553D]" />
            3D Trip Arcs from {settings.homeCity}
          </div>
          <p className="text-[11px] text-[#6B6358]">
            Drag to orbit · Scroll to zoom · {pinned.length} pinned spot{pinned.length === 1 ? '' : 's'}
          </p>
        </div>

        {/* Top-right controls */}
        <div className="absolute right-4 top-4 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAutoRotate((a) => !a)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/80 text-[#1E1B16] shadow-sm backdrop-blur-md transition hover:scale-105 dark:bg-[#1a1714]/80"
            title={autoRotate ? 'Pause rotation' : 'Resume rotation'}
          >
            {autoRotate ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => focusLatLng(settings.homeLat, settings.homeLng)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/80 text-[#1E1B16] shadow-sm backdrop-blur-md transition hover:scale-105 dark:bg-[#1a1714]/80"
            title="Reset to home city"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>

        {/* Bottom floating destination picker & focus card */}
        {pinned.length > 0 && (
          <div className="absolute inset-x-4 bottom-4 flex flex-col gap-2.5 sm:flex-row sm:items-end sm:justify-between">
            <div className="no-scrollbar flex max-w-full gap-1.5 overflow-x-auto pb-0.5 sm:max-w-[60%]">
              {pinned.slice(0, 10).map((p) => {
                const cat = CATEGORY_MAP[p.category];
                const active = selectedPlace?.id === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(p.id);
                      if (p.lat !== null && p.lng !== null) focusLatLng(p.lat, p.lng);
                    }}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-[11.5px] font-semibold shadow-sm backdrop-blur-md transition ${
                      active
                        ? 'border-transparent bg-[#C8553D] text-white'
                        : 'border-white/25 bg-white/80 text-[#1E1B16] hover:bg-white dark:bg-[#1a1714]/80'
                    }`}
                  >
                    <span>{cat.emoji}</span>
                    <span className="max-w-[120px] truncate">{p.placeName}</span>
                  </button>
                );
              })}
            </div>

            {selectedPlace && (
              <div className="flex items-center gap-3 rounded-2xl border border-white/25 bg-white/88 p-3 shadow-lg backdrop-blur-md dark:bg-[#1a1714]/90 sm:max-w-xs">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xl"
                  style={{ backgroundColor: CATEGORY_MAP[selectedPlace.category].softBg }}
                >
                  {CATEGORY_MAP[selectedPlace.category].emoji}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-display truncate text-sm font-semibold text-[#1E1B16]">
                    {selectedPlace.placeName}
                  </div>
                  <div className="flex items-center gap-1 truncate text-[11px] text-[#6B6358]">
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span>
                      {selectedPlace.area || selectedPlace.city} ·{' '}
                      {DISTANCE_MAP[selectedPlace.distanceBucket].shortLabel}
                    </span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col gap-1">
                  <button
                    type="button"
                    onClick={() => onOpenPlace(selectedPlace)}
                    className="rounded-lg bg-[#1E1B16] px-2.5 py-1 text-[10.5px] font-semibold text-white"
                  >
                    Details
                  </button>
                  <a
                    href={buildGoogleMapsUrl(selectedPlace)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-0.5 rounded-lg bg-[#F9EAE5] px-2.5 py-1 text-[10.5px] font-semibold text-[#C8553D]"
                  >
                    Maps <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default Globe3DView;
