import { useEffect, useRef } from 'react';
import * as THREE from 'three';

/* Neon WebGL backdrop: drifting particle constellation + shader wave grid.
   - GPU vertex animation (no per-frame CPU geometry writes)
   - DPR capped at 1.5, pauses on hidden tab, respects reduced motion
   - Falls back silently to the CSS gradient if WebGL is unavailable
   - `light` variant: normal blending + muted deep-green + low opacity so it
     stays a faint, professional backdrop on the light theme (no neon washout) */
export default function WebGLBackground({ intensity = 1, light = false }: { intensity?: number; light?: boolean }) {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      return; // CSS gradient fallback remains
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.domElement.style.display = 'block';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(light ? 0xF3F7F1 : 0x000000, light ? 0.0024 : 0.0016);
    const camera = new THREE.PerspectiveCamera(62, mount.clientWidth / mount.clientHeight, 0.1, 400);
    camera.position.set(0, 6, 46);

    /* ── particle constellation ── */
    const COUNT = Math.floor(420 * intensity);
    const positions = new Float32Array(COUNT * 3);
    const seeds = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 130;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 70;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 90;
      seeds[i] = Math.random() * Math.PI * 2;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    pGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    const pMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: light ? THREE.NormalBlending : THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(light ? '#1B5E20' : '#7FFF00') }, uColor2: { value: new THREE.Color(light ? '#2E7D32' : '#DFFF00') } },
      vertexShader: `
        attribute float aSeed;
        uniform float uTime;
        varying float vGlow;
        void main() {
          vec3 p = position;
          p.x += sin(uTime * 0.12 + aSeed) * 3.0;
          p.y += cos(uTime * 0.16 + aSeed * 1.7) * 2.4;
          p.z += sin(uTime * 0.10 + aSeed * 0.6) * 2.0;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float tw = 0.55 + 0.45 * sin(uTime * 1.4 + aSeed * 5.0);
          vGlow = tw;
          gl_PointSize = (2.2 + tw * 2.6) * (140.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uColor; uniform vec3 uColor2;
        varying float vGlow;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          float a = smoothstep(0.5, 0.0, d);
          vec3 col = mix(uColor, uColor2, vGlow * 0.5);
          gl_FragColor = vec4(col, a * vGlow * ${light ? '0.4' : '0.85'});
        }`,
    });
    const points = new THREE.Points(pGeo, pMat);
    scene.add(points);

    /* ── flowing wireframe grid (shader-displaced plane) ── */
    const gridGeo = new THREE.PlaneGeometry(220, 130, 90, 56);
    const gridMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      wireframe: true,
      blending: light ? THREE.NormalBlending : THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#1B5E20') }, uHi: { value: new THREE.Color(light ? '#2E7D32' : '#7FFF00') } },
      vertexShader: `
        uniform float uTime;
        varying float vH;
        void main() {
          vec3 p = position;
          float w = sin(p.x * 0.10 + uTime * 0.55) * cos(p.y * 0.08 + uTime * 0.38);
          float w2 = sin(p.x * 0.045 - uTime * 0.22) * 1.6;
          p.z += w * 3.4 + w2;
          vH = 0.5 + 0.5 * w;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uColor; uniform vec3 uHi;
        varying float vH;
        void main() {
          vec3 col = mix(uColor, uHi, pow(vH, 3.0) * 0.7);
          gl_FragColor = vec4(col, ${light ? '0.07 + vH * 0.06' : '0.16 + vH * 0.10'});
        }`,
    });
    const grid = new THREE.Mesh(gridGeo, gridMat);
    grid.rotation.x = -Math.PI / 2.25;
    grid.position.set(0, -20, -18);
    scene.add(grid);

    /* ── interaction + loop ── */
    const mouse = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => {
      mouse.x = (e.clientX / window.innerWidth - 0.5) * 2;
      mouse.y = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener('pointermove', onMove, { passive: true });

    const clock = new THREE.Clock();
    let raf = 0;
    let running = true;
    const animate = () => {
      if (!running) return;
      const t = clock.getElapsedTime();
      pMat.uniforms.uTime.value = t;
      gridMat.uniforms.uTime.value = t;
      points.rotation.y = t * 0.014;
      camera.position.x += (mouse.x * 5 - camera.position.x) * 0.03;
      camera.position.y += (6 - mouse.y * 3 - camera.position.y) * 0.03;
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(animate);
    };

    const onVis = () => {
      if (document.hidden) { running = false; cancelAnimationFrame(raf); }
      else if (!reduceMotion) { running = true; clock.start(); animate(); }
    };
    document.addEventListener('visibilitychange', onVis);

    const onResize = () => {
      const w = mount.clientWidth, h = mount.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    if (reduceMotion) {
      renderer.render(scene, camera); // single static frame
    } else {
      animate();
    }

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVis);
      pGeo.dispose(); pMat.dispose(); gridGeo.dispose(); gridMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === mount) mount.removeChild(renderer.domElement);
    };
  }, [intensity, light]);

  return <div ref={mountRef} className="webgl-bg" aria-hidden="true" />;
}
