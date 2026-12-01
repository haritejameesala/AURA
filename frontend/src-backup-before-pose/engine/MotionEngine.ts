
import * as THREE from "three";

type BoneName = string;
type Rotation = [number, number, number];

type Pose = Partial<Record<BoneName, Rotation>>;

type Keyframe = {
  time: number;
  pose: Pose;
};

type Motion = {
  duration: number;
  loop?: boolean;
  frames: Keyframe[];
};

const motions: Record<string, Motion> = {
  wave: {
    duration: 1.8,
    frames: [
      {
        time: 0,
        pose: {},
      },
      {
        time: 0.35,
        pose: {
          leftUpperArm: [0, 0, 1.15],
          leftLowerArm: [0, 0, 0.65],
        },
      },
      {
        time: 0.65,
        pose: {
          leftUpperArm: [0, 0, 1.15],
          leftLowerArm: [0, 0, 1.15],
          leftHand: [0, 0, 0.2],
        },
      },
      {
        time: 0.95,
        pose: {
          leftUpperArm: [0, 0, 1.15],
          leftLowerArm: [0, 0, -0.4],
        },
      },
      {
        time: 1.25,
        pose: {
          leftUpperArm: [0, 0, 1.15],
          leftLowerArm: [0, 0, 1.15],
        },
      },
      {
        time: 1.8,
        pose: {},
      },
    ],
  },

  raiseLeft: {
    duration: 1.2,
    frames: [
      { time: 0, pose: {} },
      {
        time: 0.6,
        pose: {
          leftUpperArm: [0, 0, 1.5],
          leftLowerArm: [0, 0, 0.1],
        },
      },
      {
        time: 1.2,
        pose: {
          leftUpperArm: [0, 0, 1.5],
          leftLowerArm: [0, 0, 0.1],
        },
      },
    ],
  },

  raiseRight: {
    duration: 1.2,
    frames: [
      { time: 0, pose: {} },
      {
        time: 0.6,
        pose: {
          rightUpperArm: [0, 0, -1.5],
          rightLowerArm: [0, 0, -0.1],
        },
      },
      {
        time: 1.2,
        pose: {
          rightUpperArm: [0, 0, -1.5],
          rightLowerArm: [0, 0, -0.1],
        },
      },
    ],
  },

  point: {
    duration: 1.5,
    frames: [
      { time: 0, pose: {} },
      {
        time: 0.45,
        pose: {
          rightUpperArm: [0, 0, -1.0],
          rightLowerArm: [0, 0, -0.5],
          rightHand: [0, 0, 0.2],
          head: [0, 0.12, 0],
        },
      },
      {
        time: 1.0,
        pose: {
          rightUpperArm: [0, 0, -1.0],
          rightLowerArm: [0, 0, -0.5],
          rightHand: [0, 0, 0.2],
          head: [0, 0.12, 0],
        },
      },
      {
        time: 1.5,
        pose: {},
      },
    ],
  },

  nod: {
    duration: 1.3,
    frames: [
      { time: 0, pose: {} },
      {
        time: 0.3,
        pose: {
          head: [0.25, 0, 0],
          neck: [0.08, 0, 0],
        },
      },
      {
        time: 0.65,
        pose: {
          head: [-0.1, 0, 0],
          neck: [-0.04, 0, 0],
        },
      },
      {
        time: 1.0,
        pose: {
          head: [0.16, 0, 0],
        },
      },
      {
        time: 1.3,
        pose: {},
      },
    ],
  },

  shakeHead: {
    duration: 1.4,
    frames: [
      { time: 0, pose: {} },
      {
        time: 0.3,
        pose: {
          head: [0, -0.28, 0],
          neck: [0, -0.1, 0],
        },
      },
      {
        time: 0.65,
        pose: {
          head: [0, 0.28, 0],
          neck: [0, 0.1, 0],
        },
      },
      {
        time: 1.0,
        pose: {
          head: [0, -0.18, 0],
        },
      },
      {
        time: 1.4,
        pose: {},
      },
    ],
  },

  celebrate: {
    duration: 2.5,
    frames: [
      { time: 0, pose: {} },
      {
        time: 0.7,
        pose: {
          leftUpperArm: [0, 0, 1.9],
          rightUpperArm: [0, 0, -1.9],
          leftLowerArm: [0, 0, 0.25],
          rightLowerArm: [0, 0, -0.25],
          chest: [-0.08, 0, 0],
          head: [-0.08, 0, 0],
        },
      },
      {
        time: 1.5,
        pose: {
          leftUpperArm: [0, 0, 1.75],
          rightUpperArm: [0, 0, -1.75],
          leftLowerArm: [0, 0, 0.3],
          rightLowerArm: [0, 0, -0.3],
          chest: [-0.08, 0, 0],
        },
      },
      {
        time: 2.5,
        pose: {},
      },
    ],
  },

  stretch: {
    duration: 3,
    frames: [
      { time: 0, pose: {} },
      {
        time: 1,
        pose: {
          leftUpperArm: [0, 0, 1.2],
          rightUpperArm: [0, 0, -1.2],
          leftLowerArm: [0, 0, 0.15],
          rightLowerArm: [0, 0, -0.15],
          chest: [-0.15, 0, 0],
        },
      },
      {
        time: 2,
        pose: {
          leftUpperArm: [0, 0, 1.2],
          rightUpperArm: [0, 0, -1.2],
          chest: [-0.1, 0, 0],
        },
      },
      {
        time: 3,
        pose: {},
      },
    ],
  },

  dance: {
    duration: 4.8,
    loop: true,
    frames: [
      {
        time: 0,
        pose: {
          chest: [0, -0.08, 0],
          leftUpperArm: [0, 0, 0.5],
          rightUpperArm: [0, 0, -0.5],
        },
      },
      {
        time: 1.2,
        pose: {
          chest: [0, 0.12, 0],
          hips: [0, 0.08, 0],
          leftUpperArm: [0, 0, 1.0],
          rightUpperArm: [0, 0, -0.3],
        },
      },
      {
        time: 2.4,
        pose: {
          chest: [0, -0.12, 0],
          hips: [0, -0.08, 0],
          leftUpperArm: [0, 0, 0.3],
          rightUpperArm: [0, 0, -1.0],
        },
      },
      {
        time: 3.6,
        pose: {
          chest: [0, 0.12, 0],
          hips: [0, 0.08, 0],
          leftUpperArm: [0, 0, 1.0],
          rightUpperArm: [0, 0, -0.3],
        },
      },
      {
        time: 4.8,
        pose: {
          chest: [0, -0.08, 0],
          hips: [0, -0.08, 0],
          leftUpperArm: [0, 0, 0.5],
          rightUpperArm: [0, 0, -0.5],
        },
      },
    ],
  },
};

export class MotionEngine {
  private vrm: any;

  private bones = new Map<BoneName, THREE.Object3D>();

  private baseRotations = new Map<BoneName, THREE.Euler>();

  private currentPose: Pose = {};

  private sequence: string[] = [];

  private sequenceIndex = 0;

  private elapsed = 0;

  private activeMotion: Motion | null = null;

  private activeMotionName = "Idle";

  private idleTime = 0;

  private stopped = false;

  constructor(vrm: any) {
    this.vrm = vrm;

    const boneNames = [
      "hips",
      "spine",
      "chest",
      "upperChest",
      "neck",
      "head",
      "leftShoulder",
      "rightShoulder",
      "leftUpperArm",
      "rightUpperArm",
      "leftLowerArm",
      "rightLowerArm",
      "leftHand",
      "rightHand",
      "leftUpperLeg",
      "rightUpperLeg",
    ];

    for (const name of boneNames) {
      const bone = vrm.humanoid.getNormalizedBoneNode(name);

      if (bone) {
        this.bones.set(name, bone);
        this.baseRotations.set(name, bone.rotation.clone());
      }
    }

    console.log(
      "AURA Motion Engine initialized:",
      Array.from(this.bones.keys())
    );
  }

  get status() {
    return this.activeMotionName;
  }

  get isPlaying() {
    return this.sequence.length > 0;
  }

  play(name: string) {
    if (!motions[name]) {
      console.warn("Unknown motion:", name);
      return;
    }

    this.playSequence([name]);
  }

  playSequence(names: string[]) {
    const validNames = names.filter((name) => motions[name]);

    if (!validNames.length) return;

    this.sequence = validNames;
    this.sequenceIndex = 0;
    this.elapsed = 0;
    this.activeMotion = motions[validNames[0]];
    this.activeMotionName = validNames[0];
    this.stopped = false;
  }

  stop() {
    this.sequence = [];
    this.sequenceIndex = 0;
    this.elapsed = 0;
    this.activeMotion = null;
    this.activeMotionName = "Idle";
    this.currentPose = {};
    this.stopped = true;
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

    let left = frames[0];
    let right = frames[frames.length - 1];

    for (let i = 0; i < frames.length - 1; i++) {
      if (
        this.elapsed >= frames[i].time &&
        this.elapsed <= frames[i + 1].time
      ) {
        left = frames[i];
        right = frames[i + 1];
        break;
      }
    }

    const span = right.time - left.time;

    let t = span > 0
      ? (this.elapsed - left.time) / span
      : 1;

    t = THREE.MathUtils.clamp(t, 0, 1);

    // Smooth transitions between keyframes.
    t = t * t * (3 - 2 * t);

    const allBones = new Set([
      ...Object.keys(left.pose),
      ...Object.keys(right.pose),
    ]);

    const result: Pose = {};

    for (const name of allBones) {
      const a = left.pose[name] ?? [0, 0, 0];
      const b = right.pose[name] ?? [0, 0, 0];

      result[name] = [
        THREE.MathUtils.lerp(a[0], b[0], t),
        THREE.MathUtils.lerp(a[1], b[1], t),
        THREE.MathUtils.lerp(a[2], b[2], t),
      ];
    }

    return result;
  }

  update(delta: number) {
    const dt = Math.min(delta, 0.05);

    this.idleTime += dt;

    if (this.activeMotion) {
      this.elapsed += dt;

      const duration = this.activeMotion.duration;

      if (this.elapsed >= duration) {
        if (this.activeMotion.loop) {
          this.elapsed %= duration;
        } else {
          this.advanceMotion();
        }
      }
    }

    const motionPose = this.getMotionPose();

    const breathing = Math.sin(this.idleTime * 1.7) * 0.012;
    const sway = Math.sin(this.idleTime * 0.65) * 0.025;
    const headSway = Math.sin(this.idleTime * 0.8) * 0.025;

    const idlePose: Pose = {
      chest: [breathing, sway, 0],
      spine: [breathing * 0.4, sway * 0.4, 0],
      head: [headSway * 0.35, headSway, 0],
      hips: [0, sway * 0.3, 0],
    };

    const allBones = new Set([
      ...Object.keys(motionPose),
      ...Object.keys(idlePose),
    ]);

    for (const name of allBones) {
      const bone = this.bones.get(name);
      const base = this.baseRotations.get(name);

      if (!bone || !base) continue;

      const motion = motionPose[name] ?? [0, 0, 0];
      const idle = idlePose[name] ?? [0, 0, 0];

      const targetX = base.x + motion[0] + idle[0];
      const targetY = base.y + motion[1] + idle[1];
      const targetZ = base.z + motion[2] + idle[2];

      bone.rotation.x = THREE.MathUtils.damp(
        bone.rotation.x,
        targetX,
        10,
        dt
      );

      bone.rotation.y = THREE.MathUtils.damp(
        bone.rotation.y,
        targetY,
        10,
        dt
      );

      bone.rotation.z = THREE.MathUtils.damp(
        bone.rotation.z,
        targetZ,
        10,
        dt
      );
    }
  }
}
