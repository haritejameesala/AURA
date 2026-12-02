import * as THREE from "three";
import { calibrateVRMRig, constrainJointOffset, getJointResponse } from "./RigCalibration";

type BoneName = string;
type Rotation = [number, number, number];
type Pose = Partial<Record<BoneName, Rotation>>;
type Keyframe = { time: number; pose: Pose };
type Motion = { duration: number; loop?: boolean; frames: Keyframe[] };

export type ExternalPose = Pose;

/**
 * Motion clips are authored relative to the model's original VRM rest pose.
 * The relaxed pose below is the everyday standing baseline. During a clip,
 * affected joints blend from this baseline towards the clip pose and back.
 */
const motions: Record<string, Motion> = {
  wave: { duration: 2.25, frames: [
    { time: 0, pose: {} },
    { time: 0.32, pose: { leftShoulder: [0.04,0,0.08], leftUpperArm: [-0.16,0.08,0.88], leftLowerArm: [0,0,1.28], leftHand: [0,0,0], leftThumbProximal: [0.10,0,0], leftIndexProximal: [0.12,0,0], leftMiddleProximal: [0.15,0,0], leftRingProximal: [0.18,0,0], leftLittleProximal: [0.20,0,0], hips: [0,0.015,0.015] } },
    { time: 0.62, pose: { leftShoulder: [0.04,0,0.08], leftUpperArm: [-0.16,0.08,0.88], leftLowerArm: [0,0,1.28], leftHand: [0,0,0], leftThumbProximal: [0.10,0,0], leftIndexProximal: [0.12,0,0], leftMiddleProximal: [0.15,0,0], leftRingProximal: [0.18,0,0], leftLittleProximal: [0.20,0,0], spine: [0.015,0.015,0], hips: [0,0.025,0.02] } },
    { time: 0.92, pose: { leftShoulder: [0.04,0,0.08], leftUpperArm: [-0.16,0.08,0.88], leftLowerArm: [0,0,1.28], leftHand: [0,0,0], leftThumbProximal: [0.10,0,0], leftIndexProximal: [0.12,0,0], leftMiddleProximal: [0.15,0,0], leftRingProximal: [0.18,0,0], leftLittleProximal: [0.20,0,0], chest: [0,0.02,0] } },
    { time: 1.22, pose: { leftShoulder: [0.04,0,0.08], leftUpperArm: [-0.16,0.08,0.88], leftLowerArm: [0,0,1.28], leftHand: [0,0,0], leftThumbProximal: [0.10,0,0], leftIndexProximal: [0.12,0,0], leftMiddleProximal: [0.15,0,0], leftRingProximal: [0.18,0,0], leftLittleProximal: [0.20,0,0] } },
    { time: 1.52, pose: { leftShoulder: [0.04,0,0.08], leftUpperArm: [-0.16,0.08,0.88], leftLowerArm: [0,0,1.28], leftHand: [0,0,0], leftThumbProximal: [0.10,0,0], leftIndexProximal: [0.12,0,0], leftMiddleProximal: [0.15,0,0], leftRingProximal: [0.18,0,0], leftLittleProximal: [0.20,0,0] } },
    { time: 1.82, pose: { leftShoulder: [0.02,0,0.04], leftUpperArm: [-0.08,0.04,0.48], leftLowerArm: [0.80,0,0.72], leftHand: [0,0,0] } },
    { time: 2.25, pose: {} },
  ]},
  raiseLeft: { duration: 1.2, frames: [
    { time: 0, pose: {} }, { time: 0.6, pose: { leftUpperArm: [0,0,1.5], leftLowerArm: [0,0,0.1] } },
    { time: 1.2, pose: { leftUpperArm: [0,0,1.5], leftLowerArm: [0,0,0.1] } },
  ]},
  raiseRight: { duration: 1.2, frames: [
    { time: 0, pose: {} }, { time: 0.6, pose: { rightUpperArm: [0,0,-1.5], rightLowerArm: [0,0,-0.1] } },
    { time: 1.2, pose: { rightUpperArm: [0,0,-1.5], rightLowerArm: [0,0,-0.1] } },
  ]},
  point: { duration: 1.8, frames: [
    { time: 0, pose: {} },
    { time: 0.48, pose: {
      rightShoulder: [0.02,0,0.04], rightUpperArm: [-0.04,0,-1.02],
      rightLowerArm: [0,0,-0.48], rightHand: [0,0,0],
      rightThumbProximal: [0.12,0,0],
      rightIndexProximal: [0,0,0], rightIndexIntermediate: [0,0,0], rightIndexDistal: [0,0,0],
      rightMiddleProximal: [0.34,0,0], rightMiddleIntermediate: [0.25,0,0], rightMiddleDistal: [0.16,0,0],
      rightRingProximal: [0.36,0,0], rightRingIntermediate: [0.26,0,0], rightRingDistal: [0.17,0,0],
      rightLittleProximal: [0.38,0,0], rightLittleIntermediate: [0.27,0,0], rightLittleDistal: [0.18,0,0],
      head: [0,0.10,0], chest: [0,0.025,0],
    } },
    { time: 1.18, pose: {
      rightShoulder: [0.02,0,0.04], rightUpperArm: [-0.04,0,-1.02],
      rightLowerArm: [0,0,-0.48], rightHand: [0,0,0],
      rightThumbProximal: [0.12,0,0],
      rightIndexProximal: [0,0,0], rightIndexIntermediate: [0,0,0], rightIndexDistal: [0,0,0],
      rightMiddleProximal: [0.34,0,0], rightMiddleIntermediate: [0.25,0,0], rightMiddleDistal: [0.16,0,0],
      rightRingProximal: [0.36,0,0], rightRingIntermediate: [0.26,0,0], rightRingDistal: [0.17,0,0],
      rightLittleProximal: [0.38,0,0], rightLittleIntermediate: [0.27,0,0], rightLittleDistal: [0.18,0,0],
      head: [0,0.10,0], chest: [0,0.025,0],
    } },
    { time:  1.8, pose: {} },
  ]},
  explain: { duration: 2.8, frames: [
    { time: 0, pose: {} },
    { time: 0.65, pose: {
      leftShoulder: [0.02,0,0.05], rightShoulder: [0.02,0,-0.05],
      leftUpperArm: [0.02,0,-0.38], rightUpperArm: [-0.02,0,0.38],
      leftLowerArm: [0,0,0.48], rightLowerArm: [0,0,-0.48],
      leftHand: [0,0,0], rightHand: [0,0,0],
      chest: [-0.025,0,0], head: [0.015,0,0],
    } },
    { time: 1.35, pose: {
      leftShoulder: [0.02,0,0.05], rightShoulder: [0.02,0,-0.05],
      leftUpperArm: [0.02,0,-0.38], rightUpperArm: [-0.02,0,0.38],
      leftLowerArm: [0,0,0.48], rightLowerArm: [0,0,-0.48],
      leftHand: [0,0,0], rightHand: [0,0,0],
      chest: [0.025,0.025,0], head: [-0.015,0,0],
    } },
    { time: 2.15, pose: {
      leftUpperArm: [0.02,0,-0.30], rightUpperArm: [-0.02,0,0.30],
      leftLowerArm: [0,0,0.42], rightLowerArm: [0,0,-0.42],
      leftHand: [0,0,0], rightHand: [0,0,0],
    } },
    { time: 2.8, pose: {} },
  ]},
  nod: { duration: 1.3, frames: [
    { time: 0, pose: {} }, { time: 0.3, pose: { head: [0.25,0,0], neck: [0.08,0,0] } },
    { time: 0.65, pose: { head: [-0.1,0,0], neck: [-0.04,0,0] } }, { time: 1, pose: { head: [0.16,0,0] } }, { time: 1.3, pose: {} },
  ]},
  jump: { duration: 1.35, frames: [
    { time: 0, pose: {} },
    { time: 0.24, pose: {
      spine: [0.10,0,0], chest: [0.06,0,0],
      leftUpperLeg: [-0.18,0,0.025], rightUpperLeg: [-0.18,0,-0.025],
      leftLowerLeg: [0.58,0,0], rightLowerLeg: [0.58,0,0],
      leftUpperArm: [-0.12,0,0.62], rightUpperArm: [-0.12,0,-0.62],
      leftLowerArm: [0.18,0,0.12], rightLowerArm: [0.18,0,-0.12],
    } },
    { time: 0.62, pose: {
      spine: [-0.035,0,0], chest: [-0.025,0,0],
      leftUpperLeg: [0.10,0,0.035], rightUpperLeg: [0.10,0,-0.035],
      leftLowerLeg: [0.28,0,0], rightLowerLeg: [0.28,0,0],
      leftUpperArm: [0.02,0,1.38], rightUpperArm: [0.02,0,-1.38],
      leftLowerArm: [0.24,0,0.12], rightLowerArm: [0.24,0,-0.12],
      head: [-0.04,0,0],
    } },
    { time: 0.94, pose: {
      spine: [0.08,0,0], chest: [0.04,0,0],
      leftUpperLeg: [-0.12,0,0.025], rightUpperLeg: [-0.12,0,-0.025],
      leftLowerLeg: [0.66,0,0], rightLowerLeg: [0.66,0,0],
      leftUpperArm: [0.02,0,1.02], rightUpperArm: [0.02,0,-1.02],
      leftLowerArm: [0.20,0,0.08], rightLowerArm: [0.20,0,-0.08],
    } },
    { time: 1.35, pose: {} },
  ]},
  shakeHead: { duration: 1.4, frames: [
    { time: 0, pose: {} }, { time: 0.3, pose: { head: [0,-0.28,0], neck: [0,-0.1,0] } },
    { time: 0.65, pose: { head: [0,0.28,0], neck: [0,0.1,0] } }, { time: 1, pose: { head: [0,-0.18,0] } }, { time: 1.4, pose: {} },
  ]},
  celebrate: { duration: 3.0, frames: [
    { time: 0, pose: { hips: [0,0,0], spine: [0,0,0], leftUpperLeg: [0,0,0], rightUpperLeg: [0,0,0] } },
    { time: 0.42, pose: { leftUpperArm: [0.04,0,1.68], rightUpperArm: [-0.04,0,-1.68], leftLowerArm: [0.22,0,0.12], rightLowerArm: [0.22,0,-0.12], leftHand: [0,0,0.08], rightHand: [0,0,-0.08], spine: [-0.045,0,0], chest: [-0.10,0,0], upperChest: [-0.035,0,0], head: [-0.055,0,0], hips: [0.025,0,0.035], leftUpperLeg: [-0.08,0,0.025], rightUpperLeg: [-0.08,0,-0.025], leftLowerLeg: [0.34,0,0], rightLowerLeg: [0.30,0,0], leftFoot: [-0.12,0,0], rightFoot: [-0.10,0,0] } },
    { time: 0.92, pose: { leftUpperArm: [0.02,0,1.82], rightUpperArm: [-0.02,0,-1.82], leftLowerArm: [0.30,0,0.16], rightLowerArm: [0.30,0,-0.16], spine: [0.025,0.035,0], chest: [0.045,0.025,0], upperChest: [0.02,0,0], head: [0.025,-0.025,0], hips: [-0.045,0.055,-0.045], leftUpperLeg: [0.10,0,-0.04], rightUpperLeg: [-0.08,0,0.04], leftLowerLeg: [0.12,0,0], rightLowerLeg: [0.42,0,0], leftFoot: [-0.04,0,0], rightFoot: [-0.18,0,0] } },
    { time: 1.48, pose: { leftUpperArm: [0.04,0,1.72], rightUpperArm: [-0.04,0,-1.72], leftLowerArm: [0.24,0,0.12], rightLowerArm: [0.24,0,-0.12], spine: [-0.035,-0.035,0], chest: [-0.08,-0.025,0], upperChest: [-0.025,0,0], head: [-0.035,0.025,0], hips: [0.045,-0.055,0.045], leftUpperLeg: [-0.08,0,0.04], rightUpperLeg: [0.10,0,-0.04], leftLowerLeg: [0.40,0,0], rightLowerLeg: [0.12,0,0], leftFoot: [-0.17,0,0], rightFoot: [-0.04,0,0] } },
    { time:  2.15, pose: { leftUpperArm: [0.02,0,1.42], rightUpperArm: [-0.02,0,-1.42], leftLowerArm: [0.18,0,0.08], rightLowerArm: [0.18,0,-0.08], spine: [0.015,0.015,0], chest: [0.035,0.015,0], head: [0.015,-0.015,0], hips: [-0.02,0.025,-0.02], leftUpperLeg: [0.035,0,-0.02], rightUpperLeg: [-0.035,0,0.02], leftLowerLeg: [0.22,0,0], rightLowerLeg: [0.18,0,0], leftFoot: [-0.07,0,0], rightFoot: [-0.06,0,0] } },
    { time: 3.0, pose: {} },
  ]},
  stretch: { duration: 3, frames: [
    { time: 0, pose: {} }, { time: 1, pose: { leftUpperArm: [0,0,1.2], rightUpperArm: [0,0,-1.2], leftLowerArm: [0,0,0.15], rightLowerArm: [0,0,-0.15], chest: [-0.15,0,0] } },
    { time: 2, pose: { leftUpperArm: [0,0,1.2], rightUpperArm: [0,0,-1.2], chest: [-0.1,0,0] } }, { time: 3, pose: {} },
  ]},
  dance: { duration: 4.8, loop: true, frames: [
    { time: 0, pose: { spine: [0.015,-0.04,0.025], chest: [0,-0.08,0.025], upperChest: [0,-0.035,0], hips: [0,-0.10,0.035], leftUpperArm: [0.08,0,0.48], rightUpperArm: [-0.08,0,-0.48], leftUpperLeg: [0.04,0.02,0.035], rightUpperLeg: [-0.04,-0.02,-0.035], leftLowerLeg: [0.16,0,0], rightLowerLeg: [0.10,0,0], leftFoot: [-0.08,0,0], rightFoot: [-0.04,0,0], head: [0.015,-0.025,0] } },
    { time: 1.2, pose: { spine: [-0.025,0.07,-0.025], chest: [0,0.12,-0.025], upperChest: [0,0.05,0], hips: [0,0.13,-0.06], leftUpperArm: [0.04,0,0.95], rightUpperArm: [-0.08,0,-0.28], leftLowerArm: [0.28,0,0.08], rightLowerArm: [0.18,0,-0.04], leftUpperLeg: [-0.08,-0.03,-0.07], rightUpperLeg: [0.12,0.03,0.07], leftLowerLeg: [0.08,0,0], rightLowerLeg: [0.34,0,0], leftFoot: [-0.04,0,0], rightFoot: [-0.16,0,0], head: [-0.025,0.035,-0.02] } },
    { time: 2.4, pose: { spine: [0.025,-0.07,0.025], chest: [0,-0.12,0.025], upperChest: [0,-0.05,0], hips: [0,-0.13,0.06], leftUpperArm: [0.08,0,0.28], rightUpperArm: [-0.04,0,-0.95], leftLowerArm: [0.18,0,0.04], rightLowerArm: [0.28,0,-0.08], leftUpperLeg: [0.12,0.03,0.07], rightUpperLeg: [-0.08,-0.03,-0.07], leftLowerLeg: [0.34,0,0], rightLowerLeg: [0.08,0,0], leftFoot: [-0.16,0,0], rightFoot: [-0.04,0,0], head: [0.025,-0.035,0.02] } },
    { time: 3.6, pose: { spine: [-0.025,0.07,-0.025], chest: [0,0.12,-0.025], upperChest: [0,0.05,0], hips: [0,0.13,-0.06], leftUpperArm: [0.04,0,0.95], rightUpperArm: [-0.08,0,-0.28], leftLowerArm: [0.28,0,0.08], rightLowerArm: [0.18,0,-0.04], leftUpperLeg: [-0.08,-0.03,-0.07], rightUpperLeg: [0.12,0.03,0.07], leftLowerLeg: [0.08,0,0], rightLowerLeg: [0.34,0,0], leftFoot: [-0.04,0,0], rightFoot: [-0.16,0,0], head: [-0.025,0.035,-0.02] } },
    { time: 4.8, pose: { spine: [0.015,-0.04,0.025], chest: [0,-0.08,0.025], upperChest: [0,-0.035,0], hips: [0,-0.10,0.035], leftUpperArm: [0.08,0,0.48], rightUpperArm: [-0.08,0,-0.48], leftUpperLeg: [0.04,0.02,0.035], rightUpperLeg: [-0.04,-0.02,-0.035], leftLowerLeg: [0.16,0,0], rightLowerLeg: [0.10,0,0], leftFoot: [-0.08,0,0], rightFoot: [-0.04,0,0], head: [0.015,-0.025,0] } },
  ]},
};

// Offsets from this included VRM's imported rest pose.
// Its upper-arm child vectors point +X on the left and -X on the right.
// Therefore lowering both arms requires NEGATIVE Z on the left and
// POSITIVE Z on the right. The previous signs rotated both arms upward.
const relaxedFingerPose: Pose = {};
for (const [finger, curl] of [
  ["Thumb", 0.16], ["Index", 0.22], ["Middle", 0.24], ["Ring", 0.25], ["Little", 0.27],
] as const) {
  for (const side of ["left", "right"] as const) {
    relaxedFingerPose[`${side}${finger}Proximal`] = [curl, 0, 0];
    relaxedFingerPose[`${side}${finger}Intermediate`] = [curl * 0.72, 0, 0];
    relaxedFingerPose[`${side}${finger}Distal`] = [curl * 0.45, 0, 0];
  }
}

const relaxedPose: Pose = {
  leftShoulder: [0, 0, 0.035],
  rightShoulder: [0, 0, -0.035],
  leftUpperArm: [0.025, 0, -1.49],
  rightUpperArm: [0.025, 0, 1.49],
  leftLowerArm: [0.28, 0, 0.12],
  rightLowerArm: [0.28, 0, -0.12],
  leftHand: [0, 0, 0.025],
  rightHand: [0, 0, -0.025],
  ...relaxedFingerPose,
  leftUpperLeg: [0.015, 0, 0.015],
  rightUpperLeg: [0.015, 0, -0.015],
  leftLowerLeg: [0.045, 0, 0],
  rightLowerLeg: [0.045, 0, 0],
  leftFoot: [-0.025, 0, 0],
  rightFoot: [-0.025, 0, 0],
};

export class MotionEngine {
  private bones = new Map<BoneName, THREE.Object3D>();
  private avatarRoot: THREE.Object3D;
  private rootBaseY = 0;
  private baseRotations = new Map<BoneName, THREE.Euler>();
  private rigDiagnostics = {
    available: [] as string[], missing: [] as string[],
    segmentLengths: {} as Record<string, number>,
    armAxes: {} as Record<string, Record<string, number[]>>,
    limbAxes: {} as Record<string, { restDirection: number[]; restAngle: number; axis: "x" | "y" | "z"; response: number; sign: number }>,
  };

  private sequence: string[] = [];
  private sequenceIndex = 0;
  private elapsed = 0;
  private activeMotion: Motion | null = null;
  private activeMotionName = "Idle";
  private idleTime = 0;
  private externalPose: ExternalPose | null = null;
  private smoothedExternalPose: Pose = {};
  private actionWeight = 0;
  private shiftSide = 1;
  private nextShift = 3.8;
  private shiftElapsed = 0;
  private shiftAmount = 0;
  private nextMicroGesture = 5.5;
  private gestureElapsed = 0;
  private microGesture = 0;
  private behaviourPose: Pose = {};
  private smoothedBehaviourPose: Pose = {};
  private attentionPitchTarget = 0;
  private attentionYawTarget = 0;
  private attentionPitch = 0;
  private attentionYaw = 0;

  constructor(vrm: any) {
    this.avatarRoot = vrm.scene;
    this.rootBaseY = vrm.scene.position.y;
    const rig = calibrateVRMRig(vrm);
    this.bones = rig.bones;
    this.baseRotations = rig.baseRotations;
    this.rigDiagnostics = {
      available: rig.available,
      missing: rig.missing,
      segmentLengths: rig.segmentLengths,
      armAxes: rig.armAxes,
      limbAxes: rig.limbAxes,
    };
    console.log("AURA calibrated VRM rig:", this.rigDiagnostics);
    console.table(this.rigDiagnostics.armAxes);
    console.log("AURA measured limb rest axes (X/Y/Z perturbation probe):");
    console.table(this.rigDiagnostics.limbAxes);
  }

  setBehaviourPose(pose: Pose) {
    this.behaviourPose = pose;
  }

  setAttentionTarget(pitch: number, yaw: number) {
    this.attentionPitchTarget = THREE.MathUtils.clamp(pitch, -0.12, 0.12);
    this.attentionYawTarget = THREE.MathUtils.clamp(yaw, -0.20, 0.20);
  }

  get status() { return this.externalPose ? "Live Mirror" : this.activeMotionName; }
  get isPlaying() { return this.sequence.length > 0; }

  setExternalPose(pose: ExternalPose | null) {
    this.externalPose = pose;
    if (pose) {
      this.sequence = [];
      this.activeMotion = null;
      this.activeMotionName = "Live Mirror";
    } else if (this.activeMotionName === "Live Mirror") {
      this.activeMotionName = "Idle";
      this.smoothedExternalPose = {};
    }
  }

  play(name: string) {
    if (!motions[name]) { console.warn("Unknown motion:", name); return; }
    this.setExternalPose(null);
    this.playSequence([name]);
  }

  playSequence(names: string[]) {
    const validNames = names.filter((name) => motions[name]);
    if (!validNames.length) return;
    this.setExternalPose(null);
    this.sequence = validNames;
    this.sequenceIndex = 0;
    this.elapsed = 0;
    this.activeMotion = motions[validNames[0]];
    this.activeMotionName = validNames[0];
  }

  stop() {
    this.sequence = [];
    this.sequenceIndex = 0;
    this.elapsed = 0;
    this.activeMotion = null;
    this.activeMotionName = "Idle";
    this.externalPose = null;
    this.smoothedExternalPose = {};
    this.avatarRoot.position.y = this.rootBaseY;
  }

  private advanceMotion() {
    this.sequenceIndex++;
    if (this.sequenceIndex >= this.sequence.length) {
      this.sequence = [];
      this.activeMotion = null;
      this.activeMotionName = "Idle";
      return;
    }
    const nextName = this.sequence[this.sequenceIndex];
    this.activeMotion = motions[nextName];
    this.activeMotionName = nextName;
    this.elapsed = 0;
  }

  private getMotionPose(): Pose {
    const motion = this.activeMotion;
    if (!motion) return {};
    const frames = motion.frames;
    let left = frames[0], right = frames[frames.length - 1];
    for (let i = 0; i < frames.length - 1; i++) {
      if (this.elapsed >= frames[i].time && this.elapsed <= frames[i + 1].time) {
        left = frames[i]; right = frames[i + 1]; break;
      }
    }
    const span = right.time - left.time;
    let t = span > 0 ? (this.elapsed - left.time) / span : 1;
    t = THREE.MathUtils.clamp(t, 0, 1);
    t = t * t * (3 - 2 * t);
    const result: Pose = {};
    for (const name of new Set([...Object.keys(left.pose), ...Object.keys(right.pose)])) {
      const a = left.pose[name] ?? [0,0,0];
      const b = right.pose[name] ?? [0,0,0];
      result[name] = [
        THREE.MathUtils.lerp(a[0],b[0],t),
        THREE.MathUtils.lerp(a[1],b[1],t),
        THREE.MathUtils.lerp(a[2],b[2],t),
      ];
    }
    // Layer a small, continuous weight transfer onto every authored action.
    // Dance and celebration receive a stronger full-body groove below.
    const phase = this.elapsed * (this.activeMotionName === "dance" ? 2.1 : 1.65);
    const energy = this.activeMotionName === "dance" ? 1.0 : this.activeMotionName === "celebrate" ? 0.78 : 0.22;
    const sway = Math.sin(phase) * energy;
    const bounce = (0.5 + 0.5 * Math.sin(phase * 2 - 0.8)) * energy;
    const add = (name: string, value: Rotation) => {
      const current = result[name] ?? [0, 0, 0];
      result[name] = [current[0] + value[0], current[1] + value[1], current[2] + value[2]];
    };
    add("hips", [0, sway * 0.075, sway * 0.055]);
    add("spine", [bounce * 0.018, sway * 0.025, -sway * 0.018]);
    add("chest", [-bounce * 0.018, -sway * 0.018, sway * 0.012]);
    add("leftUpperLeg", [bounce * 0.045, 0, sway * 0.025]);
    add("rightUpperLeg", [bounce * 0.045, 0, -sway * 0.025]);
    add("leftLowerLeg", [bounce * (0.10 + energy * 0.10), 0, 0]);
    add("rightLowerLeg", [bounce * (0.10 + energy * 0.10), 0, 0]);
    add("leftFoot", [-bounce * 0.045, 0, 0]);
    add("rightFoot", [-bounce * 0.045, 0, 0]);
    add("head", [-bounce * 0.012, -sway * 0.018, sway * 0.012]);
    return result;
  }

  private updateIdleDynamics(dt: number) {
    this.idleTime += dt;
    this.attentionPitch = THREE.MathUtils.damp(this.attentionPitch, this.attentionPitchTarget, 2.8, dt);
    this.attentionYaw = THREE.MathUtils.damp(this.attentionYaw, this.attentionYawTarget, 2.4, dt);

    this.shiftElapsed += dt;
    if (this.shiftElapsed >= this.nextShift) {
      this.shiftElapsed = 0;
      this.shiftSide *= -1;
      this.nextShift = 3.5 + Math.random() * 3.5;
    }
    const shiftTarget = this.shiftSide;
    this.shiftAmount = THREE.MathUtils.damp(this.shiftAmount, shiftTarget, 0.32, dt);

    this.gestureElapsed += dt;
    if (this.gestureElapsed >= this.nextMicroGesture) {
      this.gestureElapsed = 0;
      this.microGesture = 1;
      this.nextMicroGesture = 5 + Math.random() * 7;
    }
    this.microGesture = Math.max(0, this.microGesture - dt * 0.38);

    const breath = Math.sin(this.idleTime * 1.55) * 0.012;
    const slowSway = Math.sin(this.idleTime * 0.48) * 0.018;
    const weight = this.shiftAmount * 0.018;
    const armDrift = Math.sin(this.idleTime * 0.72) * 0.025;
    const handDrift = Math.sin(this.idleTime * 1.1 + 0.8) * 0.018;
    const kneePulse = (Math.sin(this.idleTime * 0.9) + 1) * 0.012;
    const gesturePulse = Math.sin(this.gestureElapsed * 2.1) * this.microGesture * 0.045;

    const idle: Pose = {
      chest: [breath, slowSway * 0.7 + this.attentionYaw * 0.10, Math.sin(this.idleTime * 0.37) * 0.008],
      upperChest: [breath * 0.45, slowSway * 0.25 + this.attentionYaw * 0.07, 0],
      spine: [breath * 0.35, slowSway * 0.2 + this.attentionYaw * 0.035, 0],
      neck: [Math.sin(this.idleTime * 0.55) * 0.009 + this.attentionPitch * 0.28, Math.sin(this.idleTime * 0.42) * 0.012 + this.attentionYaw * 0.30, 0],
      head: [Math.sin(this.idleTime * 0.62) * 0.012 + this.attentionPitch * 0.58, Math.sin(this.idleTime * 0.5) * 0.018 + this.attentionYaw * 0.62, Math.sin(this.idleTime * 0.31) * 0.006],
      hips: [0, slowSway * 0.35, weight],
      leftShoulder: [0, 0, armDrift * 0.25],
      rightShoulder: [0, 0, -armDrift * 0.25],
      leftUpperArm: [armDrift, 0, armDrift * 0.55 + gesturePulse],
      rightUpperArm: [-armDrift * 0.7, 0, -armDrift * 0.45 - gesturePulse * 0.35],
      leftLowerArm: [Math.max(0, handDrift) * 0.6, 0, Math.sin(this.idleTime * 0.83) * 0.018],
      rightLowerArm: [Math.max(0, -handDrift) * 0.6, 0, -Math.sin(this.idleTime * 0.77) * 0.018],
      leftHand: [0, 0, handDrift * 0.35],
      rightHand: [0, 0, -handDrift * 0.35],
      leftUpperLeg: [0, 0, weight * 0.22],
      rightUpperLeg: [0, 0, -weight * 0.22],
      leftLowerLeg: [kneePulse * (shiftTarget < 0 ? 0.45 : 1), 0, 0],
      rightLowerLeg: [kneePulse * (shiftTarget > 0 ? 0.45 : 1), 0, 0],
      leftFoot: [-kneePulse * 0.3, 0, 0],
      rightFoot: [-kneePulse * 0.3, 0, 0],
    };
    return idle;
  }

  update(delta: number) {
    const dt = Math.min(Math.max(delta, 0), 0.05);
    const idlePose = this.updateIdleDynamics(dt);
    if (this.activeMotionName === "jump" && this.activeMotion) {
      const progress = THREE.MathUtils.clamp(this.elapsed / this.activeMotion.duration, 0, 1);
      this.avatarRoot.position.y = this.rootBaseY + Math.sin(Math.PI * progress) * 0.28;
    } else {
      this.avatarRoot.position.y = THREE.MathUtils.damp(this.avatarRoot.position.y, this.rootBaseY, 9, dt);
    }

    if (this.externalPose === null && this.activeMotion) {
      this.elapsed += dt;
      const duration = this.activeMotion.duration;
      if (this.elapsed >= duration) {
        if (this.activeMotion.loop && this.sequence.length <= 1) this.elapsed %= duration;
        else this.advanceMotion();
      }
    }

    const hasAction = this.externalPose !== null || this.activeMotion !== null;
    const targetActionWeight = hasAction ? 1 : 0;
    const fadeSpeed = hasAction ? 7.5 : 5.0;
    this.actionWeight = THREE.MathUtils.damp(this.actionWeight, targetActionWeight, fadeSpeed, dt);

    const actionPose = this.externalPose !== null
      ? this.externalPose
      : this.getMotionPose();
    const externalAlpha = 1 - Math.exp(-dt * 10);
    const allBones = new Set([
      ...this.bones.keys(),
      ...Object.keys(relaxedPose),
      ...Object.keys(idlePose),
      ...Object.keys(actionPose),
      ...Object.keys(this.smoothedExternalPose),
      ...Object.keys(this.behaviourPose),
      ...Object.keys(this.smoothedBehaviourPose),
    ]);

    for (const name of allBones) {
      const bone = this.bones.get(name);
      const base = this.baseRotations.get(name);
      if (!bone || !base) continue;

      const rest = relaxedPose[name] ?? [0, 0, 0];
      const idle = idlePose[name] ?? [0, 0, 0];
      const desiredBehaviour = this.behaviourPose[name] ?? [0, 0, 0];
      const previousBehaviour = this.smoothedBehaviourPose[name] ?? [0, 0, 0];
      const behaviourAlpha = 1 - Math.exp(-dt * 5.5);
      const smoothedBehaviour: Rotation = [
        THREE.MathUtils.lerp(previousBehaviour[0], desiredBehaviour[0], behaviourAlpha),
        THREE.MathUtils.lerp(previousBehaviour[1], desiredBehaviour[1], behaviourAlpha),
        THREE.MathUtils.lerp(previousBehaviour[2], desiredBehaviour[2], behaviourAlpha),
      ];
      this.smoothedBehaviourPose[name] = smoothedBehaviour;
      let offset: Rotation = [
        rest[0] + idle[0] + smoothedBehaviour[0],
        rest[1] + idle[1] + smoothedBehaviour[1],
        rest[2] + idle[2] + smoothedBehaviour[2],
      ];

      if (this.externalPose !== null && actionPose[name]) {
        const desired = actionPose[name]!;
        const previous = this.smoothedExternalPose[name] ?? rest;
        const smoothed: Rotation = [
          THREE.MathUtils.lerp(previous[0], desired[0], externalAlpha),
          THREE.MathUtils.lerp(previous[1], desired[1], externalAlpha),
          THREE.MathUtils.lerp(previous[2], desired[2], externalAlpha),
        ];
        this.smoothedExternalPose[name] = smoothed;
        offset = [
          THREE.MathUtils.lerp(offset[0], smoothed[0], this.actionWeight),
          THREE.MathUtils.lerp(offset[1], smoothed[1], this.actionWeight),
          THREE.MathUtils.lerp(offset[2], smoothed[2], this.actionWeight),
        ];
      } else if (this.externalPose === null && actionPose[name]) {
        const action = actionPose[name]!;
        offset = [
          THREE.MathUtils.lerp(offset[0], action[0], this.actionWeight),
          THREE.MathUtils.lerp(offset[1], action[1], this.actionWeight),
          THREE.MathUtils.lerp(offset[2], action[2], this.actionWeight),
        ];
      }

      const safeOffset = constrainJointOffset(name, offset);
      const response = getJointResponse(name);
      if (name === "leftLowerArm" || name === "rightLowerArm") {
        // Interpolate the composed forearm orientation as one rotation so roll
        // and elbow flexion do not travel through an unintended Euler wrist-like bend.
        const targetEuler = base.clone();
        targetEuler.set(
          base.x + safeOffset[0],
          base.y + safeOffset[1],
          base.z + safeOffset[2],
          base.order,
        );
        const targetQuaternion = new THREE.Quaternion().setFromEuler(targetEuler);
        // The calibration measures the palm normal in the lower-arm's local
        // frame. Apply that roll exactly once as a local-axis quaternion on the
        // forearm, only while a palm-presenting gesture is active.
        const side = name.startsWith("left") ? "left" : "right";
        const palmFacingMotion = this.externalPose === null
          && new Set(["wave", "point", "explain", "raiseLeft", "raiseRight"]).has(this.activeMotionName);
        const measuredRoll = palmFacingMotion
          ? this.rigDiagnostics.armAxes[side]?.palmForwardRollEulerX?.[0] ?? 0
          : 0;
        if (measuredRoll !== 0) {
          const roll = new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(1, 0, 0),
            measuredRoll * this.actionWeight,
          );
          targetQuaternion.multiply(roll);
        }
        const alpha = 1 - Math.exp(-response * dt);
        bone.quaternion.slerp(targetQuaternion, alpha);
      } else {
        bone.rotation.x = THREE.MathUtils.damp(bone.rotation.x, base.x + safeOffset[0], response, dt);
        bone.rotation.y = THREE.MathUtils.damp(bone.rotation.y, base.y + safeOffset[1], response, dt);
        bone.rotation.z = THREE.MathUtils.damp(bone.rotation.z, base.z + safeOffset[2], response, dt);
      }
    }

    if (this.externalPose === null && !this.activeMotion && Object.keys(this.smoothedExternalPose).length) {
      this.smoothedExternalPose = {};
    }
  }
}
