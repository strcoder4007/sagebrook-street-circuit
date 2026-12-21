import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Shape,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type ColorRepresentation,
  type Material,
  type Texture,
} from 'three';
import { clamp, damp } from '../utils/MathUtils';
import { mergeStaticGroup } from '../utils/StaticMerge';

/** Real-world Hilux double-cab proportions used by the procedural model. */
export const HILUX = {
  frontAxleZ: 1.56,
  rearAxleZ: -1.5,
  wheelRadius: 0.405,
  trackHalf: 0.84,
  tireWidth: 0.29,
} as const;

export interface CarVisualState {
  speed: number;
  steeringAngle: number;
  wheelSpin: number;
  longitudinalAccel: number;
  lateralAccel: number;
  braking: boolean;
  reversing: boolean;
  nitroActive: boolean;
  time: number;
}

export interface CarModelOptions {
  /** Body paint colour; rivals use blue, yellow and green variants. */
  paintColor?: number;
}

const SHELL_PROFILE: readonly (readonly [number, number])[] = [
  [-2.52, 0.44],
  [2.5, 0.44],
  [2.62, 0.72],
  [2.6, 1.04],
  [2.48, 1.1],
  [1.32, 1.2],
  [1.14, 1.17],
  [-0.7, 1.17],
  [-0.78, 1.12],
  [-2.44, 1.12],
  [-2.56, 0.98],
  [-2.58, 0.66],
];

const GREENHOUSE_PROFILE: readonly (readonly [number, number])[] = [
  [1.18, 1.16],
  [0.68, 1.79],
  [-0.42, 1.82],
  [-0.66, 1.16],
];

const ROOF_PROFILE: readonly (readonly [number, number])[] = [
  [0.74, 1.77],
  [0.66, 1.85],
  [-0.4, 1.885],
  [-0.53, 1.81],
];

/** Extrudes a side-profile polygon (z, y) across the car's width (X). */
function extrudeProfile(points: readonly (readonly [number, number])[], width: number): ExtrudeGeometry {
  const shape = new Shape();
  shape.moveTo(points[0]![0], points[0]![1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i]![0], points[i]![1]);
  shape.closePath();
  const geometry = new ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: false,
    steps: 1,
    curveSegments: 1,
  });
  geometry.translate(0, 0, -width / 2);
  geometry.rotateY(-Math.PI / 2);
  return geometry;
}

function createCanvasTexture(
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => void,
): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas context unavailable');
  draw(context, canvas);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function drawSpacedText(
  context: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  baselineY: number,
  spacing: number,
): void {
  const letters = [...text];
  const widths = letters.map((letter) => context.measureText(letter).width);
  const total = widths.reduce((sum, width) => sum + width, 0) + spacing * (letters.length - 1);
  let x = centerX - total / 2;
  context.textAlign = 'left';
  letters.forEach((letter, index) => {
    context.fillText(letter, x, baselineY);
    x += widths[index]! + spacing;
  });
}

function createPlateTexture(text: string): CanvasTexture {
  return createCanvasTexture(256, 64, (ctx) => {
    ctx.fillStyle = '#f3f0e6';
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#1b1e21';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 60);
    ctx.fillStyle = '#1c4b8f';
    ctx.fillRect(4, 4, 34, 56);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 15px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('UK', 21, 33);
    ctx.fillStyle = '#15181b';
    ctx.font = '700 38px Arial, Helvetica, sans-serif';
    ctx.fillText(text, 148, 35);
  });
}

function createContactShadowTexture(): CanvasTexture {
  return createCanvasTexture(128, 128, (ctx) => {
    ctx.clearRect(0, 0, 128, 128);
    const gradient = ctx.createRadialGradient(64, 64, 12, 64, 64, 62);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    gradient.addColorStop(0.58, 'rgba(0, 0, 0, 0.42)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.save();
    ctx.translate(64, 64);
    ctx.scale(1, 1.25);
    ctx.translate(-64, -64);
    ctx.fillStyle = gradient;
    ctx.fillRect(-16, -40, 160, 208);
    ctx.restore();
  });
}

function createTailgateTexture(): CanvasTexture {
  return createCanvasTexture(512, 128, (ctx) => {
    ctx.clearRect(0, 0, 512, 128);
    ctx.font = '900 94px "Arial Black", Impact, Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    drawSpacedText(ctx, 'HILUX', 256, 70, 10);
    ctx.fillStyle = '#1c1f23';
    drawSpacedText(ctx, 'HILUX', 256, 66, 10);
  });
}

/**
 * Detailed procedural modern Toyota Hilux double-cab pickup.
 * Layers: sculpted body shell, dark greenhouse with pillars, open cargo bed,
 * sports bar, LED lighting, alloy wheels, nitrous bottle, plates and exhaust
 * flames. All parts are ordinary Three.js geometry and can be replaced by a
 * GLB later while keeping `applyState` / the Car physics unchanged.
 */
export class CarModel {
  readonly root = new Group();

  private readonly bodyPivot = new Group();
  private readonly body = new Group();
  private readonly frontSteerGroups: Group[] = [];
  private readonly wheelSpinGroups: Group[] = [];
  private readonly flameGroups: Group[] = [];
  private readonly flameOuterMeshes: Mesh[] = [];
  private readonly flameInnerMeshes: Mesh[] = [];
  private readonly paintColor: number;
  private readonly paintDarkColor: Color;
  private readonly contactShadowMaterial: MeshBasicMaterial;

  private readonly geometries: BufferGeometry[] = [];
  private readonly mergedGeometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private readonly textures: Texture[] = [];

  private readonly unitBox: BoxGeometry;
  private readonly unitCylinder: CylinderGeometry;
  private readonly unitPlane: PlaneGeometry;
  private readonly tireGeometry: CylinderGeometry;
  private readonly discGeometry: CylinderGeometry;
  private readonly rimLipGeometry: TorusGeometry;
  private readonly flareGeometry: TorusGeometry;
  private readonly flameOuterGeometry: ConeGeometry;
  private readonly flameInnerGeometry: ConeGeometry;

  private paint!: MeshLambertMaterial;
  private paintDark!: MeshLambertMaterial;
  private blackTrim!: MeshLambertMaterial;
  private darkSteel!: MeshLambertMaterial;
  private steel!: MeshLambertMaterial;
  private chrome!: MeshLambertMaterial;
  private glass!: MeshLambertMaterial;
  private mirror!: MeshLambertMaterial;
  private grille!: MeshLambertMaterial;
  private headLight!: MeshLambertMaterial;
  private drl!: MeshLambertMaterial;
  private amber!: MeshLambertMaterial;
  private tailLight!: MeshLambertMaterial;
  private reverseLight!: MeshLambertMaterial;
  private reflector!: MeshLambertMaterial;
  private tire!: MeshLambertMaterial;
  private tread!: MeshLambertMaterial;
  private rim!: MeshLambertMaterial;
  private rimDark!: MeshLambertMaterial;
  private disc!: MeshLambertMaterial;
  private caliper!: MeshLambertMaterial;
  private bedLiner!: MeshLambertMaterial;
  private nitroBottle!: MeshLambertMaterial;
  private flameOuter!: MeshBasicMaterial;
  private flameInner!: MeshBasicMaterial;
  private plateMaterial!: MeshBasicMaterial;

  private pitch = 0;
  private roll = 0;

  constructor(options: CarModelOptions = {}) {
    this.root.name = 'ToyotaHilux';
    this.paintColor = options.paintColor ?? 0xdc5521;
    this.paintDarkColor = new Color(this.paintColor).multiplyScalar(0.84);

    this.unitBox = this.trackGeometry(new BoxGeometry(1, 1, 1));
    this.unitCylinder = this.trackGeometry(new CylinderGeometry(1, 1, 1, 6));
    this.unitPlane = this.trackGeometry(new PlaneGeometry(1, 1));
    this.tireGeometry = this.trackGeometry(new CylinderGeometry(1, 1, 1, 12));
    this.discGeometry = this.trackGeometry(new CylinderGeometry(1, 1, 1, 12));
    this.rimLipGeometry = this.trackGeometry(new TorusGeometry(0.245, 0.022, 4, 10));
    this.flareGeometry = this.trackGeometry(new TorusGeometry(0.47, 0.06, 4, 8, Math.PI));
    this.flameOuterGeometry = this.trackGeometry(new ConeGeometry(0.075, 0.75, 7, 1, true));
    this.flameInnerGeometry = this.trackGeometry(new ConeGeometry(0.04, 0.46, 6, 1, true));

    // Sprung body leans around a pivot near axle height; wheels stay planted.
    this.bodyPivot.position.y = 0.6;
    this.root.add(this.bodyPivot);
    this.body.position.y = -0.6;
    this.bodyPivot.add(this.body);

    this.createMaterials();
    // Soft dark blob under the truck adds grounding beyond the directional shadow.
    const shadowTexture = this.canvasTexture(createContactShadowTexture());
    this.contactShadowMaterial = this.basic(
      new MeshBasicMaterial({
        map: shadowTexture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        opacity: 0.55,
      }),
    );
    const contactShadow = this.addMesh(this.root, this.unitPlane, this.contactShadowMaterial, 0, 0.022, 0, -Math.PI / 2, 0, 0);
    contactShadow.scale.set(4.9, 6.9, 1);
    contactShadow.castShadow = false;
    contactShadow.receiveShadow = false;
    contactShadow.renderOrder = 1;

    this.buildBodyShell();
    this.buildGreenhouse();
    this.buildCargoBed();
    this.buildFrontFascia();
    this.buildRearFascia();
    this.buildSideDetails();
    this.buildWheels();
    // Bake the 120+ static body parts into a few material-bucketed meshes;
    // wheels and exhaust flames stay separate because they animate.
    this.mergedGeometries.push(...mergeStaticGroup(this.body, this.materials, false));
    this.buildExhaustFlames();
    this.resetPose();
  }

  /** Clears transient wheel/steer/lean state, e.g. after a debug teleport or restart. */
  resetPose(): void {
    this.pitch = 0;
    this.roll = 0;
    this.bodyPivot.position.y = 0.6;
    this.bodyPivot.rotation.set(0, 0, 0);
    for (const steer of this.frontSteerGroups) steer.rotation.y = 0;
    for (const spin of this.wheelSpinGroups) spin.rotation.x = 0;
    for (const group of this.flameGroups) group.visible = false;
    this.tailLight.emissiveIntensity = 0.35;
    this.reverseLight.emissiveIntensity = 0;
  }

  applyState(state: CarVisualState, dt: number): void {
    for (const steer of this.frontSteerGroups) steer.rotation.y = state.steeringAngle;
    for (const spin of this.wheelSpinGroups) spin.rotation.x = state.wheelSpin;

    // Pitch: squat under acceleration, dive under braking. Roll: lean out of bends.
    const pitchTarget = clamp(-state.longitudinalAccel * 0.0022, -0.03, 0.038);
    const rollTarget = clamp(state.lateralAccel * 0.0024, -0.048, 0.048);
    this.pitch = damp(this.pitch, pitchTarget, 7, dt);
    this.roll = damp(this.roll, rollTarget, 7, dt);
    this.bodyPivot.rotation.x = this.pitch;
    this.bodyPivot.rotation.z = this.roll;

    const speedShake = clamp(Math.abs(state.speed) / 12, 0, 1) * 0.0007 * Math.sin(state.time * 31);
    const nitroShake = state.nitroActive ? 0.0032 * Math.sin(state.time * 57) : 0;
    this.bodyPivot.position.y = 0.6 + speedShake + nitroShake;

    this.tailLight.emissiveIntensity = state.braking ? 3.0 : 0.35;
    this.reverseLight.emissiveIntensity = state.reversing ? 2.6 : 0;

    for (const group of this.flameGroups) group.visible = state.nitroActive;
    if (state.nitroActive) {
      for (let i = 0; i < this.flameOuterMeshes.length; i++) {
        const flicker =
          0.84 + 0.24 * Math.sin(state.time * 61 + i * 2.3) + 0.12 * Math.sin(state.time * 103 + i * 1.7);
        const outer = this.flameOuterMeshes[i]!;
        outer.scale.set(1 + 0.12 * flicker, flicker * 1.15, 1 + 0.12 * flicker);
        const inner = this.flameInnerMeshes[i]!;
        inner.scale.set(1, 0.85 + 0.25 * Math.abs(Math.sin(state.time * 73 + i)), 1);
      }
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.clear();
    for (const geometry of this.mergedGeometries) geometry.dispose();
    this.mergedGeometries.length = 0;
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    for (const texture of this.textures) texture.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
  }

  private trackGeometry<T extends BufferGeometry>(geometry: T): T {
    this.geometries.push(geometry);
    return geometry;
  }

  private standard(
    color: ColorRepresentation,
    _roughness: number,
    _metalness = 0,
    emissive?: ColorRepresentation,
    emissiveIntensity = 1,
  ): MeshLambertMaterial {
    const material = new MeshLambertMaterial({
      color,
      flatShading: true,
    });
    if (emissive !== undefined) {
      material.emissive.set(emissive);
      material.emissiveIntensity = emissiveIntensity;
    }
    this.materials.push(material);
    return material;
  }

  private basic(material: MeshBasicMaterial): MeshBasicMaterial {
    this.materials.push(material);
    return material;
  }

  private canvasTexture(texture: CanvasTexture): CanvasTexture {
    this.textures.push(texture);
    return texture;
  }

  private createMaterials(): void {
    this.paint = this.standard(this.paintColor, 0.34, 0.28);
    this.paintDark = this.standard(this.paintDarkColor, 0.4, 0.24);
    this.blackTrim = this.standard(0x1c1f22, 0.72, 0.05);
    this.darkSteel = this.standard(0x30353a, 0.5, 0.32);
    this.steel = this.standard(0xc2c7cc, 0.3, 0.35);
    this.chrome = this.standard(0xdfe2e5, 0.18, 0.35);
    this.glass = this.standard(0x223a46, 0.08, 0.3);
    this.mirror = this.standard(0x9bb7c7, 0.08, 0.3);
    this.grille = this.standard(0x0e1012, 0.68, 0.05);
    this.headLight = this.standard(0xe8f5ff, 0.18, 0.1, 0xdaf0ff, 1.8);
    this.drl = this.standard(0xf4fbff, 0.2, 0, 0xe6f6ff, 2.6);
    this.amber = this.standard(0xff9b24, 0.4, 0.05, 0xff7a00, 0.8);
    this.tailLight = this.standard(0x6f1010, 0.32, 0.05, 0xff1616, 0.35);
    this.reverseLight = this.standard(0x6c737a, 0.3, 0.05, 0xffffff, 0);
    this.reflector = this.standard(0xb61d1d, 0.35, 0.05, 0x500000, 0.2);
    this.tire = this.standard(0x151618, 0.96, 0);
    this.tread = this.standard(0x26292d, 0.94, 0);
    this.rim = this.standard(0xb8bdc4, 0.28, 0.35);
    this.rimDark = this.standard(0x373b41, 0.55, 0.3);
    this.disc = this.standard(0x64686e, 0.5, 0.3);
    this.caliper = this.standard(0xd0392f, 0.5, 0.1);
    this.bedLiner = this.standard(0x25282b, 0.9, 0);
    this.nitroBottle = this.standard(0x1f73e8, 0.28, 0.35, 0x0a2a66, 0.3);
    this.flameOuter = this.basic(
      new MeshBasicMaterial({
        color: 0xff7a1f,
        transparent: true,
        opacity: 0.72,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.flameInner = this.basic(
      new MeshBasicMaterial({
        color: 0x6fd8ff,
        transparent: true,
        opacity: 0.9,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
  }

  private addMesh(
    parent: Object3D,
    geometry: BufferGeometry,
    material: Material,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private addBox(
    parent: Object3D,
    material: Material,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): Mesh {
    const mesh = this.addMesh(parent, this.unitBox, material, x, y, z, rx, ry, rz);
    mesh.scale.set(width, height, depth);
    return mesh;
  }

  private addCylinder(
    parent: Object3D,
    material: Material,
    radius: number,
    height: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): Mesh {
    const mesh = this.addMesh(parent, this.unitCylinder, material, x, y, z, rx, ry, rz);
    mesh.scale.set(radius, height, radius);
    return mesh;
  }

  private addDecal(
    parent: Object3D,
    material: Material,
    width: number,
    height: number,
    x: number,
    y: number,
    z: number,
    ry: number,
  ): Mesh {
    const mesh = this.addMesh(parent, this.unitPlane, material, x, y, z, 0, ry, 0);
    mesh.scale.set(width, height, 1);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  }

  private buildBodyShell(): void {
    const b = this.body;
    const shell = this.addMesh(b, extrudeProfile(SHELL_PROFILE, 1.86), this.paint);
    shell.name = 'HiluxBodyShell';

    // Hood creases, leading-edge protector and antenna.
    for (const side of [-1, 1]) {
      this.addBox(b, this.paintDark, 0.04, 0.025, 1.08, side * 0.43, 1.168, 1.86, 0.086);
    }
    this.addBox(b, this.blackTrim, 1.15, 0.035, 0.1, 0, 1.12, 2.455, 0.086);
    this.addCylinder(b, this.blackTrim, 0.01, 0.64, -0.79, 1.53, 1.2, -0.25);

    // Wipers resting at the base of the windscreen.
    this.addBox(b, this.blackTrim, 0.42, 0.022, 0.035, -0.33, 1.225, 1.15, -0.671, 0, 0.12);
    this.addBox(b, this.blackTrim, 0.42, 0.022, 0.035, 0.33, 1.225, 1.15, -0.671, 0, -0.12);
  }

  private buildGreenhouse(): void {
    const b = this.body;

    // Dark glass core capped by a body-colour roof.
    this.addMesh(b, extrudeProfile(GREENHOUSE_PROFILE, 1.56), this.glass);
    this.addMesh(b, extrudeProfile(ROOF_PROFILE, 1.62), this.paint);

    for (const side of [-1, 1]) {
      // A, B and C pillars.
      this.addBox(b, this.paint, 0.07, 0.82, 0.09, side * 0.775, 1.475, 0.93, -0.671);
      this.addBox(b, this.blackTrim, 0.06, 0.66, 0.08, side * 0.775, 1.47, 0.11);
      this.addBox(b, this.paint, 0.09, 0.72, 0.1, side * 0.775, 1.49, -0.54, 0.349);
      this.addBox(b, this.blackTrim, 0.025, 0.035, 1.84, side * 0.794, 1.183, 0.255);

      // Door mirrors on short arms, glass facing the driver.
      this.addBox(b, this.blackTrim, 0.1, 0.05, 0.055, side * 0.95, 1.31, 0.97);
      this.addBox(b, this.darkSteel, 0.17, 0.13, 0.24, side * 1.04, 1.34, 0.97);
      this.addDecal(b, this.mirror, 0.13, 0.09, side * 1.04, 1.34, 0.844, Math.PI);
    }

    // Roof rails and crossbars.
    for (const side of [-1, 1]) {
      this.addBox(b, this.darkSteel, 0.06, 0.05, 1.06, side * 0.6, 1.91, 0.13);
    }
    this.addBox(b, this.darkSteel, 1.28, 0.035, 0.06, 0, 1.94, 0.48);
    this.addBox(b, this.darkSteel, 1.28, 0.035, 0.06, 0, 1.94, -0.24);

    // High-mounted rear brake light under the roof spoiler.
    this.addBox(b, this.tailLight, 0.44, 0.045, 0.05, 0, 1.805, -0.515);
  }

  private buildCargoBed(): void {
    const b = this.body;

    // Open bed: dark liner, raised body-colour rails and inner walls.
    this.addBox(b, this.bedLiner, 1.56, 0.045, 1.58, 0, 1.14, -1.64);
    for (const side of [-1, 1]) {
      this.addBox(b, this.paint, 0.18, 0.17, 1.7, side * 0.84, 1.205, -1.63);
      this.addBox(b, this.bedLiner, 0.035, 0.21, 1.56, side * 0.748, 1.25, -1.63);
    }
    this.addBox(b, this.paint, 1.68, 0.17, 0.1, 0, 1.205, -0.81);

    // Tailgate with handle, chequered-free embossed HILUX lettering and cap.
    this.addBox(b, this.paint, 1.62, 0.33, 0.085, 0, 1.2, -2.555);
    this.addBox(b, this.darkSteel, 1.66, 0.045, 0.11, 0, 1.382, -2.555);
    this.addBox(b, this.darkSteel, 0.58, 0.055, 0.035, 0, 1.305, -2.607);
    const tailgateTexture = this.canvasTexture(createTailgateTexture());
    const tailgateMaterial = this.basic(
      new MeshBasicMaterial({
        map: tailgateTexture,
        transparent: true,
        depthWrite: false,
        toneMapped: true,
      }),
    );
    this.addDecal(b, tailgateMaterial, 0.96, 0.2, 0, 1.16, -2.602, Math.PI);

    // Black sports bar with rear-facing LED light bar.
    for (const side of [-1, 1]) {
      this.addBox(b, this.blackTrim, 0.07, 0.54, 0.07, side * 0.71, 1.56, -0.95);
      this.addBox(b, this.blackTrim, 0.06, 0.7, 0.06, side * 0.71, 1.55, -1.14, 0.685);
    }
    this.addBox(b, this.blackTrim, 1.56, 0.075, 0.075, 0, 1.84, -0.95);
    this.addBox(b, this.darkSteel, 1.2, 0.11, 0.1, 0, 1.895, -0.95);
    for (const x of [-0.42, -0.14, 0.14, 0.42]) {
      this.addBox(b, this.drl, 0.16, 0.065, 0.03, x, 1.895, -1.005);
    }

    // Nitrous bottle strapped into the bed with valve and brass knob.
    this.addCylinder(b, this.nitroBottle, 0.11, 0.62, -0.42, 1.31, -1.38, Math.PI / 2);
    this.addCylinder(b, this.steel, 0.035, 0.1, -0.42, 1.31, -1.73, Math.PI / 2);
    this.addBox(b, this.steel, 0.08, 0.08, 0.035, -0.42, 1.31, -1.79);
    this.addBox(b, this.darkSteel, 0.3, 0.07, 0.06, -0.42, 1.2, -1.55);
    this.addBox(b, this.darkSteel, 0.3, 0.07, 0.06, -0.42, 1.2, -1.2);
  }

  private buildFrontFascia(): void {
    const b = this.body;

    // Grille housing, chrome frame, slats and the three-oval Toyota badge.
    this.addBox(b, this.grille, 1.04, 0.25, 0.06, 0, 0.94, 2.62);
    this.addBox(b, this.chrome, 1.12, 0.045, 0.08, 0, 1.075, 2.625);
    this.addBox(b, this.chrome, 1.12, 0.045, 0.08, 0, 0.805, 2.625);
    for (const side of [-1, 1]) {
      this.addBox(b, this.chrome, 0.045, 0.3, 0.08, side * 0.555, 0.94, 2.625);
    }
    this.addBox(b, this.chrome, 1.0, 0.03, 0.055, 0, 0.902, 2.655);
    this.addBox(b, this.chrome, 1.0, 0.03, 0.055, 0, 0.978, 2.655);

    const ovalOuter = this.trackGeometry(new TorusGeometry(0.07, 0.015, 5, 16));
    const ovalVertical = this.trackGeometry(new TorusGeometry(0.042, 0.011, 5, 12));
    const ovalHorizontal = this.trackGeometry(new TorusGeometry(0.04, 0.01, 5, 12));
    const outer = this.addMesh(b, ovalOuter, this.chrome, 0, 0.94, 2.685);
    outer.scale.set(1.35, 1, 1);
    const vertical = this.addMesh(b, ovalVertical, this.chrome, 0, 0.94, 2.69);
    vertical.scale.set(0.85, 1.3, 1);
    const horizontal = this.addMesh(b, ovalHorizontal, this.chrome, 0, 0.948, 2.695);
    horizontal.scale.set(1.35, 0.85, 1);

    // Headlights, LED running lights and amber corner markers.
    for (const side of [-1, 1]) {
      this.addBox(b, this.blackTrim, 0.44, 0.17, 0.1, side * 0.68, 1.0, 2.6);
      this.addBox(b, this.headLight, 0.36, 0.075, 0.035, side * 0.68, 1.018, 2.67);
      this.addBox(b, this.drl, 0.36, 0.028, 0.035, side * 0.68, 0.956, 2.67);
      this.addBox(b, this.amber, 0.055, 0.055, 0.03, side * 0.895, 0.985, 2.63);
    }

    // Heavy front bumper, fog lamps, skid plate, intake and number plate.
    this.addBox(b, this.darkSteel, 1.9, 0.28, 0.24, 0, 0.665, 2.62);
    for (const side of [-1, 1]) {
      this.addBox(b, this.blackTrim, 0.26, 0.18, 0.08, side * 0.72, 0.66, 2.73);
      this.addCylinder(b, this.headLight, 0.055, 0.035, side * 0.72, 0.66, 2.78, Math.PI / 2);
    }
    this.addBox(b, this.steel, 1.05, 0.15, 0.06, 0, 0.6, 2.75);
    this.addBox(b, this.blackTrim, 0.92, 0.11, 0.055, 0, 0.765, 2.75);

    const plateTexture = this.canvasTexture(createPlateTexture('SB22 HLX'));
    const plateMaterial = this.basic(
      new MeshBasicMaterial({ map: plateTexture, toneMapped: true }),
    );
    this.addDecal(b, plateMaterial, 0.52, 0.12, 0, 0.685, 2.786, 0);
    this.plateMaterial = plateMaterial;
  }

  private buildRearFascia(): void {
    const b = this.body;

    // Vertical LED tail lamp clusters at both corners.
    for (const side of [-1, 1]) {
      this.addBox(b, this.blackTrim, 0.14, 0.42, 0.07, side * 0.86, 1.08, -2.585);
      this.addBox(b, this.tailLight, 0.1, 0.28, 0.035, side * 0.86, 1.13, -2.63);
      this.addBox(b, this.reverseLight, 0.1, 0.075, 0.035, side * 0.86, 0.94, -2.632);
      this.addBox(b, this.amber, 0.1, 0.04, 0.035, side * 0.86, 1.255, -2.632);
    }

    // Rear bumper with step plate, reflectors, plate, tow hitch and exhausts.
    this.addBox(b, this.darkSteel, 1.9, 0.22, 0.28, 0, 0.66, -2.56);
    this.addBox(b, this.steel, 1.0, 0.045, 0.25, 0, 0.795, -2.58);
    for (const side of [-1, 1]) {
      this.addBox(b, this.reflector, 0.1, 0.04, 0.025, side * 0.7, 0.68, -2.705);
    }
    this.addDecal(b, this.plateMaterial, 0.52, 0.12, 0, 0.64, -2.704, Math.PI);
    this.addBox(b, this.darkSteel, 0.1, 0.1, 0.2, 0, 0.48, -2.7);
    this.addCylinder(b, this.steel, 0.055, 0.09, 0, 0.575, -2.83);

    for (const side of [-1, 1]) {
      this.addCylinder(b, this.chrome, 0.055, 0.24, side * 0.55, 0.455, -2.62, Math.PI / 2);
    }
  }

  private buildSideDetails(): void {
    const b = this.body;

    for (const side of [-1, 1]) {
      // Black rocker cladding and aluminium side step.
      this.addBox(b, this.blackTrim, 0.025, 0.14, 1.96, side * 0.938, 0.55, 0.15);
      this.addBox(b, this.steel, 0.16, 0.055, 1.85, side * 1.0, 0.37, 0.15);

      // Door shut lines and chrome handles for both doors.
      for (const z of [0.97, 0.1, -0.7]) {
        this.addBox(b, this.blackTrim, 0.014, 0.4, 0.024, side * 0.936, 0.88, z);
      }
      this.addBox(b, this.chrome, 0.04, 0.045, 0.21, side * 0.95, 1.035, 0.5);
      this.addBox(b, this.chrome, 0.04, 0.045, 0.21, side * 0.95, 1.035, -0.32);

      // Bolt-on fender flares over both arches and rear mud flaps.
      for (const axleZ of [HILUX.frontAxleZ, HILUX.rearAxleZ]) {
        this.addMesh(b, this.flareGeometry, this.blackTrim, side * 0.955, HILUX.wheelRadius, axleZ, 0, Math.PI / 2, 0);
      }
      this.addBox(b, this.blackTrim, 0.27, 0.24, 0.025, side * 0.84, 0.3, HILUX.rearAxleZ - 0.48);
    }

    // Fuel filler flap on the left rear quarter.
    this.addCylinder(b, this.darkSteel, 0.07, 0.02, 0.935, 0.96, -0.98, 0, 0, Math.PI / 2);
  }

  private buildWheels(): void {
    const axleDefs: readonly (readonly [number, number, boolean])[] = [
      [-HILUX.trackHalf, HILUX.frontAxleZ, true],
      [HILUX.trackHalf, HILUX.frontAxleZ, true],
      [-HILUX.trackHalf, HILUX.rearAxleZ, false],
      [HILUX.trackHalf, HILUX.rearAxleZ, false],
    ];

    for (const [x, z, isFront] of axleDefs) this.buildWheel(x, z, isFront);
  }

  private buildWheel(x: number, z: number, isFront: boolean): void {
    const steerGroup = new Group();
    steerGroup.position.set(x, HILUX.wheelRadius, z);
    this.root.add(steerGroup);
    if (isFront) this.frontSteerGroups.push(steerGroup);

    const spinGroup = new Group();
    steerGroup.add(spinGroup);
    this.wheelSpinGroups.push(spinGroup);
    const outboard = Math.sign(x) || 1;

    // Chunky all-terrain tyre.
    const tyre = this.addMesh(spinGroup, this.tireGeometry, this.tire, 0, 0, 0, 0, 0, Math.PI / 2);
    tyre.scale.set(HILUX.wheelRadius, HILUX.tireWidth, HILUX.wheelRadius);

    // Tread blocks arranged around the circumference with one InstancedMesh.
    const lugCount = 11;
    const lugs = new InstancedMesh(this.unitBox, this.tread, lugCount);
    const matrix = new Matrix4();
    const quaternion = new Quaternion();
    const position = new Vector3();
    const scale = new Vector3(HILUX.tireWidth * 0.9, 0.05, 0.09);
    const xAxis = new Vector3(1, 0, 0);
    for (let k = 0; k < lugCount; k++) {
      const angle = (k / lugCount) * Math.PI * 2;
      quaternion.setFromAxisAngle(xAxis, angle);
      position.set(0, Math.cos(angle) * 0.395, Math.sin(angle) * 0.395);
      matrix.compose(position, quaternion, scale);
      lugs.setMatrixAt(k, matrix);
    }
    lugs.instanceMatrix.needsUpdate = true;
    lugs.castShadow = true;
    lugs.receiveShadow = true;
    spinGroup.add(lugs);

    // Dark rim barrel, outer lip, six alloy spokes, hub, lug nuts and brakes.
    const barrel = this.addMesh(spinGroup, this.unitCylinder, this.rimDark, -outboard * 0.04, 0, 0, 0, 0, Math.PI / 2);
    barrel.scale.set(0.252, 0.2, 0.252);

    this.addMesh(spinGroup, this.rimLipGeometry, this.rim, outboard * 0.142, 0, 0, 0, Math.PI / 2, 0);

    for (let k = 0; k < 6; k++) {
      const angle = (k * Math.PI) / 3 + Math.PI / 12;
      this.addBox(
        spinGroup,
        this.rim,
        0.036,
        0.255,
        0.072,
        outboard * 0.143,
        Math.cos(angle) * 0.128,
        Math.sin(angle) * 0.128,
        angle,
      );
    }

    const hub = this.addMesh(spinGroup, this.unitCylinder, this.rim, outboard * 0.168, 0, 0, 0, 0, Math.PI / 2);
    hub.scale.set(0.068, 0.045, 0.068);

    const nutCount = 6;
    const nuts = new InstancedMesh(this.unitCylinder, this.darkSteel, nutCount);
    const nutQuaternion = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const nutScale = new Vector3(0.017, 0.028, 0.017);
    for (let k = 0; k < nutCount; k++) {
      const angle = (k * Math.PI) / 3;
      position.set(outboard * 0.164, Math.cos(angle) * 0.102, Math.sin(angle) * 0.102);
      matrix.compose(position, nutQuaternion, nutScale);
      nuts.setMatrixAt(k, matrix);
    }
    nuts.instanceMatrix.needsUpdate = true;
    nuts.castShadow = true;
    spinGroup.add(nuts);

    const discMesh = this.addMesh(spinGroup, this.discGeometry, this.disc, outboard * 0.085, 0, 0, 0, 0, Math.PI / 2);
    discMesh.scale.set(0.198, 0.026, 0.198);
    this.addBox(steerGroup, this.caliper, 0.055, 0.16, 0.1, outboard * 0.095, 0.1, -0.1);
    this.mergedGeometries.push(...mergeStaticGroup(spinGroup, this.materials, false));
  }

  private buildExhaustFlames(): void {
    for (const side of [-1, 1]) {
      const flame = new Group();
      flame.position.set(side * 0.55, 0.455, -2.75);
      flame.rotation.x = -Math.PI / 2;
      flame.visible = false;
      this.body.add(flame);
      this.flameGroups.push(flame);

      const outer = new Mesh(this.flameOuterGeometry, this.flameOuter);
      outer.position.y = 0.375;
      outer.castShadow = false;
      outer.renderOrder = 4;
      flame.add(outer);
      this.flameOuterMeshes.push(outer);

      const inner = new Mesh(this.flameInnerGeometry, this.flameInner);
      inner.position.y = 0.23;
      inner.castShadow = false;
      inner.renderOrder = 5;
      flame.add(inner);
      this.flameInnerMeshes.push(inner);
    }
  }
}
