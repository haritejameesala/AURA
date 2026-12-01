import * as THREE from "three";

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
  wave: { duration: 1.8, frames: [
    { time: 0, pose: {} },
    { time: 0.35, pose: { leftUpperArm: [0,0,1.15], leftLowerArm: [0,0,0.65] } },
    { time: 0.65, pose: { leftUpperArm: [0,0,1.15], leftLowerArm: [0,0,1.15], leftHand: [0,0,0.2] } },
    { time: 0.95, pose: { leftUpperArm: [0,0,1.15], leftLowerArm: [0,0,-0.4] } },
    { time: 1.25, pose: { leftUpperArm: [0,0,1.15], leftLowerArm: [0,0,1.15] } },
    { time: 1.8, pose: {} },
  ]},
  raiseLeft: { duration: 1.2, frames: [
    { time: 0, pose: {} }, { time: 0.6, pose: { leftUpperArm: [0,0,1.5], leftLowerArm: [0,0,0.1] } },
    { time: 1.2, pose: { leftUpperArm: [0,0,1.5], leftLowerArm: [0,0,0.1] } },
  ]},
  raiseRight: { duration: 1.2, frames: [
    { time: 0, pose: {} }, { time: 0.6, pose: { rightUpperArm: [0,0,-1.5], rightLowerArm: [0,0,-0.1] } },
    { time: 1.2, pose: { rightUpperArm: [0,0,-1.5], rightLowerArm: [0,0,-0.1] } },
  ]},
  point: { duration: 1.5, frames: [
    { time: 0, pose: {} }, { time: 0.45, pose: { rightUpperArm: [0,0,-1], rightLowerArm: [0,0,-0.5], rightHand: [0,0,0.2], head: [0,0.12,0] } },
    { time: 1, pose: { rightUpperArm: [0,0,-1], rightLowerArm: [0,0,-0.5], rightHand: [0,0,0.2], head: [0,0.12,0] } }, { time: 1.5, pose: {} },
  ]},
  nod: { duration: 1.3, frames: [
    { time: 0, pose: {} }, { time: 0.3, pose: { head: [0.25,0,0], neck: [0.08,0,0] } },
    { time: 0.65, pose: { head: [-0.1,0,0], neck: [-0.04,0,0] } }, { time: 1, pose: { head: [0.16,0,0] } }, { time: 1.3, pose: {} },
  ]},
  shakeHead: { duration: 1.4, frames: [
    { time: 0, pose: {} }, { time: 0.3, pose: { head: [0,-0.28,0], neck: [0,-0.1,0] } },
    { time: 0.65, pose: { head: [0,0.28,0], neck: [0,0.1,0] } }, { time: 1, pose: { head: [0,-0.18,0] } }, { time: 1.4, pose: {} },
  ]},
  celebrate: { duration: 2.5, frames: [
    { time: 0, pose: {} }, { time: 0.7, pose: { leftUpperArm: [0,0,1.9], rightUpperArm: [0,0,-1.9], leftLowerArm: [0,0,0.25], rightLowerArm: [0,0,-0.25], chest: [-0.08,0,0], head: [-0.08,0,0] } },
    { time: 1.5, pose: { leftUpperArm: [0,0,1.75], rightUpperArm: [0,0,-1.75], leftLowerArm: [0,0,0.3], rightLowerArm: [0,0,-0.3], chest: [-0.08,0,0] } }, { time: 2.5, pose: {} },
  ]},
  stretch: { duration: 3, frames: [
    { time: 0, pose: {} }, { time: 1, pose: { leftUpperArm: [0,0,1.2], rightUpperArm: [0,0,-1.2], leftLowerArm: [0,0,0.15], rightLowerArm: [0,0,-0.15], chest: [-0.15,0,0] } },
    { time: 2, pose: { leftUpperArm: [0,0,1.2], rightUpperArm: [0,0,-1.2], chest: [-0.1,0,0] } }, { time: 3, pose: {} },
  ]},
  dance: { duration: 4.8, loop: true, frames: [
    { time: 0, pose: { chest: [0,-0.08,0], leftUpperArm: [0,0,0.5], rightUpperArm: [0,0,-0.5] } },
    { time: 1.2, pose: { chest: [0,0.12,0], hips: [0,0.08,0], leftUpperArm: [0,0,1], rightUpperArm: [0,0,-0.3] } },
    { time: 2.4, pose: { chest: [0,-0.12,0], hips: [0,-0.08,0], leftUpperArm: [0,0,0.3], rightUpperArm: [0,0,-1] } },
    { time: 3.6, pose: { chest: [0,0.12,0], hips: [0,0.08,0], leftUpperArm: [0,0,1], rightUpperArm: [0,0,-0.3] } },
    { time: 4.8, pose: { chest: [0,-0.08,0], hips: [0,-0.08,0], leftUpperArm: [0,0,0.5], rightUpperArm: [0,0,-0.5] } },
  ]},
};

// Offsets from this included VRM's imported rest pose.
// Its upper-arm child vectors point +X on the left and -X on the right.
// Therefore lowering both arms requires NEGATIVE Z on the left and
// POSITIVE Z on the right. The previous signs rotated both arms upward.
const relaxedPose: Pose = {
  leftShoulder: [0, 0, 0.035],
  rightShoulder: [0, 0, -0.035],
  leftUpperArm: [0.025, 0, -1.49],
  rightUpperArm: [0.025, 0, 1.49],
  leftLowerArm: [0.10, 0, 0.12],
  rightLowerArm: [0.10, 0, -0.12],
  leftHand: [0, 0, 0.025],
  rightHand: [0, 0, -0.025],
  leftUpperLeg: [0.015, 0, 0.015],
  rightUpperLeg: [0.015, 0, -0.015],
  leftLowerLeg: [0.045, 0, 0],
  rightLowerLeg: [0.045, 0, 0],
  leftFoot: [-0.025, 0, 0],
  rightFoot: [-0.025, 0, 0],
};

export class MotionEngine {
  private bones = new Map<BoneName, THREE.Object3D>();
  private baseRotations = new Map<BoneName, THREE.Euler>();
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
    const boneNames = [
      "hips","spine","chest","upperChest","neck","head",
      "leftShoulder","rightShoulder","leftUpperArm","rightUpperArm",
      "leftLowerArm","rightLowerArm","leftHand","rightHand",
      "leftUpperLeg","rightUpperLeg","leftLowerLeg","rightLowerLeg",
      "leftFoot","rightFoot","leftToes","rightToes",
      "leftThumbMetacarpal","leftThumbProximal","leftThumbDistal",
      "leftIndexProximal","leftIndexIntermediate","leftIndexDistal",
      "leftMiddleProximal","leftMiddleIntermediate","leftMiddleDistal",
      "rightThumbMetacarpal","rightThumbProximal","rightThumbDistal",
      "rightIndexProximal","rightIndexIntermediate","rightIndexDistal",
      "rightMiddleProximal","rightMiddleIntermediate","rightMiddleDistal",
    ];
    for (const name of boneNames) {
      const bone = vrm.humanoid.getNormalizedBoneNode(name);
      if (bone) {
        this.bones.set(name, bone);
        this.baseRotations.set(name, bone.rotation.clone());
      }
    }
    console.log("AURA Motion Engine initialized:", Array.from(this.bones.keys()));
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

    if (this.externalPose === null && this.activeMotion) {
      this.elapsed += dt;
      const duration = this.activeMotion.duration;
      if (this.elapsed >= duration) {
        if (this.activeMotion.loop) this.elapsed %= duration;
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

      bone.rotation.x = THREE.MathUtils.damp(bone.rotation.x, base.x + offset[0], 10, dt);
      bone.rotation.y = THREE.MathUtils.damp(bone.rotation.y, base.y + offset[1], 10, dt);
      bone.rotation.z = THREE.MathUtils.damp(bone.rotation.z, base.z + offset[2], 10, dt);
    }

    if (this.externalPose === null && !this.activeMotion && Object.keys(this.smoothedExternalPose).length) {
      this.smoothedExternalPose = {};
    }
  }
}
