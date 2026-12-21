import {
  BackSide,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { CONFIG } from '../config';

/** World-space unit vector pointing from the ground toward the sun. */
export const SUN_DIRECTION = new Vector3(-0.48, 0.74, 0.47).normalize();

const SKY_RADIUS = 460;
const SUN_DISTANCE = 96;
const SHADOW_EXTENT = 74;
const SHADOW_FAR = 230;

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vDirection;

  void main() {
    vDirection = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunColor;
  uniform vec3 uSunDirection;

  varying vec3 vDirection;

  void main() {
    vec3 direction = normalize(vDirection);
    float height = clamp(direction.y, 0.0, 1.0);
    // The follow camera looks slightly downward, so most visible sky is low
    // above the horizon; transition to blue early enough to read as clear sky.
    float gradient = smoothstep(0.0, 0.24, height);
    vec3 color = mix(uHorizon, uZenith, gradient);

    float sunDot = max(dot(direction, normalize(uSunDirection)), 0.0);
    color += uSunColor * (pow(sunDot, 900.0) * 2.2 + pow(sunDot, 18.0) * 0.16);

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Sky, fog, hemisphere fill and a shadow-casting sun. The sun rig follows the
 * player so a compact, crisp shadow frustum works across the whole map.
 */
export class Environment {
  readonly group = new Group();

  private readonly sun: DirectionalLight;
  private readonly sky: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly sunOffset = new Vector3();

  constructor(shadowMapSize = 2048) {
    this.group.name = 'Environment';

    const fogColor = CONFIG.world.fogColor;
    const skyMaterial = new ShaderMaterial({
      uniforms: {
        uZenith: { value: new Color(0x3b86d8) },
        uHorizon: { value: new Color(fogColor) },
        uSunColor: { value: new Color(0xfff2d2) },
        uSunDirection: { value: SUN_DIRECTION },
      },
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new Mesh(new SphereGeometry(SKY_RADIUS, 24, 12), skyMaterial);
    this.sky.name = 'SkyDome';
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -100;
    this.group.add(this.sky);

    const hemi = new HemisphereLight(0xdcefff, 0x73764f, 1.15);
    hemi.name = 'HemisphereLight';
    this.group.add(hemi);

    this.sun = new DirectionalLight(0xfff1d6, 3.0);
    this.sun.name = 'SunLight';
    this.sun.castShadow = false;
    this.sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    this.sun.shadow.camera.left = -SHADOW_EXTENT;
    this.sun.shadow.camera.right = SHADOW_EXTENT;
    this.sun.shadow.camera.top = SHADOW_EXTENT;
    this.sun.shadow.camera.bottom = -SHADOW_EXTENT;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = SHADOW_FAR;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.045;
    this.sun.shadow.radius = 2.5;
    this.sun.shadow.camera.updateProjectionMatrix();
    this.group.add(this.sun, this.sun.target);

    this.sunOffset.copy(SUN_DIRECTION).multiplyScalar(SUN_DISTANCE);
    this.update(new Vector3());
  }

  /** Keep the sun's shadow frustum and the sky dome centred on the player. */
  update(focus: Vector3): void {
    // Snap to a 1 m grid so shadow texels do not swim under the camera.
    const fx = Math.round(focus.x);
    const fy = Math.round(focus.y);
    const fz = Math.round(focus.z);

    this.sun.target.position.set(fx, fy, fz);
    this.sun.position.set(fx + this.sunOffset.x, fy + this.sunOffset.y, fz + this.sunOffset.z);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();

    this.sky.position.set(focus.x, 0, focus.z);
  }

  dispose(): void {
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.group.removeFromParent();
    this.group.clear();
  }
}
