import {
  CITY_BOUNDS,
  LANDMARKS,
  LAKE_SHORE,
  PARKS,
  ROADS,
  ROUNDABOUTS,
} from '../world/Layout';

export interface MinimapBuilding {
  id: string;
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  rotation: number;
}

export interface MinimapData {
  edges: Array<{ ax: number; az: number; bx: number; bz: number }>;
  buildings: MinimapBuilding[];
}

const CANVAS_W = 512;
const CANVAS_H = 298;
/** The HUD minimap shows only a local window around the car. */
const VIEW_WIDTH_M = 280;
const FULL_W = 1600;
const FULL_H = Math.round((FULL_W * (CITY_BOUNDS.maxZ - CITY_BOUNDS.minZ)) / (CITY_BOUNDS.maxX - CITY_BOUNDS.minX));
const FULL_PAD = 14;

/**
 * Rotating, heading-up local minimap (zoomed window around the player) and
 * north-up full-city map renderer used by the borderless map modal. The full city map (land, lake,
 * parks, roads, roundabout, traced buildings, landmark markers) is painted
 * once to a high-resolution offscreen canvas; the HUD crops the area around
 * the car from it each frame and the modal displays the whole bitmap.
 */
export class Minimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly fullCanvas: HTMLCanvasElement;
  private readonly data: MinimapData;
  private readonly fullScale: number;
  private readonly fullOriginX: number;
  private readonly fullOriginZ: number;
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastYaw = Infinity;

  constructor(canvas: HTMLCanvasElement, data: MinimapData) {
    this.canvas = canvas;
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for minimap');
    this.ctx = ctx;
    this.data = data;
    const width = CITY_BOUNDS.maxX - CITY_BOUNDS.minX;
    const height = CITY_BOUNDS.maxZ - CITY_BOUNDS.minZ;
    this.fullScale = Math.min((FULL_W - FULL_PAD * 2) / width, (FULL_H - FULL_PAD * 2) / height);
    this.fullOriginX = FULL_W / 2 - ((CITY_BOUNDS.minX + CITY_BOUNDS.maxX) / 2) * this.fullScale;
    this.fullOriginZ = FULL_H / 2 - ((CITY_BOUNDS.minZ + CITY_BOUNDS.maxZ) / 2) * this.fullScale;
    this.fullCanvas = document.createElement('canvas');
    this.fullCanvas.width = FULL_W;
    this.fullCanvas.height = FULL_H;
    this.paintFullMap();
  }

  update(x: number, z: number, yaw: number, force = false): void {
    if (
      !force &&
      Math.abs(x - this.lastX) < 0.06 &&
      Math.abs(z - this.lastZ) < 0.06 &&
      Math.abs(yaw - this.lastYaw) < 0.015
    ) {
      return;
    }
    this.lastX = x;
    this.lastZ = z;
    this.lastYaw = yaw;
    const ctx = this.ctx;
    ctx.fillStyle = '#e9e8e4';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Heading-up local window: the map rotates around the car so forward is up.
    const pixelsPerMeter = CANVAS_W / VIEW_WIDTH_M;
    const zoom = pixelsPerMeter / this.fullScale;
    const mapAngle = yaw - Math.PI;
    ctx.save();
    ctx.translate(CANVAS_W / 2, CANVAS_H / 2);
    ctx.rotate(mapAngle);
    ctx.scale(zoom, zoom);
    ctx.translate(-this.fullToX(x), -this.fullToY(z));
    ctx.imageSmoothingEnabled = true;
    // Only blit the source square that can reach the rotated viewport.
    const viewHeightM = (VIEW_WIDTH_M * CANVAS_H) / CANVAS_W;
    const cropPx = (Math.hypot(VIEW_WIDTH_M / 2, viewHeightM / 2) + 8) * this.fullScale;
    const cx = this.fullToX(x);
    const cz = this.fullToY(z);
    const sx = Math.max(0, cx - cropPx);
    const sy = Math.max(0, cz - cropPx);
    const ex = Math.min(FULL_W, cx + cropPx);
    const ey = Math.min(FULL_H, cz + cropPx);
    if (ex > sx && ey > sy) {
      ctx.drawImage(this.fullCanvas, sx, sy, ex - sx, ey - sy, sx, sy, ex - sx, ey - sy);
    }
    ctx.restore();

    // Player arrow stays centred and points up.
    ctx.save();
    ctx.translate(CANVAS_W / 2, CANVAS_H / 2);
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(8, 9);
    ctx.lineTo(0, 5);
    ctx.lineTo(-8, 9);
    ctx.closePath();
    ctx.fillStyle = '#ff5a36';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#fffaf0';
    ctx.stroke();
    ctx.restore();

    // Compass marker orbits the rim as the map rotates.
    const compassRadius = Math.min(CANVAS_W, CANVAS_H) / 2 - 20;
    const compassX = CANVAS_W / 2 + Math.sin(mapAngle) * compassRadius;
    const compassY = CANVAS_H / 2 - Math.cos(mapAngle) * compassRadius;
    ctx.fillStyle = '#1b3a2d';
    ctx.font = '700 15px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', compassX, compassY);
  }

  /** Renders the complete city map (with labels and the player marker) into a canvas. */
  renderFullMap(target: HTMLCanvasElement): void {
    target.width = FULL_W;
    target.height = FULL_H;
    const ctx = target.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, FULL_W, FULL_H);
    ctx.drawImage(this.fullCanvas, 0, 0);

    // Road names: one label per named road, rotated along its longest trace.
    const roadsByName = new Map<string, Array<(typeof ROADS)[number]>>();
    for (const road of ROADS) {
      const name = road.name.trim();
      if (!name) continue;
      let group = roadsByName.get(name);
      if (!group) {
        group = [];
        roadsByName.set(name, group);
      }
      group.push(road);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 14px "Avenir Next", "Segoe UI", Arial, sans-serif';
    for (const [name, group] of roadsByName) {
      const traces = new Map<string, Array<(typeof ROADS)[number]>>();
      for (const road of group) {
        const key = road.id.replace(/-\d+$/, '');
        let trace = traces.get(key);
        if (!trace) {
          trace = [];
          traces.set(key, trace);
        }
        trace.push(road);
      }
      let best: Array<(typeof ROADS)[number]> = group;
      let bestLength = -1;
      for (const trace of traces.values()) {
        const length = trace.reduce((sum, road) => sum + Math.hypot(road.bx - road.ax, road.bz - road.az), 0);
        if (length > bestLength) {
          bestLength = length;
          best = trace;
        }
      }
      let remaining = bestLength / 2;
      let ax = best[0]!.ax;
      let az = best[0]!.az;
      let angle = 0;
      for (const road of best) {
        const len = Math.hypot(road.bx - road.ax, road.bz - road.az);
        if (remaining <= len || road === best[best.length - 1]) {
          const t = len > 1e-6 ? Math.max(0, Math.min(1, remaining / len)) : 0.5;
          ax = road.ax + (road.bx - road.ax) * t;
          az = road.az + (road.bz - road.az) * t;
          angle = Math.atan2(road.bz - road.az, road.bx - road.ax);
          break;
        }
        remaining -= len;
      }
      if (angle > Math.PI / 2 || angle < -Math.PI / 2) angle += Math.PI;
      const halfText = ctx.measureText(name).width / 2;
      const cos = Math.abs(Math.cos(angle));
      const sin = Math.abs(Math.sin(angle));
      const extentX = cos * halfText + sin * 8;
      const extentY = sin * halfText + cos * 8;
      const labelX = Math.max(extentX + 4, Math.min(FULL_W - extentX - 4, this.fullToX(ax)));
      const labelZ = Math.max(extentY + 4, Math.min(FULL_H - extentY - 4, this.fullToY(az)));
      ctx.save();
      ctx.translate(labelX, labelZ);
      ctx.rotate(angle);
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(255,250,240,0.92)';
      ctx.strokeText(name, 0, 0);
      ctx.fillStyle = '#3f4d5a';
      ctx.fillText(name, 0, 0);
      ctx.restore();
    }

    // Park names.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 16px "Avenir Next", "Segoe UI", Arial, sans-serif';
    for (const park of PARKS) {
      const px = this.fullToX(park.cx);
      const pz = this.fullToY(park.cz);
      const label = park.name;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(255,250,240,0.92)';
      ctx.strokeText(label, px, pz - 14);
      ctx.fillStyle = '#1f6b3f';
      ctx.fillText(label, px, pz - 14);
    }

    // Landmark names.
    ctx.font = '700 14px "Avenir Next", "Segoe UI", Arial, sans-serif';
    for (const lm of LANDMARKS) {
      const px = this.fullToX(lm.x);
      const pz = this.fullToY(lm.z);
      const up = lm.kind === 'school' ? -26 : lm.kind === 'ground' ? -42 : -18;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(255,250,240,0.95)';
      ctx.strokeText(lm.name, px, pz + up);
      ctx.fillStyle = lm.kind === 'school' ? '#b84a1c' : lm.kind === 'pool' ? '#1c5d8c' : lm.kind === 'ground' ? '#1f6b3f' : '#1b3a2d';
      ctx.fillText(lm.name, px, pz + up);
    }

    // Lake label.
    const lakeX = (CITY_BOUNDS.minX + this.shoreXAt(80)) / 2;
    const lakeZ = 80;
    ctx.font = 'italic 700 20px Georgia, "Times New Roman", serif';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.strokeText('Riny Lake', this.fullToX(lakeX), this.fullToY(lakeZ));
    ctx.fillStyle = '#216f8c';
    ctx.fillText('Riny Lake', this.fullToX(lakeX), this.fullToY(lakeZ));

    // Player marker.
    if (Number.isFinite(this.lastX)) {
      const px = this.fullToX(this.lastX);
      const pz = this.fullToY(this.lastZ);
      ctx.save();
      ctx.translate(px, pz);
      ctx.rotate(Math.PI - (Number.isFinite(this.lastYaw) ? this.lastYaw : 0));
      ctx.beginPath();
      ctx.moveTo(0, -17);
      ctx.lineTo(12, 13);
      ctx.lineTo(0, 7);
      ctx.lineTo(-12, 13);
      ctx.closePath();
      ctx.fillStyle = '#ff5a36';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#fffaf0';
      ctx.stroke();
      ctx.restore();
    }
  }

  dispose(): void {
    this.ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  }

  private shoreXAt(z: number): number {
    const shore = LAKE_SHORE;
    if (z <= shore[0]![1]) return shore[0]![0];
    for (let i = 0; i < shore.length - 1; i++) {
      const a = shore[i]!;
      const b = shore[i + 1]!;
      if (z <= b[1]) {
        const t = (z - a[1]) / Math.max(1e-6, b[1] - a[1]);
        return a[0] + (b[0] - a[0]) * t;
      }
    }
    return shore[shore.length - 1]![0];
  }

  private fullToX(x: number): number {
    return this.fullOriginX + x * this.fullScale;
  }

  private fullToY(z: number): number {
    return this.fullOriginZ + z * this.fullScale;
  }

  private fullToZ(z: number): number {
    return this.fullOriginZ + z * this.fullScale;
  }

  private paintFullMap(): void {
    const ctx = this.fullCanvas.getContext('2d');
    if (!ctx) return;
    const sx = this.fullScale;
    const xOf = (x: number): number => this.fullToX(x);
    const zOf = (z: number): number => this.fullToZ(z);

    ctx.fillStyle = '#f3f2ef';
    ctx.fillRect(0, 0, FULL_W, FULL_H);
    // City area tint.
    const left = xOf(CITY_BOUNDS.minX);
    const top = zOf(CITY_BOUNDS.minZ);
    const w = (CITY_BOUNDS.maxX - CITY_BOUNDS.minX) * sx;
    const h = (CITY_BOUNDS.maxZ - CITY_BOUNDS.minZ) * sx;
    ctx.fillStyle = '#efeeea';
    ctx.fillRect(left, top, w, h);

    // West boundary lake.
    ctx.beginPath();
    ctx.moveTo(xOf(CITY_BOUNDS.minX), zOf(LAKE_SHORE[0]![1]));
    for (const [shoreX, shoreZ] of LAKE_SHORE) {
      ctx.lineTo(xOf(shoreX - 0.6), zOf(shoreZ));
    }
    ctx.lineTo(xOf(CITY_BOUNDS.minX), zOf(LAKE_SHORE[LAKE_SHORE.length - 1]![1]));
    ctx.closePath();
    ctx.fillStyle = '#8fd8e8';
    ctx.fill();
    ctx.strokeStyle = '#6bb7cc';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Named parks.
    for (const park of PARKS) {
      ctx.fillStyle = park.shaded ? '#b6e3c1' : '#e2efe0';
      ctx.fillRect(
        xOf(park.minX),
        zOf(park.minZ),
        (park.maxX - park.minX) * sx,
        (park.maxZ - park.minZ) * sx,
      );
      ctx.strokeStyle = '#5a9a6e';
      ctx.lineWidth = Math.max(1, 0.8 * sx);
      ctx.strokeRect(
        xOf(park.minX),
        zOf(park.minZ),
        (park.maxX - park.minX) * sx,
        (park.maxZ - park.minZ) * sx,
      );
      ctx.fillStyle = '#2f9a62';
      ctx.beginPath();
      ctx.arc(xOf(park.cx), zOf(park.cz), 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Building footprints.
    for (const b of this.data.buildings) {
      let color = '#d4d5da';
      if (b.id.startsWith('landmark-hp-academy') || b.id.startsWith('landmark-ffp')) color = '#e7b56a';
      else if (b.id.startsWith('landmark-cricket-ground')) color = '#9fd49a';
      else if (b.id.startsWith('landmark-swimming-pool')) color = '#7bc4e0';
      else if (b.id.startsWith('landmark-')) color = '#e7a08c';
      ctx.save();
      ctx.translate(xOf(b.x), zOf(b.z));
      ctx.rotate(-b.rotation);
      ctx.fillStyle = color;
      const bw = Math.max(1.5, b.halfWidth * 2 * sx);
      const bd = Math.max(1.5, b.halfDepth * 2 * sx);
      ctx.fillRect(-bw / 2, -bd / 2, bw, bd);
      ctx.restore();
    }

    // Roads: sidewalk halo then asphalt.
    const strokeRoad = (road: (typeof ROADS)[number], widthMeters: number, color: string): void => {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.6, widthMeters * sx);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(xOf(road.ax), zOf(road.az));
      ctx.lineTo(xOf(road.bx), zOf(road.bz));
      ctx.stroke();
    };
    for (const road of ROADS) {
      const corridor = (road.halfWidth + road.kerbWidth + road.sidewalkWidth) * 2;
      strokeRoad(road, corridor, '#cfd5dc');
    }
    for (const road of ROADS) strokeRoad(road, road.halfWidth * 2, '#aeb7c4');

    // Roundabout.
    for (const rb of ROUNDABOUTS) {
      const cx = xOf(rb.x);
      const cz = zOf(rb.z);
      ctx.strokeStyle = '#cfd5dc';
      ctx.lineWidth = (rb.radius + rb.halfWidth + rb.sidewalkWidth) * 2 * sx;
      ctx.beginPath();
      ctx.arc(cx, cz, rb.radius * sx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#aeb7c4';
      ctx.lineWidth = rb.halfWidth * 2 * sx;
      ctx.beginPath();
      ctx.arc(cx, cz, rb.radius * sx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#e2efe0';
      ctx.beginPath();
      ctx.arc(cx, cz, Math.max(2, (rb.radius - rb.halfWidth) * sx), 0, Math.PI * 2);
      ctx.fill();
    }

    // Landmark markers.
    for (const lm of LANDMARKS) {
      ctx.fillStyle = lm.kind === 'school' ? '#c65a25' : lm.kind === 'viewpoint' || lm.kind === 'hotel' ? '#8e5ac8' : lm.kind === 'pool' ? '#2d7fb8' : lm.kind === 'ground' ? '#2e8b57' : '#2f7a5a';
      ctx.beginPath();
      ctx.arc(xOf(lm.x), zOf(lm.z), 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fffaf0';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

}
