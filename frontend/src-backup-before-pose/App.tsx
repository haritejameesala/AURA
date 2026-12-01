
import React, { useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin } from "@pixiv/three-vrm";
import * as THREE from "three";

import { MotionEngine } from "./engine/MotionEngine";
import "./App.css";

type VRMType = any;

type EyeTarget = {
  x: number;
  y: number;
};

function VRMAvatar({
  vrmRef,
  engineRef,
  eyeTarget,
}: {
  vrmRef: React.MutableRefObject<VRMType>;
  engineRef: React.MutableRefObject<MotionEngine | null>;
  eyeTarget: React.MutableRefObject<EyeTarget>;
}) {
  const { scene } = useThree();

  const localVrmRef = useRef<VRMType>(null);

  const leftEyeRef = useRef<THREE.Object3D | null>(null);
  const rightEyeRef = useRef<THREE.Object3D | null>(null);

  const leftEyeBase = useRef<THREE.Euler | null>(null);
  const rightEyeBase = useRef<THREE.Euler | null>(null);

  const blinkTimer = useRef(0);
  const blinkDuration = useRef(0);
  const blinkActive = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let loadedScene: THREE.Group | null = null;

    const loader = new GLTFLoader();

    loader.register(
      (parser) => new VRMLoaderPlugin(parser)
    );

    loader.load(
      "/models/test-avatar.vrm",

      (gltf) => {
        if (cancelled) return;

        const vrm = gltf.userData.vrm;

        if (!vrm) {
          console.error("VRM metadata not found.");
          return;
        }

        localVrmRef.current = vrm;
        vrmRef.current = vrm;
        loadedScene = vrm.scene;

        const leftEye =
          vrm.humanoid.getNormalizedBoneNode("leftEye");

        const rightEye =
          vrm.humanoid.getNormalizedBoneNode("rightEye");

        leftEyeRef.current = leftEye ?? null;
        rightEyeRef.current = rightEye ?? null;

        if (leftEye) {
          leftEyeBase.current = leftEye.rotation.clone();
        }

        if (rightEye) {
          rightEyeBase.current = rightEye.rotation.clone();
        }

        // Create AURA's motion controller.
        engineRef.current = new MotionEngine(vrm);

        const box = new THREE.Box3().setFromObject(vrm.scene);
        const height = box.max.y - box.min.y;

        if (height > 0) {
          vrm.scene.scale.setScalar(1.8 / height);
        }

        const updatedBox = new THREE.Box3().setFromObject(vrm.scene);
        vrm.scene.position.y -= updatedBox.min.y + 1.1;

        vrm.scene.traverse((object: any) => {
          object.frustumCulled = false;
        });

        scene.add(vrm.scene);

        console.log("AURA intelligent avatar loaded.");
      },

      undefined,

      (error) => {
        console.error("VRM loading failed:", error);
      }
    );

    return () => {
      cancelled = true;

      engineRef.current?.stop();
      engineRef.current = null;

      if (loadedScene) {
        scene.remove(loadedScene);
      }

      localVrmRef.current = null;
      vrmRef.current = null;

      leftEyeRef.current = null;
      rightEyeRef.current = null;

      leftEyeBase.current = null;
      rightEyeBase.current = null;
    };
  }, [scene, vrmRef, engineRef]);

  useFrame((_, delta) => {
    const vrm = localVrmRef.current;

    if (!vrm) return;

    // Procedural body and head animation.
    engineRef.current?.update(delta);

    // Eye movement.
    const target = eyeTarget.current;

    if (leftEyeRef.current && leftEyeBase.current) {
      const eye = leftEyeRef.current;
      const base = leftEyeBase.current;

      eye.rotation.x = THREE.MathUtils.damp(
        eye.rotation.x,
        base.x + target.x,
        12,
        delta
      );

      eye.rotation.y = THREE.MathUtils.damp(
        eye.rotation.y,
        base.y + target.y,
        12,
        delta
      );
    }

    if (rightEyeRef.current && rightEyeBase.current) {
      const eye = rightEyeRef.current;
      const base = rightEyeBase.current;

      eye.rotation.x = THREE.MathUtils.damp(
        eye.rotation.x,
        base.x + target.x,
        12,
        delta
      );

      eye.rotation.y = THREE.MathUtils.damp(
        eye.rotation.y,
        base.y + target.y,
        12,
        delta
      );
    }

    // Automatic blinking.
    const manager = vrm.expressionManager;

    blinkTimer.current += delta;

    if (
      !blinkActive.current &&
      blinkTimer.current > 3.5 + Math.random() * 2
    ) {
      blinkActive.current = true;
      blinkDuration.current = 0;
      blinkTimer.current = 0;
    }

    if (blinkActive.current) {
      blinkDuration.current += delta;

      const progress = blinkDuration.current / 0.16;
      const weight = Math.sin(Math.min(progress, 1) * Math.PI);

      manager.setValue("blink", weight);

      if (progress >= 1) {
        blinkActive.current = false;
        manager.setValue("blink", 0);
      }
    }

    vrm.update(delta);
  });

  return null;
}

function Studio({
  vrmRef,
  engineRef,
  eyeTarget,
}: {
  vrmRef: React.MutableRefObject<VRMType>;
  engineRef: React.MutableRefObject<MotionEngine | null>;
  eyeTarget: React.MutableRefObject<EyeTarget>;
}) {
  return (
    <>
      <color attach="background" args={["#10131d"]} />

      <ambientLight intensity={1.2} />

      <directionalLight
        position={[4, 7, 5]}
        intensity={2}
        castShadow
      />

      <pointLight
        position={[-4, 3, -3]}
        intensity={30}
        color="#718cff"
      />

      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -1.1, 0]}
        receiveShadow
      >
        <planeGeometry args={[30, 30]} />
        <meshStandardMaterial
          color="#252a38"
          roughness={0.8}
        />
      </mesh>

      <VRMAvatar
        vrmRef={vrmRef}
        engineRef={engineRef}
        eyeTarget={eyeTarget}
      />

      <OrbitControls
        enablePan={false}
        minDistance={2}
        maxDistance={9}
        target={[0, 0.3, 0]}
      />
    </>
  );
}

function App() {
  const vrmRef = useRef<VRMType>(null);

  const engineRef = useRef<MotionEngine | null>(null);

  const eyeTarget = useRef<EyeTarget>({
    x: 0,
    y: 0,
  });

  const [activeExpression, setActiveExpression] =
    useState("neutral");

  const [activeEyeDirection, setActiveEyeDirection] =
    useState("Center");

  const [activeMotion, setActiveMotion] =
    useState("Idle");

  const [avatarReady, setAvatarReady] =
    useState(false);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const engine = engineRef.current;

      if (engine && !avatarReady) {
        setAvatarReady(true);
      }

      if (engine) {
        setActiveMotion(engine.status);
      }
    }, 200);

    return () => window.clearInterval(interval);
  }, [avatarReady]);

  function setExpression(name: string) {
    const manager = vrmRef.current?.expressionManager;

    if (!manager) return;

    const expressions = [
      "neutral",
      "happy",
      "angry",
      "sad",
      "surprised",
      "relaxed",
    ];

    expressions.forEach((expression) => {
      manager.setValue(expression, 0);
    });

    manager.setValue(name, 1);
    setActiveExpression(name);
  }

  function setEyeDirection(direction: string) {
    const directions: Record<string, EyeTarget> = {
      Center: { x: 0, y: 0 },
      Left: { x: 0, y: 0.25 },
      Right: { x: 0, y: -0.25 },
      Up: { x: -0.15, y: 0 },
      Down: { x: 0.15, y: 0 },
    };

    eyeTarget.current = directions[direction];
    setActiveEyeDirection(direction);
  }

  function playMotion(name: string) {
    if (!engineRef.current) return;

    engineRef.current.play(name);
    setActiveMotion(engineRef.current.status);
  }

  function playGreeting() {
    if (!engineRef.current) return;

    setExpression("happy");

    engineRef.current.playSequence([
      "wave",
      "nod",
    ]);

    setActiveMotion("Greeting");
  }

  function playCelebration() {
    if (!engineRef.current) return;

    setExpression("happy");

    engineRef.current.playSequence([
      "celebrate",
      "dance",
    ]);

    setActiveMotion("Celebrating");
  }

  function stopMotion() {
    engineRef.current?.stop();
    setActiveMotion("Idle");
  }

  return (
    <main className="aura-app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">✦</span>
          <span>AURA</span>
        </div>

        <div className="status">
          <span className="status-dot" />
          {avatarReady ? "COMPANION ONLINE" : "LOADING AVATAR"}
        </div>

        <button className="settings-button">
          Settings
        </button>
      </header>

      <section className="studio">
        <Canvas
          shadows
          camera={{ position: [0, 1.2, 4], fov: 40 }}
        >
          <Studio
            vrmRef={vrmRef}
            engineRef={engineRef}
            eyeTarget={eyeTarget}
          />
        </Canvas>

        <div className="welcome">
          <p className="eyebrow">
            YOUR PERSONAL AI COMPANION
          </p>
          <h1>AURA</h1>
          <p>Your world. Your companion. Your connection.</p>
        </div>

        <div className="avatar-label">
          <span className="status-dot" />
          {avatarReady ? "Avatar ready" : "Loading..."}
        </div>

        <div className="control-dock">
          <section className="control-section">
            <div className="section-title">
              <span>01</span> MOTION ENGINE
            </div>

            <div className="motion-status">
              <span className="status-dot" />
              {activeMotion.replace(/([A-Z])/g, " $1")}
            </div>

            <div className="motion-grid">
              <button onClick={playGreeting}>
                <span>👋</span>
                Greeting
              </button>

              <button onClick={() => playMotion("wave")}>
                <span>✋</span>
                Wave
              </button>

              <button onClick={() => playMotion("raiseLeft")}>
                <span>↖</span>
                Left hand
              </button>

              <button onClick={() => playMotion("raiseRight")}>
                <span>↗</span>
                Right hand
              </button>

              <button onClick={() => playMotion("point")}>
                <span>☝</span>
                Point
              </button>

              <button onClick={() => playMotion("nod")}>
                <span>↕</span>
                Nod
              </button>

              <button onClick={() => playMotion("shakeHead")}>
                <span>↔</span>
                Shake head
              </button>

              <button onClick={() => playMotion("stretch")}>
                <span>🙆</span>
                Stretch
              </button>

              <button onClick={playCelebration}>
                <span>🎉</span>
                Celebrate + dance
              </button>

              <button
                className="stop-button"
                onClick={stopMotion}
              >
                <span>■</span>
                STOP
              </button>
            </div>
          </section>

          <section className="control-section">
            <div className="section-title">
              <span>02</span> FACIAL EXPRESSIONS
            </div>

            <div className="small-button-row">
              {[
                "neutral",
                "happy",
                "angry",
                "sad",
                "surprised",
                "relaxed",
              ].map((name) => (
                <button
                  key={name}
                  className={
                    activeExpression === name ? "selected" : ""
                  }
                  onClick={() => setExpression(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          </section>

          <section className="control-section">
            <div className="section-title">
              <span>03</span> EYE DIRECTION
            </div>

            <div className="small-button-row">
              {["Left", "Right", "Up", "Down", "Center"].map(
                (direction) => (
                  <button
                    key={direction}
                    className={
                      activeEyeDirection === direction
                        ? "selected"
                        : ""
                    }
                    onClick={() => setEyeDirection(direction)}
                  >
                    {direction}
                  </button>
                )
              )}
            </div>
          </section>
        </div>
      </section>
    </main>
  );
}

export default App;
