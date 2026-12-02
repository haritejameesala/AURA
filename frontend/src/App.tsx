import React, { useCallback, useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin } from "@pixiv/three-vrm";
import { FilesetResolver, PoseLandmarker, HandLandmarker, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import * as THREE from "three";

import { MotionEngine, type ExternalPose } from "./engine/MotionEngine";
import { BehaviourEngine } from "./engine/BehaviourEngine";
import { BehaviourOrchestrator, type ConversationState, type CompanionEmotion } from "./engine/BehaviourOrchestrator";
import CompanionChat from "./components/CompanionChat";
import MusicReactivePlayer from "./components/MusicReactivePlayer";
import "./App.css";

type VRMType = any;
type EyeTarget = { x: number; y: number };
type FacialExpression = "neutral" | "happy" | "angry" | "sad" | "surprised" | "relaxed";
type ExpressionWeights = Record<FacialExpression, number>;
const EXPRESSION_NAMES: FacialExpression[] = ["neutral", "happy", "angry", "sad", "surprised", "relaxed"];
const EXPRESSION_BY_EMOTION: Record<CompanionEmotion, FacialExpression> = {
  neutral: "neutral", happy: "happy", curious: "surprised", concerned: "sad", sad: "sad", excited: "happy",
};

const POSE_CONNECTIONS: [number, number][] = [
  [11,12],[11,13],[13,15],[12,14],[14,16],
  [11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],
  [15,17],[15,19],[15,21],[16,18],[16,20],[16,22],
];

function pointAngle(a: NormalizedLandmark, b: NormalizedLandmark) {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

function calculateHandRetargetPose(result: any, mirror: boolean): ExternalPose {
  const pose: ExternalPose = {};
  const hands = result?.landmarks ?? [];
  const handedness = result?.handednesses ?? [];
  const jointCurl = (points: Array<{x:number;y:number;z:number}>, a:number, b:number, c:number) => {
    const p = (i:number) => new THREE.Vector3(points[i].x, -points[i].y, points[i].z);
    const first = p(a).sub(p(b)).normalize();
    const second = p(c).sub(p(b)).normalize();
    const interior = Math.acos(THREE.MathUtils.clamp(first.dot(second), -1, 1));
    return THREE.MathUtils.clamp(Math.PI - interior, 0, 1.25);
  };
  hands.forEach((points: Array<{x:number;y:number;z:number}>, index:number) => {
    if (!points || points.length < 21) return;
    const label = handedness[index]?.[0]?.categoryName;
    if (label !== "Left" && label !== "Right") return;
    // MediaPipe handedness assumes mirrored selfie input. Our video element is
    // processed unmirrored, so swap labels for anatomical avatar-side mapping.
    const side = (label === "Left") !== mirror ? "right" : "left";
    const setFinger = (finger:string, ids:[number,number,number,number]) => {
      const [mcp,pip,dip,tip] = ids;
      pose[`${side}${finger}Proximal`] = [jointCurl(points, finger === "Thumb" ? 1 : 0, mcp, pip),0,0];
      if (finger !== "Thumb") {
        pose[`${side}${finger}Intermediate`] = [jointCurl(points,mcp,pip,dip),0,0];
        pose[`${side}${finger}Distal`] = [jointCurl(points,pip,dip,tip),0,0];
      } else {
        pose[`${side}ThumbDistal`] = [jointCurl(points,mcp,pip,dip),0,0];
      }
    };
    setFinger("Thumb",[1,2,3,4]);
    setFinger("Index",[5,6,7,8]);
    setFinger("Middle",[9,10,11,12]);
    setFinger("Ring",[13,14,15,16]);
    setFinger("Little",[17,18,19,20]);
  });
  return pose;
}

function calculateRetargetPose(points: NormalizedLandmark[], mirror: boolean, intelligent: boolean, frameAspect = 16 / 9): ExternalPose {
  const at = (index: number) => points[index];
  const visible = (index: number) => {
    const point = at(index);
    return !!point && (point.visibility ?? 1) > 0.35;
  };
  const pairVisible = (a: number, b: number) => visible(a) && visible(b);
  const pose: ExternalPose = {};
  const intensity = intelligent ? 0.72 : 1;

  // Retarget each limb independently. A missing ankle, ear or opposite wrist
  // must never suppress an otherwise visible shoulder-elbow-wrist chain.
  const leftShoulderIndex = mirror ? 12 : 11;
  const rightShoulderIndex = mirror ? 11 : 12;
  const leftElbowIndex = mirror ? 14 : 13;
  const rightElbowIndex = mirror ? 13 : 14;
  const leftWristIndex = mirror ? 16 : 15;
  const rightWristIndex = mirror ? 15 : 16;

  // MediaPipe x/y are independently normalized. Convert x into the same
  // pixel scale as y before calculating angles, otherwise a 16:9 webcam
  // stretches horizontal motion and produces incorrect avatar joint angles.
  const vector2D = (from: NormalizedLandmark, to: NormalizedLandmark) => new THREE.Vector2(
    (to.x - from.x) * frameAspect,
    -(to.y - from.y),
  );
  const signedAngle = (a: THREE.Vector2, b: THREE.Vector2) =>
    Math.atan2(a.x * b.y - a.y * b.x, a.dot(b));

  // Retarget as a delta from the avatar's neutral T-pose. The previous
  // mapping fed absolute screen angles into a joint offset, so a perfectly
  // horizontal arm produced approximately +/-PI and was clamped near 90°.
  // Left neutral points toward screen-left (PI); right neutral points screen-right (0).
  const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
  if (pairVisible(leftShoulderIndex, leftElbowIndex)) {
    const v = vector2D(at(leftShoulderIndex), at(leftElbowIndex));
    const cameraAngle = Math.atan2(v.y, v.x);
    const deltaFromT = wrapAngle(cameraAngle - Math.PI);
    pose.leftUpperArm = [0, 0, THREE.MathUtils.clamp(deltaFromT, -1.45, 1.45) * intensity];
  }
  if (pairVisible(rightShoulderIndex, rightElbowIndex)) {
    const v = vector2D(at(rightShoulderIndex), at(rightElbowIndex));
    const cameraAngle = Math.atan2(v.y, v.x);
    const deltaFromT = wrapAngle(cameraAngle);
    pose.rightUpperArm = [0, 0, THREE.MathUtils.clamp(deltaFromT, -1.45, 1.45) * intensity];
  }

  // Calculate elbow flexion relative to each upper arm. Preserve the sign
  // convention separately for left/right normalized VRM elbow hinges.
  if (pairVisible(leftShoulderIndex, leftElbowIndex) && pairVisible(leftElbowIndex, leftWristIndex)) {
    const upper = vector2D(at(leftShoulderIndex), at(leftElbowIndex)).normalize();
    const forearm = vector2D(at(leftElbowIndex), at(leftWristIndex)).normalize();
    pose.leftLowerArm = [0, 0, THREE.MathUtils.clamp(signedAngle(upper, forearm), -1.35, 1.35) * intensity];
  }
  if (pairVisible(rightShoulderIndex, rightElbowIndex) && pairVisible(rightElbowIndex, rightWristIndex)) {
    const upper = vector2D(at(rightShoulderIndex), at(rightElbowIndex)).normalize();
    const forearm = vector2D(at(rightElbowIndex), at(rightWristIndex)).normalize();
    pose.rightLowerArm = [0, 0, -THREE.MathUtils.clamp(signedAngle(upper, forearm), -1.35, 1.35) * intensity];
  }

  // Front-camera leg retargeting: upper-leg Z is lateral swing from the
  // neutral downward stance; lower-leg X is knee flexion (0 when straight).
  // Keep these angles deliberately conservative to avoid foot skating and
  // exaggerated hip rotations from 2D depth ambiguity.
  if (pairVisible(23, 25)) {
    const upper = vector2D(at(23), at(25));
    const outwardAngle = Math.atan2(-upper.x, -upper.y);
    pose.leftUpperLeg = [0, 0, THREE.MathUtils.clamp(outwardAngle, -0.42, 0.42) * intensity];
  }
  if (pairVisible(24, 26)) {
    const upper = vector2D(at(24), at(26));
    const outwardAngle = Math.atan2(upper.x, -upper.y);
    pose.rightUpperLeg = [0, 0, -THREE.MathUtils.clamp(outwardAngle, -0.42, 0.42) * intensity];
  }
  if (pairVisible(23, 25) && pairVisible(25, 27)) {
    const thigh = vector2D(at(23), at(25)).normalize();
    const shin = vector2D(at(25), at(27)).normalize();
    const kneeFlex = Math.acos(THREE.MathUtils.clamp(thigh.dot(shin), -1, 1));
    pose.leftLowerLeg = [THREE.MathUtils.clamp(kneeFlex, 0, 1.35) * intensity, 0, 0];
    pose.leftFoot = [-THREE.MathUtils.clamp(kneeFlex * 0.28, 0, 0.35), 0, 0];
  }
  if (pairVisible(24, 26) && pairVisible(26, 28)) {
    const thigh = vector2D(at(24), at(26)).normalize();
    const shin = vector2D(at(26), at(28)).normalize();
    const kneeFlex = Math.acos(THREE.MathUtils.clamp(thigh.dot(shin), -1, 1));
    pose.rightLowerLeg = [THREE.MathUtils.clamp(kneeFlex, 0, 1.35) * intensity, 0, 0];
    pose.rightFoot = [-THREE.MathUtils.clamp(kneeFlex * 0.28, 0, 0.35), 0, 0];
  }

  // Torso needs only both shoulders and hips.
  if ([11, 12, 23, 24].every(visible)) {
    const shoulderMidX = (at(11).x + at(12).x) / 2;
    const hipMidX = (at(23).x + at(24).x) / 2;
    const shoulderMidY = (at(11).y + at(12).y) / 2;
    const hipMidY = (at(23).y + at(24).y) / 2;
    const torsoLean = THREE.MathUtils.clamp((shoulderMidX - hipMidX) * 2.2, -0.45, 0.45);
    const torsoTilt = THREE.MathUtils.clamp((shoulderMidY - hipMidY - 0.12) * 1.2, -0.25, 0.25);
    pose.chest = [torsoTilt, torsoLean * 0.35, 0];
    pose.spine = [torsoTilt * 0.35, torsoLean * 0.2, 0];
    pose.hips = [0, torsoLean * 0.18, 0];
  }

  // Track each leg independently so a cropped foot does not block arm tracking.
  if (pairVisible(23, 25)) {
    const leg = THREE.MathUtils.clamp((pointAngle(at(23), at(25)) + Math.PI / 2) * 0.35, -0.55, 0.55);
    pose.leftUpperLeg = [leg, 0, 0];
  }
  if (pairVisible(24, 26)) {
    const leg = THREE.MathUtils.clamp((pointAngle(at(24), at(26)) + Math.PI / 2) * 0.35, -0.55, 0.55);
    pose.rightUpperLeg = [leg, 0, 0];
  }
  if (pairVisible(7, 8)) {
    const headTilt = THREE.MathUtils.clamp((at(7).y - at(8).y) * 1.5, -0.25, 0.25);
    pose.head = [headTilt, 0, 0];
  }
  return pose;
}
function PoseCamera({
  engineRef,
  onStatus,
  onLandmarks,
  onError,
  mirror,
  intelligent,
  enabled,
}: {
  engineRef: React.MutableRefObject<MotionEngine | null>;
  onStatus: (value: string) => void;
  onLandmarks: (points: NormalizedLandmark[] | null) => void;
  onError: (value: string) => void;
  mirror: boolean;
  intelligent: boolean;
  enabled: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const lastVideoTimeRef = useRef(-1);
  const settingsRef = useRef({ mirror, intelligent });
  settingsRef.current = { mirror, intelligent };

  const drawPose = useCallback((points: NormalizedLandmark[] | null) => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 480;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.clearRect(0, 0, width, height);
    if (!points) return;
    ctx.lineWidth = Math.max(2, width / 320);
    ctx.strokeStyle = "#73e7c0";
    ctx.fillStyle = "#d8fff2";
    for (const [a, b] of POSE_CONNECTIONS) {
      const p1 = points[a], p2 = points[b];
      if (!p1 || !p2 || (p1.visibility ?? 1) < 0.35 || (p2.visibility ?? 1) < 0.35) continue;
      ctx.beginPath();
      ctx.moveTo(p1.x * width, p1.y * height);
      ctx.lineTo(p2.x * width, p2.y * height);
      ctx.stroke();
    }
    for (const index of [11,12,13,14,15,16,23,24,25,26,27,28]) {
      const p = points[index];
      if (!p || (p.visibility ?? 1) < 0.35) continue;
      ctx.beginPath();
      ctx.arc(p.x * width, p.y * height, Math.max(3, width / 150), 0, Math.PI * 2);
      ctx.fill();
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    const start = async () => {
      try {
        onStatus("Requesting camera");
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera access requires HTTPS or localhost and a supported browser.");
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) throw new Error("Camera preview element is unavailable.");
        video.srcObject = stream;
        await video.play();

        onStatus("Loading pose model");
        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm"
        );
        const options = {
          baseOptions: {
            modelAssetPath: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task",
          },
          runningMode: "VIDEO" as const,
          numPoses: 1,
          minPoseDetectionConfidence: 0.55,
          minPosePresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        };
        let landmarker: PoseLandmarker;
        try {
          landmarker = await PoseLandmarker.createFromOptions(vision, {
            ...options,
            baseOptions: { ...options.baseOptions, delegate: "GPU" },
          });
        } catch (gpuError) {
          console.warn("MediaPipe GPU delegate unavailable; using CPU.", gpuError);
          landmarker = await PoseLandmarker.createFromOptions(vision, {
            ...options,
            baseOptions: { ...options.baseOptions, delegate: "CPU" },
          });
        }
        if (cancelled) {
          landmarker.close();
          return;
        }
        landmarkerRef.current = landmarker;
        try {
          handLandmarkerRef.current = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
              delegate: "GPU",
            },
            runningMode: "VIDEO",
            numHands: 2,
            minHandDetectionConfidence: 0.5,
            minHandPresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          });
          console.info("AURA hand tracking enabled (21 landmarks per hand).");
        } catch (handError) {
          console.warn("Hand tracking unavailable; continuing with body pose tracking.", handError);
          handLandmarkerRef.current?.close();
          handLandmarkerRef.current = null;
        }
        onStatus(handLandmarkerRef.current ? "Body + hand tracking" : "Body tracking");
        const loop = () => {
          if (cancelled) return;
          const currentVideo = videoRef.current;
          const detector = landmarkerRef.current;
          if (currentVideo && detector && currentVideo.readyState >= 2 && currentVideo.currentTime !== lastVideoTimeRef.current) {
            lastVideoTimeRef.current = currentVideo.currentTime;
            const timestamp = performance.now();
            const result = detector.detectForVideo(currentVideo, timestamp);
            const points = result.landmarks?.[0] ?? null;
            const handResult = handLandmarkerRef.current?.detectForVideo(currentVideo, timestamp);
            drawPose(points);
            onLandmarks(points);
            if (points) {
              const frameAspect = currentVideo.videoWidth > 0 && currentVideo.videoHeight > 0
                ? currentVideo.videoWidth / currentVideo.videoHeight
                : 16 / 9;
              const bodyPose = calculateRetargetPose(points, settingsRef.current.mirror, settingsRef.current.intelligent, frameAspect);
              const handPose = calculateHandRetargetPose(handResult, settingsRef.current.mirror);
              engineRef.current?.setExternalPose({ ...bodyPose, ...handPose });
            } else {
              engineRef.current?.setExternalPose(calculateHandRetargetPose(handResult, settingsRef.current.mirror));
            }
          }
          rafRef.current = requestAnimationFrame(loop);
        };
        loop();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to start camera tracking.";
        onError(message);
        onStatus("Camera unavailable");
      }
    };
    void start();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafRef.current);
      landmarkerRef.current?.close();
      landmarkerRef.current = null;
      handLandmarkerRef.current?.close();
      handLandmarkerRef.current = null;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      engineRef.current?.setExternalPose(null);
      onLandmarks(null);
    };
  }, [enabled, engineRef, onError, onLandmarks, onStatus, drawPose]);

  // Retarget again when the selected interpretation mode changes, without restarting the camera.
  useEffect(() => {
    const points = (window as any).__auraLastPose as NormalizedLandmark[] | undefined;
    if (points) {
      engineRef.current?.setExternalPose(calculateRetargetPose(points, mirror, intelligent));
    }
  }, [mirror, intelligent, engineRef]);

  return (
    <div className="camera-panel">
      <div className="camera-heading"><span className="camera-live-dot" /> LIVE BODY TRACKING</div>
      <div className="camera-feed">
        <video ref={videoRef} playsInline muted />
        <canvas ref={canvasRef} />
        {!enabled && <div className="camera-placeholder">Camera is off</div>}
      </div>
    </div>
  );
}

function VRMAvatar({
  vrmRef,
  engineRef,
  eyeTarget,
  expressionTarget,
  behaviourRef,
  orchestratorRef,
  onReady,
}: {
  vrmRef: React.MutableRefObject<VRMType>;
  engineRef: React.MutableRefObject<MotionEngine | null>;
  eyeTarget: React.MutableRefObject<EyeTarget>;
  expressionTarget: React.MutableRefObject<ExpressionWeights>;
  behaviourRef: React.MutableRefObject<BehaviourEngine | null>;
  orchestratorRef: React.MutableRefObject<BehaviourOrchestrator | null>;
  onReady: () => void;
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
  const mouthOpeningRef = useRef<THREE.Mesh | null>(null);
  const mouthGroupRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    let cancelled = false;
    let loadedScene: THREE.Group | null = null;
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    loader.load("/models/test-avatar.vrm", (gltf) => {
      if (cancelled) return;
      const vrm = gltf.userData.vrm;
      if (!vrm) {
        console.error("VRM metadata not found.");
        return;
      }
      localVrmRef.current = vrm;
      vrmRef.current = vrm;
      loadedScene = vrm.scene;
      const leftEye = vrm.humanoid.getNormalizedBoneNode("leftEye");
      const rightEye = vrm.humanoid.getNormalizedBoneNode("rightEye");
      leftEyeRef.current = leftEye ?? null;
      rightEyeRef.current = rightEye ?? null;
      if (leftEye) leftEyeBase.current = leftEye.rotation.clone();
      if (rightEye) rightEyeBase.current = rightEye.rotation.clone();
      const headBone = vrm.humanoid.getNormalizedBoneNode("head");
      if (headBone) {
        const mouthGroup = new THREE.Group();
        mouthGroup.name = "AURA_procedural_mouth";
        const eyeMidpoint = new THREE.Vector3();
        if (leftEye && rightEye) {
          headBone.updateWorldMatrix(true, false);
          const leftWorld = leftEye.getWorldPosition(new THREE.Vector3());
          const rightWorld = rightEye.getWorldPosition(new THREE.Vector3());
          eyeMidpoint.copy(leftWorld).add(rightWorld).multiplyScalar(0.5);
          headBone.worldToLocal(eyeMidpoint);
          mouthGroup.position.set(eyeMidpoint.x, eyeMidpoint.y - 0.038, eyeMidpoint.z + 0.025);
        } else {
          mouthGroup.position.set(0, -0.045, 0.082);
        }
        const mouthMaterial = new THREE.MeshStandardMaterial({
          color: "#542b35", roughness: 0.72, metalness: 0, side: THREE.DoubleSide,
          depthWrite: false,
        });
        const lipMaterial = new THREE.MeshStandardMaterial({
          color: "#b93658", roughness: 0.34, metalness: 0,
          side: THREE.DoubleSide, depthWrite: false,
        });
        const opening = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), mouthMaterial);
        opening.name = "AURA_mouth_opening";
        opening.scale.set(0.020, 0.0052, 0.0042);
        opening.position.z = 0.001;
        mouthGroup.add(opening);
        const upperCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.020, 0, 0.002),
          new THREE.Vector3(-0.010, 0.004, 0.003),
          new THREE.Vector3(0, 0.002, 0.0035),
          new THREE.Vector3(0.010, 0.004, 0.003),
          new THREE.Vector3(0.020, 0, 0.002),
        ]);
        const lowerCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.018, -0.001, 0.003),
          new THREE.Vector3(0, -0.006, 0.004),
          new THREE.Vector3(0.018, -0.001, 0.003),
        ]);
        mouthGroup.add(new THREE.Mesh(new THREE.TubeGeometry(upperCurve, 24, 0.0035, 10, false), lipMaterial));
        mouthGroup.add(new THREE.Mesh(new THREE.TubeGeometry(lowerCurve, 24, 0.0040, 10, false), lipMaterial));
        const glossMaterial = new THREE.MeshStandardMaterial({
          color: "#f08b9f", roughness: 0.24, metalness: 0, side: THREE.DoubleSide,
          transparent: true, opacity: 0.72, depthWrite: false,
        });
        const glossCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.009, -0.0022, 0.006),
          new THREE.Vector3(0, -0.0030, 0.0065),
          new THREE.Vector3(0.009, -0.0022, 0.006),
        ]);
        mouthGroup.add(new THREE.Mesh(new THREE.TubeGeometry(glossCurve, 16, 0.0009, 6, false), glossMaterial));
        headBone.add(mouthGroup);
        mouthGroupRef.current = mouthGroup;
        mouthOpeningRef.current = opening;
      }
      const adjustedMaterials: string[] = [];
      headBone?.updateWorldMatrix(true, false);
      const headWorldPosition = headBone?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();
      vrm.scene.updateMatrixWorld(true);
      vrm.scene.traverse((object: any) => {
        if (!object.isMesh) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        const bounds = object.geometry?.boundingBox || (object.geometry?.computeBoundingBox(), object.geometry?.boundingBox);
        const worldBounds = bounds?.clone();
        if (worldBounds) worldBounds.applyMatrix4(object.matrixWorld);
        const center = worldBounds?.getCenter(new THREE.Vector3());
        const size = worldBounds?.getSize(new THREE.Vector3());
        const nearFace = !!center && center.distanceTo(headWorldPosition) < 0.15
          && !!size && size.x < 0.34 && size.y < 0.42;
        for (const material of materials) {
          const label = `${object.name || ""} ${material?.name || ""}`.toLowerCase();
          const isNamedSkin = /(skin|face|body|head)/.test(label);
          const isFaceSurface = nearFace && !/(hair|eye|brow|lash|mouth|tooth)/.test(label);
          if (material?.color && (isNamedSkin || isFaceSurface) && !/(hair|eye|brow|lash|mouth|tooth)/.test(label)) {
            material.color.lerp(new THREE.Color("#c58f76"), 0.96);
            if ("roughness" in material) material.roughness = 0.72;
            material.needsUpdate = true;
            adjustedMaterials.push(label.trim() || object.name || "unnamed face mesh");
          }
        }
      });
      console.info("AURA avatar material diagnostics", { skinMaterialsAdjusted: adjustedMaterials });
      engineRef.current = new MotionEngine(vrm);
      behaviourRef.current = new BehaviourEngine((pitch, yaw) => engineRef.current?.setAttentionTarget(pitch, yaw));
      orchestratorRef.current = new BehaviourOrchestrator();
      const box = new THREE.Box3().setFromObject(vrm.scene);
      const height = box.max.y - box.min.y;
      if (height > 0) vrm.scene.scale.setScalar(1.8 / height);
      const updatedBox = new THREE.Box3().setFromObject(vrm.scene);
      vrm.scene.position.y -= updatedBox.min.y + 1.1;
      vrm.scene.traverse((object: any) => { object.frustumCulled = false; });
      scene.add(vrm.scene);
      onReady();
      console.log("AURA avatar loaded with live motion retargeting.");
    }, undefined, (error) => console.error("VRM loading failed:", error));

    return () => {
      cancelled = true;
      engineRef.current?.stop();
      engineRef.current = null;
      behaviourRef.current = null;
      orchestratorRef.current = null;
      if (loadedScene) scene.remove(loadedScene);
      localVrmRef.current = null;
      vrmRef.current = null;
      leftEyeRef.current = null;
      rightEyeRef.current = null;
      leftEyeBase.current = null;
      rightEyeBase.current = null;
      mouthGroupRef.current?.parent?.remove(mouthGroupRef.current);
      mouthGroupRef.current = null;
      mouthOpeningRef.current = null;
    };
  }, [scene, vrmRef, engineRef, behaviourRef, onReady]);

  useFrame((_, delta) => {
    const vrm = localVrmRef.current;
    if (!vrm) return;
    engineRef.current?.update(delta);
    behaviourRef.current?.update(delta, eyeTarget.current);
    const behaviourPose = orchestratorRef.current?.update(delta);
    if (behaviourPose) engineRef.current?.setBehaviourPose(behaviourPose);
    const target = eyeTarget.current;
    if (leftEyeRef.current && leftEyeBase.current) {
      leftEyeRef.current.rotation.x = THREE.MathUtils.damp(leftEyeRef.current.rotation.x, leftEyeBase.current.x + target.x, 12, delta);
      leftEyeRef.current.rotation.y = THREE.MathUtils.damp(leftEyeRef.current.rotation.y, leftEyeBase.current.y + target.y, 12, delta);
    }
    if (rightEyeRef.current && rightEyeBase.current) {
      rightEyeRef.current.rotation.x = THREE.MathUtils.damp(rightEyeRef.current.rotation.x, rightEyeBase.current.x + target.x, 12, delta);
      rightEyeRef.current.rotation.y = THREE.MathUtils.damp(rightEyeRef.current.rotation.y, rightEyeBase.current.y + target.y, 12, delta);
    }
    const manager = vrm.expressionManager;
    if (mouthOpeningRef.current) {
      const visemeActivity = Math.max(
        manager.getValue("aa") ?? 0, manager.getValue("ih") ?? 0,
        manager.getValue("ee") ?? 0, manager.getValue("oh") ?? 0,
        manager.getValue("ou") ?? 0,
      );
      const opening = THREE.MathUtils.damp(
        mouthOpeningRef.current.scale.y,
        0.0025 + visemeActivity * 0.018,
        18, delta,
      );
      mouthOpeningRef.current.scale.y = opening;
    }
    for (const name of EXPRESSION_NAMES) {
      manager.setValue(name, THREE.MathUtils.damp(manager.getValue(name) ?? 0, expressionTarget.current[name], 7.5, delta));
    }
    blinkTimer.current += delta;
    if (!blinkActive.current && blinkTimer.current > 3.5 + Math.random() * 2) {
      blinkActive.current = true;
      blinkDuration.current = 0;
      blinkTimer.current = 0;
    }
    if (blinkActive.current) {
      blinkDuration.current += delta;
      const progress = blinkDuration.current / 0.16;
      manager.setValue("blink", Math.sin(Math.min(progress, 1) * Math.PI));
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
  vrmRef, engineRef, eyeTarget, expressionTarget, behaviourRef, orchestratorRef, onReady,
}: {
  vrmRef: React.MutableRefObject<VRMType>;
  engineRef: React.MutableRefObject<MotionEngine | null>;
  eyeTarget: React.MutableRefObject<EyeTarget>;
  expressionTarget: React.MutableRefObject<ExpressionWeights>;
  behaviourRef: React.MutableRefObject<BehaviourEngine | null>;
  orchestratorRef: React.MutableRefObject<BehaviourOrchestrator | null>;
  onReady: () => void;
}) {
  return <>
    <color attach="background" args={["#10131d"]} />
    <ambientLight intensity={0.95} color="#fff0e6" />
    <directionalLight position={[3, 6, 4]} intensity={2.25} color="#ffe2d1" castShadow />
    <pointLight position={[-3, 2.6, 2]} intensity={18} color="#b7a5ff" />
    <pointLight position={[2, 2.2, -2]} intensity={12} color="#ffb9a0" />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.1, 0]} receiveShadow>
      <planeGeometry args={[30, 30]} />
      <meshStandardMaterial color="#20283b" roughness={0.88} metalness={0.08} />
    </mesh>
    <VRMAvatar vrmRef={vrmRef} engineRef={engineRef} eyeTarget={eyeTarget} expressionTarget={expressionTarget} behaviourRef={behaviourRef} orchestratorRef={orchestratorRef} onReady={onReady} />
    <OrbitControls enablePan={false} minDistance={3.2} maxDistance={9} target={[0.55, 0.78, 0]} />
  </>;
}

function App() {
  const vrmRef = useRef<VRMType>(null);
  const engineRef = useRef<MotionEngine | null>(null);
  const eyeTarget = useRef<EyeTarget>({ x: 0, y: 0 });
  const expressionTarget = useRef<ExpressionWeights>({ neutral: 1, happy: 0, angry: 0, sad: 0, surprised: 0, relaxed: 0 });
  const behaviourRef = useRef<BehaviourEngine | null>(null);
  const orchestratorRef = useRef<BehaviourOrchestrator | null>(null);
  const [autonomousEnabled, setAutonomousEnabled] = useState(true);
  const [conversationState, setConversationState] = useState<ConversationState>("idle");
  const [companionEmotion, setCompanionEmotion] = useState<CompanionEmotion>("neutral");
  const [activeExpression, setActiveExpression] = useState("neutral");
  const [activeEyeDirection, setActiveEyeDirection] = useState("Center");
  const [activeMotion, setActiveMotion] = useState("Idle");
  const [avatarReady, setAvatarReady] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [cameraStatus, setCameraStatus] = useState("Camera off");
  const [cameraError, setCameraError] = useState("");
  const [trackingMode, setTrackingMode] = useState<"mirror" | "dance">("mirror");
  const [swapSides, setSwapSides] = useState(false);
  const [landmarkCount, setLandmarkCount] = useState(0);
  const [showControls, setShowControls] = useState(false);

  // Keep the latest UI selections available to the asynchronous VRM loader.
  const autonomousEnabledRef = useRef(autonomousEnabled);
  const conversationStateRef = useRef(conversationState);
  const companionEmotionRef = useRef(companionEmotion);
  autonomousEnabledRef.current = autonomousEnabled;
  conversationStateRef.current = conversationState;
  companionEmotionRef.current = companionEmotion;

  const handleReady = useCallback(() => {
    setAvatarReady(true);
    behaviourRef.current?.setEnabled(autonomousEnabledRef.current);
    orchestratorRef.current?.setConversationState(conversationStateRef.current);
    orchestratorRef.current?.setEmotion(companionEmotionRef.current);
    const expression = EXPRESSION_BY_EMOTION[companionEmotionRef.current];
    EXPRESSION_NAMES.forEach((name) => { expressionTarget.current[name] = name === expression ? 1 : 0; });
    setActiveExpression(expression);
  }, []);
  const handleMusicPose = useCallback((pose: ExternalPose | null) => engineRef.current?.setExternalPose(pose), []);
  const handleStatus = useCallback((value: string) => setCameraStatus(value), []);
  const handleError = useCallback((value: string) => setCameraError(value), []);
  const handleLandmarks = useCallback((points: NormalizedLandmark[] | null) => {
    (window as any).__auraLastPose = points ?? null;
    setLandmarkCount(points?.filter((p) => (p.visibility ?? 1) > 0.35).length ?? 0);
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const engine = engineRef.current;
      if (engine) setActiveMotion(engine.status);
    }, 200);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    behaviourRef.current?.setEnabled(autonomousEnabled);
  }, [autonomousEnabled]);

  useEffect(() => {
    orchestratorRef.current?.setConversationState(conversationState);
    behaviourRef.current?.setConversationState(conversationState);
  }, [conversationState]);

  useEffect(() => {
    orchestratorRef.current?.setEmotion(companionEmotion);
    const expression = EXPRESSION_BY_EMOTION[companionEmotion];
    EXPRESSION_NAMES.forEach((name) => { expressionTarget.current[name] = name === expression ? 1 : 0; });
    setActiveExpression(expression);
  }, [companionEmotion]);

  useEffect(() => {
    if (!cameraEnabled) {
      engineRef.current?.setExternalPose(null);
      setCameraStatus("Camera off");
      setCameraError("");
    }
  }, [cameraEnabled]);

  function setExpression(name: string) {
    if (!EXPRESSION_NAMES.includes(name as FacialExpression)) return;
    EXPRESSION_NAMES.forEach((expression) => { expressionTarget.current[expression] = expression === name ? 1 : 0; });
    setActiveExpression(name);
  }
  function setEyeDirection(direction: string) {
    setAutonomousEnabled(false);
    const directions: Record<string, EyeTarget> = {
      Center: { x: 0, y: 0 }, Left: { x: 0, y: 0.25 }, Right: { x: 0, y: -0.25 },
      Up: { x: -0.15, y: 0 }, Down: { x: 0.15, y: 0 },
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
    if (cameraEnabled) setCameraEnabled(false);
    setExpression("happy");
    engineRef.current.playSequence(["wave", "nod"]);
    setActiveMotion("Greeting");
  }
  function playCelebration() {
    if (!engineRef.current) return;
    if (cameraEnabled) setCameraEnabled(false);
    setExpression("happy");
    engineRef.current.playSequence(["celebrate", "dance"]);
    setActiveMotion("Celebrating");
  }
  function stopMotion() {
    engineRef.current?.stop();
    setActiveMotion("Idle");
  }

  function handleChatGesture(gesture: string, sequence?: string[]) {
    if (cameraEnabled) setCameraEnabled(false);
    if (sequence?.length) {
      const valid = sequence.filter((name) => ["wave", "nod", "shakeHead", "explain", "point", "celebrate", "dance", "jump"].includes(name));
      if (valid.length) {
        setExpression("happy");
        engineRef.current?.playSequence(valid);
        setActiveMotion("Sequence · " + valid.join(" → "));
      }
      return;
    }
    if (gesture === "celebrate") playCelebration();
    else if (gesture === "dance") playMotion("dance");
    else if (gesture === "jump") playMotion("jump");
    else if (gesture === "stop") stopMotion();
    else if (gesture === "nod" || gesture === "shakeHead" || gesture === "wave" || gesture === "explain" || gesture === "point") playMotion(gesture);
  }
  function handleSpeechLevel(level: number) {
    orchestratorRef.current?.setSpeechLevel(level);
    if (level <= 0.01) handleViseme("sil");
  }
  function handleViseme(viseme: string) {
    const manager = vrmRef.current?.expressionManager;
    if (!manager) return;
    ["aa", "ih", "ee", "oh", "ou"].forEach(name => manager.setValue(name, 0));
    if (viseme !== "sil") manager.setValue(viseme, 0.72);
  }

  return (
    <main className="aura-app">
      <header className="topbar">
        <div className="brand"><span className="brand-icon">✦</span><span>AURA</span></div>
        <div className="status"><span className="status-dot" />{avatarReady ? "COMPANION ONLINE" : "LOADING AVATAR"}</div>
        <button className="settings-button" onClick={() => setShowControls((visible) => !visible)}>{showControls ? "Hide controls" : "Show controls"}</button>
      </header>

      <section className="studio">
        <Canvas shadows camera={{ position: [0.55, 1.3, 5.3], fov: 38 }}>
          <Studio vrmRef={vrmRef} engineRef={engineRef} eyeTarget={eyeTarget} expressionTarget={expressionTarget} behaviourRef={behaviourRef} orchestratorRef={orchestratorRef} onReady={handleReady} />
        </Canvas>

        <div className="welcome">
          <p className="eyebrow">YOUR PERSONAL AI COMPANION</p>
          <h1>AURA</h1>
          <p>Your world. Your companion. Your connection.</p>
        </div>
        <div className="avatar-label"><span className="status-dot" />{avatarReady ? "Avatar ready" : "Loading..."}</div>
        <MusicReactivePlayer onPose={handleMusicPose} />
        <CompanionChat
          onConversationState={setConversationState}
          onEmotion={setCompanionEmotion}
          onExpression={setExpression}
          onGesture={handleChatGesture}
          onSpeechLevel={handleSpeechLevel}
          onViseme={handleViseme}
        />

        {showControls && <div className="control-dock">
          <section className="control-section">
            <div className="section-title"><span>01</span> MOTION ENGINE</div>
            <div className="motion-status"><span className="status-dot" />{activeMotion.replace(/([A-Z])/g, " $1")}</div>
            <div className="motion-grid">
              <button onClick={playGreeting}><span>👋</span>Greeting</button>
              <button onClick={() => playMotion("wave")}><span>✋</span>Wave</button>
              <button onClick={() => playMotion("raiseLeft")}><span>↖</span>Left hand</button>
              <button onClick={() => playMotion("raiseRight")}><span>↗</span>Right hand</button>
              <button onClick={() => playMotion("point")}><span>☝</span>Point</button>
              <button onClick={() => playMotion("explain")}><span>🤲</span>Explain</button>
              <button onClick={() => playMotion("nod")}><span>↕</span>Nod</button>
              <button onClick={() => playMotion("shakeHead")}><span>↔</span>Shake head</button>
              <button onClick={() => playMotion("stretch")}><span>🙆</span>Stretch</button>
              <button onClick={() => playMotion("jump")}><span>⬆</span>Jump</button>
              <button onClick={playCelebration}><span>🎉</span>Celebrate + dance</button>
              <button className="stop-button" onClick={stopMotion}><span>■</span>STOP</button>
            </div>
          </section>

          <section className="control-section">
            <div className="section-title"><span>02</span> LIVE MOTION CAPTURE</div>
            <div className="tracking-description">Track your body and hand articulation locally and retarget movement to AURA.</div>
            <div className="small-button-row tracking-modes">
              <button className={trackingMode === "mirror" ? "selected" : ""} onClick={() => setTrackingMode("mirror")}>Exact Mirror</button>
              <button className={trackingMode === "dance" ? "selected" : ""} onClick={() => setTrackingMode("dance")}>Intelligent Co-Dance</button>
            </div>
            <label className="toggle-line">
              <input type="checkbox" checked={swapSides} onChange={(e) => setSwapSides(e.target.checked)} />
              Swap left / right
            </label>
            <div className="camera-actions">
              {!cameraEnabled
                ? <button className="camera-start" onClick={() => { setCameraError(""); setCameraEnabled(true); }}>Enable camera & track</button>
                : <button className="camera-stop" onClick={() => setCameraEnabled(false)}>Stop camera</button>}
              <span className="camera-status-text">{cameraStatus}</span>
            </div>
            {cameraError && <div className="camera-error">{cameraError}</div>}
            {cameraEnabled && <div className="tracking-count">{landmarkCount}/33 landmarks visible</div>}
            <PoseCamera
              engineRef={engineRef}
              enabled={cameraEnabled}
              mirror={swapSides}
              intelligent={trackingMode === "dance"}
              onStatus={handleStatus}
              onLandmarks={handleLandmarks}
              onError={handleError}
            />
          </section>

          <section className="control-section">
            <div className="section-title"><span>03</span> AUTONOMOUS BEHAVIOUR</div>
            <label className="toggle-line">
              <input type="checkbox" checked={autonomousEnabled}
                onChange={(event) => setAutonomousEnabled(event.target.checked)} />
              Enable natural attention behaviour
            </label>
            <p className="tracking-description">
              AURA gently shifts its gaze between the user, nearby space and a neutral resting focus.
              This is the first behaviour layer; it does not use the camera unless tracking is enabled.
            </p>
          </section>

          <section className="control-section">
            <div className="section-title"><span>04</span> CONVERSATION BEHAVIOUR</div>
            <p className="tracking-description">Drive AURA's body language from the current interaction state. These controls are ready to be connected to the chat and speech pipeline.</p>
            <div className="small-button-row">
              {(["idle", "listening", "thinking", "speaking"] as ConversationState[]).map((state) => (
                <button key={state} className={conversationState === state ? "selected" : ""} onClick={() => setConversationState(state)}>{state}</button>
              ))}
            </div>
            <div className="small-button-row">
              {(["neutral", "happy", "curious", "concerned", "sad", "excited"] as CompanionEmotion[]).map((emotion) => (
                <button key={emotion} className={companionEmotion === emotion ? "selected" : ""} onClick={() => setCompanionEmotion(emotion)}>{emotion}</button>
              ))}
            </div>
          </section>

          <section className="control-section">
            <div className="section-title"><span>05</span> FACIAL EXPRESSIONS</div>
            <div className="small-button-row">
              {["neutral", "happy", "angry", "sad", "surprised", "relaxed"].map((name) => (
                <button key={name} className={activeExpression === name ? "selected" : ""} onClick={() => setExpression(name)}>{name}</button>
              ))}
            </div>
          </section>

          <section className="control-section">
            <div className="section-title"><span>06</span> EYE DIRECTION</div>
            <div className="small-button-row">
              {["Left", "Right", "Up", "Down", "Center"].map((direction) => (
                <button key={direction} className={activeEyeDirection === direction ? "selected" : ""} onClick={() => setEyeDirection(direction)}>{direction}</button>
              ))}
            </div>
          </section>
        </div>}
      </section>
    </main>
  );
}
export default App;
