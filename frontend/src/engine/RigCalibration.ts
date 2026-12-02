import * as THREE from "three";

export type RigBoneName =
  | "hips" | "spine" | "chest" | "upperChest" | "neck" | "head"
  | "leftShoulder" | "rightShoulder" | "leftUpperArm" | "rightUpperArm"
  | "leftLowerArm" | "rightLowerArm" | "leftHand" | "rightHand"
  | "leftUpperLeg" | "rightUpperLeg" | "leftLowerLeg" | "rightLowerLeg"
  | "leftFoot" | "rightFoot" | "leftToes" | "rightToes";

export type JointOffset = [number, number, number];
export type JointLimit = { min: JointOffset; max: JointOffset };

export interface CalibratedRig {
  bones: Map<string, THREE.Object3D>;
  baseRotations: Map<string, THREE.Euler>;
  available: string[];
  missing: string[];
  segmentLengths: Record<string, number>;
  armAxes: Record<string, Record<string, number[]>>;
  limbAxes: Record<string, { restDirection: number[]; restAngle: number; axis: "x" | "y" | "z"; response: number; sign: number }>;
}

/**
 * Conservative local-Euler safety envelopes for normalized VRM humanoid bones.
 * These are motion-system guardrails, not claims of medical/anatomical limits.
 * Values are intentionally broad enough to preserve the existing authored clips.
 */
const JOINT_LIMITS: Partial<Record<RigBoneName, JointLimit>> = {
  hips:       { min: [-0.45, -0.50, -0.30], max: [0.45, 0.50, 0.30] },
  spine:      { min: [-0.35, -0.35, -0.25], max: [0.35, 0.35, 0.25] },
  chest:      { min: [-0.40, -0.40, -0.30], max: [0.40, 0.40, 0.30] },
  upperChest: { min: [-0.35, -0.35, -0.25], max: [0.35, 0.35, 0.25] },
  neck:       { min: [-0.38, -0.48, -0.32], max: [0.38, 0.48, 0.32] },
  head:       { min: [-0.48, -0.62, -0.40], max: [0.48, 0.62, 0.40] },
  leftShoulder:  { min: [-0.45, -0.45, -0.55], max: [0.45, 0.45, 0.55] },
  rightShoulder: { min: [-0.45, -0.45, -0.55], max: [0.45, 0.45, 0.55] },
  leftUpperArm:  { min: [-1.25, -1.25, -2.15], max: [1.25, 1.25, 2.15] },
  rightUpperArm: { min: [-1.25, -1.25, -2.15], max: [1.25, 1.25, 2.15] },
  // X is axial forearm roll; Z is the elbow hinge axis for this avatar.
  leftLowerArm:  { min: [-1.75, -0.65, -1.75], max: [1.75, 0.65, 1.75] },
  rightLowerArm: { min: [-1.75, -0.65, -1.75], max: [1.75, 0.65, 1.75] },
  // Wrist X carries the measured forearm-axis palm roll (about +/- 90 deg).
  // Y/Z remain conservative to avoid unwanted wrist deviation.
  leftHand:  { min: [-1.80, -0.65, -0.65], max: [1.80, 0.65, 0.65] },
  rightHand: { min: [-1.80, -0.65, -0.65], max: [1.80, 0.65, 0.65] },
  leftUpperLeg:  { min: [-0.85, -0.65, -0.55], max: [0.85, 0.65, 0.55] },
  rightUpperLeg: { min: [-0.85, -0.65, -0.55], max: [0.85, 0.65, 0.55] },
  leftLowerLeg:  { min: [-0.15, -0.35, -0.20], max: [2.35, 0.35, 0.20] },
  rightLowerLeg: { min: [-0.15, -0.35, -0.20], max: [2.35, 0.35, 0.20] },
  leftFoot:  { min: [-0.65, -0.40, -0.45], max: [0.65, 0.40, 0.45] },
  rightFoot: { min: [-0.65, -0.40, -0.45], max: [0.65, 0.40, 0.45] },
  leftToes:  { min: [-0.45, -0.30, -0.30], max: [0.45, 0.30, 0.30] },
  rightToes: { min: [-0.45, -0.30, -0.30], max: [0.45, 0.30, 0.30] },
};

const BONE_NAMES: RigBoneName[] = [
  "hips", "spine", "chest", "upperChest", "neck", "head",
  "leftShoulder", "rightShoulder", "leftUpperArm", "rightUpperArm",
  "leftLowerArm", "rightLowerArm", "leftHand", "rightHand",
  "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg",
  "leftFoot", "rightFoot", "leftToes", "rightToes",
];

const FINGER_BONES: RigBoneName[] = (["Thumb", "Index", "Middle", "Ring", "Little"] as const)
  .flatMap((finger) => (["Metacarpal", "Proximal", "Intermediate", "Distal"] as const)
    .map((joint) => `left${finger}${joint}` as RigBoneName)
    .concat((["Metacarpal", "Proximal", "Intermediate", "Distal"] as const)
      .map((joint) => `right${finger}${joint}` as RigBoneName)));

const SEGMENTS: Array<[RigBoneName, RigBoneName]> = [
  ["hips", "spine"], ["spine", "chest"], ["chest", "neck"], ["neck", "head"],
  ["leftUpperArm", "leftLowerArm"], ["leftLowerArm", "leftHand"],
  ["rightUpperArm", "rightLowerArm"], ["rightLowerArm", "rightHand"],
  ["leftUpperLeg", "leftLowerLeg"], ["leftLowerLeg", "leftFoot"],
  ["rightUpperLeg", "rightLowerLeg"], ["rightLowerLeg", "rightFoot"],
];

export function calibrateVRMRig(vrm: any): CalibratedRig {
  const bones = new Map<string, THREE.Object3D>();
  const baseRotations = new Map<string, THREE.Euler>();
  const available: string[] = [];
  const missing: string[] = [];

  for (const name of [...BONE_NAMES, ...FINGER_BONES]) {
    const node = vrm.humanoid.getNormalizedBoneNode(name);
    if (!node) {
      missing.push(name);
      continue;
    }
    bones.set(name, node);
    // This avatar's forearm runs along local X. X is axial roll; Z bends
    // the forearm upward. ZXY composes roll first, then elbow flexion.
    if (name === "leftLowerArm" || name === "rightLowerArm") {
      node.rotation.order = "ZXY";
      node.rotation.setFromQuaternion(node.quaternion, "ZXY");
    }
    baseRotations.set(name, node.rotation.clone());
    available.push(name);
  }

  vrm.scene.updateMatrixWorld(true);

  // Runtime orientation diagnostics use the normalized VRM nodes that MotionEngine
  // actually animates (not the source GLTF node axes).
  const armAxes: Record<string, Record<string, number[]>> = {};
  for (const side of ["left", "right"] as const) {
    const lower = bones.get(`${side}LowerArm`);
    const hand = bones.get(`${side}Hand`);
    const index = bones.get(`${side}IndexProximal`);
    const little = bones.get(`${side}LittleProximal`);
    const middle = bones.get(`${side}MiddleProximal`);
    if (!lower || !hand || !index || !little || !middle) continue;

    const lowerQ = new THREE.Quaternion();
    lower.getWorldQuaternion(lowerQ);
    const inverseLowerQ = lowerQ.clone().invert();
    const lowerPos = lower.getWorldPosition(new THREE.Vector3());
    const handPos = hand.getWorldPosition(new THREE.Vector3());
    const indexPos = index.getWorldPosition(new THREE.Vector3());
    const littlePos = little.getWorldPosition(new THREE.Vector3());
    const middlePos = middle.getWorldPosition(new THREE.Vector3());

    const toLocalDirection = (direction: THREE.Vector3) =>
      direction.normalize().applyQuaternion(inverseLowerQ);
    const forearmAxis = toLocalDirection(handPos.clone().sub(lowerPos));
    const fingerAxis = toLocalDirection(middlePos.clone().sub(handPos));
    const handWidthAxis = toLocalDirection(littlePos.clone().sub(indexPos));
    // The prior cross-product order produced the back-of-hand normal for this VRM.
    // Reverse it so the calibrated normal represents the palm-facing side.
    const palmNormal = handWidthAxis.clone().cross(fingerAxis).normalize();
    const avatarForward = toLocalDirection(new THREE.Vector3(0, 0, 1));

    // Find the signed rotation around the forearm's own longitudinal axis
    // that turns the measured palm normal toward avatar-forward.
    const targetOnRollPlane = avatarForward.clone()
      .addScaledVector(forearmAxis, -avatarForward.dot(forearmAxis)).normalize();
    const palmOnRollPlane = palmNormal.clone()
      .addScaledVector(forearmAxis, -palmNormal.dot(forearmAxis)).normalize();
    const palmForwardRoll = Math.atan2(
      forearmAxis.dot(palmOnRollPlane.clone().cross(targetOnRollPlane)),
      THREE.MathUtils.clamp(palmOnRollPlane.dot(targetOnRollPlane), -1, 1),
    );

    const rounded = (v: THREE.Vector3) => v.toArray().map((n) => Number(n.toFixed(4)));
    armAxes[side] = {
      forearmLongitudinal: rounded(forearmAxis),
      fingersDirection: rounded(fingerAxis),
      handWidth: rounded(handWidthAxis),
      palmNormal: rounded(palmNormal),
      avatarForwardInForearmSpace: rounded(avatarForward),
      palmForwardAlignment: [Number(palmNormal.dot(avatarForward).toFixed(4))],
      // Convert the signed angle around the anatomical forearm axis (which
      // points -X on the right arm) into the node's local Euler-X convention.
      palmForwardRollRadians: [Number(palmForwardRoll.toFixed(4))],
      palmForwardRollDegrees: [Number(THREE.MathUtils.radToDeg(palmForwardRoll).toFixed(2))],
      palmForwardRollEulerX: [Number((palmForwardRoll * Math.sign(forearmAxis.x || 1)).toFixed(4))],
    };
  }
  // Empirically probe each normalized joint's local Euler axes. We perturb
  // one axis at a time, measure the child-bone direction in world XY, then
  // restore the exact imported rest rotation. This avoids assuming a T-pose
  // or guessing whether a rig bends on X, Y or Z.
  const limbAxes: CalibratedRig["limbAxes"] = {};
  const limbPairs: Array<[string, string]> = [
    ["leftUpperArm", "leftLowerArm"], ["rightUpperArm", "rightLowerArm"],
    ["leftLowerArm", "leftHand"], ["rightLowerArm", "rightHand"],
    ["leftUpperLeg", "leftLowerLeg"], ["rightUpperLeg", "rightLowerLeg"],
    ["leftLowerLeg", "leftFoot"], ["rightLowerLeg", "rightFoot"],
  ];
  const wrapRadians = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
  for (const [jointName, childName] of limbPairs) {
    const joint = bones.get(jointName);
    const child = bones.get(childName);
    const base = baseRotations.get(jointName);
    if (!joint || !child || !base) continue;
    vrm.scene.updateMatrixWorld(true);
    const origin = joint.getWorldPosition(new THREE.Vector3());
    const childPosition = child.getWorldPosition(new THREE.Vector3());
    const restVector = childPosition.sub(origin);
    if (restVector.lengthSq() < 1e-8) continue;
    const restAngle = Math.atan2(restVector.y, restVector.x);
    let bestAxis: "x" | "y" | "z" = "z";
    let bestResponse = 0;
    for (const axis of ["x", "y", "z"] as const) {
      joint.rotation.set(base.x, base.y, base.z, base.order);
      joint.rotation[axis] += 0.08;
      vrm.scene.updateMatrixWorld(true);
      const movedOrigin = joint.getWorldPosition(new THREE.Vector3());
      const movedChild = child.getWorldPosition(new THREE.Vector3());
      const movedAngle = Math.atan2(movedChild.y - movedOrigin.y, movedChild.x - movedOrigin.x);
      const response = wrapRadians(movedAngle - restAngle) / 0.08;
      if (Math.abs(response) > Math.abs(bestResponse)) {
        bestResponse = response;
        bestAxis = axis;
      }
    }
    joint.rotation.set(base.x, base.y, base.z, base.order);
    vrm.scene.updateMatrixWorld(true);
    limbAxes[jointName] = {
      restDirection: restVector.normalize().toArray().map((n) => Number(n.toFixed(4))),
      restAngle: Number(restAngle.toFixed(4)),
      axis: bestAxis,
      response: Number(bestResponse.toFixed(4)),
      sign: Math.sign(bestResponse),
    };
  }

  const segmentLengths: Record<string, number> = {};
  for (const [from, to] of SEGMENTS) {
    const a = bones.get(from);
    const b = bones.get(to);
    if (!a || !b) continue;
    const start = new THREE.Vector3();
    const end = new THREE.Vector3();
    a.getWorldPosition(start);
    b.getWorldPosition(end);
    const length = start.distanceTo(end);
    if (Number.isFinite(length) && length > 0.0001) {
      segmentLengths[`${from}To${to}`] = Number(length.toFixed(4));
    }
  }

  return { bones, baseRotations, available, missing, segmentLengths, armAxes, limbAxes };
}

export function constrainJointOffset(name: string, offset: JointOffset): JointOffset {
  const limit = JOINT_LIMITS[name as RigBoneName];
  if (!limit) return offset;
  return [
    THREE.MathUtils.clamp(offset[0], limit.min[0], limit.max[0]),
    THREE.MathUtils.clamp(offset[1], limit.min[1], limit.max[1]),
    THREE.MathUtils.clamp(offset[2], limit.min[2], limit.max[2]),
  ];
}

/** Faster response for gaze/head, slower response for the body's centre of mass. */
export function getJointResponse(name: string): number {
  if (name === "head") return 13;
  if (name === "neck") return 11;
  if (name === "leftShoulder" || name === "rightShoulder") return 9;
  if (name === "chest" || name === "upperChest" || name === "spine") return 7;
  if (name === "hips") return 6;
  if (name.includes("UpperArm") || name.includes("LowerArm") || name.includes("Hand")) return 10;
  if (name.includes("UpperLeg") || name.includes("LowerLeg") || name.includes("Foot")) return 8;
  return 10;
}
