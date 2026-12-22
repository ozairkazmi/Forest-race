import * as THREE from 'three';
import { EmoteId } from '../shared/worldTypes';

export interface ExplorerRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  lanternMat: THREE.MeshStandardMaterial;
  tunicMat: THREE.MeshStandardMaterial;
  labelSprite: THREE.Sprite | null;
  chatSprite: THREE.Sprite;
  updateAnimation: (
    speed: number,
    isJumping: boolean,
    isSprinting: boolean,
    emote: EmoteId,
    dt: number,
    bankAngle: number,
  ) => void;
  setColor: (hex: string) => void;
  setChatBubble: (text: string | null) => void;
  dispose: () => void;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
  g.addColorStop(0.6, 'rgba(0, 0, 0, 0.2)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function createNameLabelSprite(name: string, accentColor: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(10, 18, 14, 0.78)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(12, 10, 232, 44, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 15), 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.8, 0.7, 1);
  sprite.position.set(0, 3.05, 0);
  sprite.renderOrder = 10;
  return sprite;
}

function drawSpeechBubble(canvas: HTMLCanvasElement, text: string) {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const clipped = text.length > 32 ? `${text.slice(0, 31)}…` : text;
  ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
  const tw = Math.min(440, Math.max(120, ctx.measureText(clipped).width + 44));
  const x = (canvas.width - tw) * 0.5;
  const y = 14;
  const h = 58;

  ctx.fillStyle = 'rgba(12, 23, 17, 0.92)';
  ctx.strokeStyle = 'rgba(110, 231, 183, 0.65)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(x, y, tw, h, 14);
  ctx.fill();
  ctx.stroke();

  // Tail triangle
  ctx.beginPath();
  ctx.moveTo(canvas.width * 0.5 - 10, y + h);
  ctx.lineTo(canvas.width * 0.5, y + h + 14);
  ctx.lineTo(canvas.width * 0.5 + 10, y + h);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clipped, canvas.width * 0.5, y + h * 0.5 + 1);
}

export function createExplorerCharacter(
  name: string,
  colorHex: string,
  showNameTag: boolean,
): ExplorerRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const disposables: { dispose: () => void }[] = [];

  const tunicMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    roughness: 0.72,
    metalness: 0.04,
  });
  const trousersMat = new THREE.MeshStandardMaterial({
    color: 0x262f2b,
    roughness: 0.84,
    metalness: 0.02,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xe6b89c,
    roughness: 0.58,
    metalness: 0.0,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x4b3423,
    roughness: 0.75,
    metalness: 0.08,
  });
  const bedrollMat = new THREE.MeshStandardMaterial({
    color: 0x6b7c59,
    roughness: 0.85,
  });
  const bootsMat = new THREE.MeshStandardMaterial({
    color: 0x3b2718,
    roughness: 0.78,
  });
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.9,
    roughness: 0.25,
  });
  disposables.push(tunicMat, trousersMat, skinMat, leatherMat, bedrollMat, bootsMat, lanternMat);

  // 1. Explorer Tunic Torso
  const torsoGeo = new THREE.CapsuleGeometry(0.32, 0.56, 6, 12);
  const torso = new THREE.Mesh(torsoGeo, tunicMat);
  torso.position.set(0, 1.38, 0);
  torso.castShadow = true;
  bodyGroup.add(torso);
  disposables.push(torsoGeo);

  // 2. Pelvis
  const pelvisGeo = new THREE.CylinderGeometry(0.31, 0.33, 0.34, 10);
  const pelvis = new THREE.Mesh(pelvisGeo, trousersMat);
  pelvis.position.set(0, 0.96, 0);
  pelvis.castShadow = true;
  bodyGroup.add(pelvis);
  disposables.push(pelvisGeo);

  // 3. Expedition Backpack + Rolled Sleeping Mat + Warm Trail Lantern
  const packGeo = new THREE.BoxGeometry(0.48, 0.58, 0.28);
  const pack = new THREE.Mesh(packGeo, leatherMat);
  pack.position.set(0, 1.4, -0.34);
  pack.castShadow = true;
  bodyGroup.add(pack);

  const rollGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.52, 8);
  rollGeo.rotateZ(Math.PI / 2);
  const roll = new THREE.Mesh(rollGeo, bedrollMat);
  roll.position.set(0, 1.74, -0.34);
  bodyGroup.add(roll);

  const lanternGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.16, 8);
  const lantern = new THREE.Mesh(lanternGeo, lanternMat);
  lantern.position.set(0.24, 1.16, -0.45);
  bodyGroup.add(lantern);
  disposables.push(packGeo, rollGeo, lanternGeo);

  // 4. Head + Explorer Hat / Hood Trim
  const headGeo = new THREE.SphereGeometry(0.24, 14, 14);
  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.set(0, 2.04, 0.02);
  head.castShadow = true;
  bodyGroup.add(head);

  const hatCrownGeo = new THREE.SphereGeometry(0.255, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.54);
  const hatCrown = new THREE.Mesh(hatCrownGeo, tunicMat);
  hatCrown.position.set(0, 2.07, 0.02);
  bodyGroup.add(hatCrown);

  const hatBrimGeo = new THREE.CylinderGeometry(0.36, 0.38, 0.04, 14);
  const hatBrim = new THREE.Mesh(hatBrimGeo, leatherMat);
  hatBrim.position.set(0, 2.12, 0.02);
  bodyGroup.add(hatBrim);
  disposables.push(headGeo, hatCrownGeo, hatBrimGeo);

  // 5. Articulated Arms
  const upperArmGeo = new THREE.CapsuleGeometry(0.095, 0.36, 5, 8);
  upperArmGeo.translate(0, -0.22, 0);
  const gloveGeo = new THREE.SphereGeometry(0.095, 8, 8);
  gloveGeo.translate(0, -0.48, 0);
  disposables.push(upperArmGeo, gloveGeo);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.42, 1.66, 0);
  const lArmMesh = new THREE.Mesh(upperArmGeo, skinMat);
  const lGloveMesh = new THREE.Mesh(gloveGeo, leatherMat);
  lArmMesh.castShadow = true;
  leftArm.add(lArmMesh, lGloveMesh);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.42, 1.66, 0);
  const rArmMesh = new THREE.Mesh(upperArmGeo, skinMat);
  const rGloveMesh = new THREE.Mesh(gloveGeo, leatherMat);
  rArmMesh.castShadow = true;
  rightArm.add(rArmMesh, rGloveMesh);
  bodyGroup.add(leftArm, rightArm);

  // 6. Articulated Legs + Hiking Boots
  const legGeo = new THREE.CapsuleGeometry(0.115, 0.56, 5, 8);
  legGeo.translate(0, -0.34, 0);
  const bootGeo = new THREE.BoxGeometry(0.22, 0.16, 0.38);
  bootGeo.translate(0, -0.78, 0.08);
  disposables.push(legGeo, bootGeo);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.17, 0.86, 0);
  const lLegMesh = new THREE.Mesh(legGeo, trousersMat);
  const lBootMesh = new THREE.Mesh(bootGeo, bootsMat);
  lLegMesh.castShadow = true;
  lBootMesh.castShadow = true;
  leftLeg.add(lLegMesh, lBootMesh);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.17, 0.86, 0);
  const rLegMesh = new THREE.Mesh(legGeo, trousersMat);
  const rBootMesh = new THREE.Mesh(bootGeo, bootsMat);
  rLegMesh.castShadow = true;
  rBootMesh.castShadow = true;
  rightLeg.add(rLegMesh, rBootMesh);
  bodyGroup.add(leftLeg, rightLeg);

  // 7. Ground Contact Shadow Disc
  const shadowTex = createContactShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(1.7, 1.7);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.52,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.position.y = 0.04;
  root.add(shadowPlane);
  disposables.push(shadowTex, shadowGeo, shadowMat);

  // 8. Explorer Floating Name Tag
  let labelSprite: THREE.Sprite | null = null;
  if (showNameTag) {
    labelSprite = createNameLabelSprite(name, colorHex);
    root.add(labelSprite);
    const sMat = labelSprite.material as THREE.SpriteMaterial;
    disposables.push(sMat);
    if (sMat.map) disposables.push(sMat.map);
  }

  // 9. Floating 3D Chat Speech Bubble
  const chatCanvas = document.createElement('canvas');
  chatCanvas.width = 512;
  chatCanvas.height = 96;
  const chatTex = new THREE.CanvasTexture(chatCanvas);
  chatTex.colorSpace = THREE.SRGBColorSpace;
  const chatMat = new THREE.SpriteMaterial({
    map: chatTex,
    transparent: true,
    depthTest: false,
  });
  const chatSprite = new THREE.Sprite(chatMat);
  chatSprite.scale.set(4.6, 0.88, 1);
  chatSprite.position.set(0, showNameTag ? 3.85 : 3.25, 0);
  chatSprite.renderOrder = 12;
  chatSprite.visible = false;
  root.add(chatSprite);
  disposables.push(chatTex, chatMat);

  let lastBubbleText: string | null = null;
  let stridePhase = 0;
  let emotePhase = 0;

  return {
    root,
    bodyGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    lanternMat,
    tunicMat,
    labelSprite,
    chatSprite,
    setColor: (hex: string) => {
      tunicMat.color.set(hex);
    },
    setChatBubble: (text: string | null) => {
      if (text === lastBubbleText) return;
      lastBubbleText = text;
      if (!text) {
        chatSprite.visible = false;
        return;
      }
      drawSpeechBubble(chatCanvas, text);
      chatTex.needsUpdate = true;
      chatSprite.visible = true;
    },
    updateAnimation: (speed, isJumping, isSprinting, emote, dt, bankAngle) => {
      const speedNorm = Math.min(1.4, speed / 18);
      emotePhase += dt * 4.5;

      // Reset arm Z rotations smoothly unless an emote overrides them
      let targetLArmZ = 0;
      let targetRArmZ = 0;

      if (isJumping) {
        leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, 0.55, 12, dt);
        rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, -0.45, 12, dt);
        leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, -0.9, 12, dt);
        rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, 0.4, 12, dt);
        bodyGroup.position.y = THREE.MathUtils.damp(bodyGroup.position.y, 0.08, 10, dt);
      } else if (speed > 0.6) {
        stridePhase += dt * (7.2 + speed * 0.45);
        const swing = Math.sin(stridePhase) * (0.45 + 0.52 * speedNorm);
        leftLeg.rotation.x = swing;
        rightLeg.rotation.x = -swing;
        leftArm.rotation.x = -swing * 0.9;
        rightArm.rotation.x = swing * 0.9;
        bodyGroup.position.y = Math.abs(Math.sin(stridePhase)) * 0.1 * speedNorm;
      } else if (emote === 'wave') {
        leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, 0, 10, dt);
        rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, 0, 10, dt);
        leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, 0.1, 10, dt);
        rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, -2.4, 12, dt);
        targetRArmZ = 0.4 + Math.sin(emotePhase * 1.9) * 0.45;
        bodyGroup.position.y = THREE.MathUtils.damp(bodyGroup.position.y, 0, 10, dt);
      } else if (emote === 'cheer') {
        leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, 0, 10, dt);
        rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, 0, 10, dt);
        leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, -2.6, 12, dt);
        rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, -2.6, 12, dt);
        targetLArmZ = -0.35;
        targetRArmZ = 0.35;
        bodyGroup.position.y = Math.abs(Math.sin(emotePhase * 1.6)) * 0.32;
      } else if (emote === 'sit') {
        leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, -1.35, 10, dt);
        rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, -1.35, 10, dt);
        leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, -0.45, 10, dt);
        rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, -0.45, 10, dt);
        bodyGroup.position.y = THREE.MathUtils.damp(bodyGroup.position.y, -0.62, 10, dt);
      } else if (emote === 'point') {
        leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, 0, 10, dt);
        rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, 0, 10, dt);
        leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, 0.1, 10, dt);
        rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, -1.48, 12, dt);
        bodyGroup.position.y = THREE.MathUtils.damp(bodyGroup.position.y, 0, 10, dt);
      } else {
        stridePhase += dt * 1.9;
        leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, 0, 10, dt);
        rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, 0, 10, dt);
        leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, Math.sin(stridePhase) * 0.04, 8, dt);
        rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, -Math.sin(stridePhase) * 0.04, 8, dt);
        bodyGroup.position.y = THREE.MathUtils.damp(bodyGroup.position.y, 0, 10, dt);
      }

      leftArm.rotation.z = THREE.MathUtils.damp(leftArm.rotation.z, targetLArmZ, 12, dt);
      rightArm.rotation.z = THREE.MathUtils.damp(rightArm.rotation.z, targetRArmZ, 12, dt);

      const targetPitch = isSprinting && speed > 4 ? 0.22 : speed > 1.5 ? 0.1 : 0;
      bodyGroup.rotation.x = THREE.MathUtils.damp(bodyGroup.rotation.x, targetPitch, 10, dt);
      bodyGroup.rotation.z = THREE.MathUtils.damp(bodyGroup.rotation.z, bankAngle, 10, dt);
      lanternMat.emissiveIntensity = isSprinting ? 1.5 : 0.85;
    },
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
