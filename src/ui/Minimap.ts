import {
  CITY_BOUNDS,
  LANDMARKS,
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
const MAP_PAD = 10;

/**
 * Rectangular north-up minimap traced from the reference street map: pale land,
 * blue-grey streets, named parks, traced building footprints, red-roofed
 * landmark buildings, the roundabout and a live player arrow.
 */
export class Minimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly background: HTMLCanvasElement;
  private readonly data: MinimapData;
  private readonly scale: number;
  private readonly originX: number;
  private readonly originZ: number;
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
    this.scale = Math.min((CANVAS_W - MAP_PAD * 2) / width, (CANVAS_H - MAP_PAD * 2) / height);
    this.originX = CANVAS_W / 2 - ((CITY_BOUNDS.minX + CITY_BOUNDS.maxX) / 2) * this.scale;
    this.originZ = CANVAS_H / 2 - ((CITY_BOUNDS.minZ + CITY_BOUNDS.maxZ) / 2) * this.scale;
    this.background = document.createElement('canvas');
    this.background.width = CANVAS_W;
    this.background.height = CANVAS_H;
    this.paintBackground();
  }

  update(x: number, z: number, yaw: number): void {
    if (
      Math.abs(x - this.lastX) < 0.08 &&
      Math.abs(z - this.lastZ) < 0.08 &&
      Math.abs(yaw - this.lastYaw) < 0.02
    ) {
      return;
    }
    this.lastX = x;
    this.lastZ = z;
    this.lastYaw = yaw;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.drawImage(this.background, 0, 0);

    const px = this.mapX(x);
    const pz = this.mapZ(z);
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(Math.PI - yaw);
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fillStyle = '#ff5a36';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fffaf0';
    ctx.stroke();
    ctx.restore();
  }

  dispose(): void {
    this.ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  }

  private mapX(x: number): number {
    return this.originX + x * this.scale;
  }

  private mapZ(z: number): number {
    return this.originZ + z * this.scale;
  }

  private paintBackground(): void {
    const ctx = this.background.getContext('2d');
    if (!ctx) return;
    const sx = this.scale;

    // Pale map land.
    ctx.fillStyle = '#f3f2ef';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // City area tint.
    const left = this.mapX(CITY_BOUNDS.minX);
    const top = this.mapZ(CITY_BOUNDS.minZ);
    const w = (CITY_BOUNDS.maxX - CITY_BOUNDS.minX) * sx;
    const h = (CITY_BOUNDS.maxZ - CITY_BOUNDS.minZ) * sx;
    ctx.fillStyle = '#efeeea';
    ctx.fillRect(left, top, w, h);

    // Named parks (matching the reference green fill where shaded).
    for (const park of PARKS) {
      ctx.fillStyle = park.shaded ? '#b6e3c1' : '#e2efe0';
      ctx.fillRect(
        this.mapX(park.minX),
        this.mapZ(park.minZ),
        (park.maxX - park.minX) * sx,
        (park.maxZ - park.minZ) * sx,
      );
      ctx.fillStyle = '#2f9a62';
      ctx.beginPath();
      ctx.arc(this.mapX(park.cx), this.mapZ(park.cz), 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Building footprints from the reference map.
    for (const b of this.data.buildings) {
      let color = '#d4d5da';
      if (b.id.startsWith('landmark-school')) color = '#e7b56a';
      else if (b.id.startsWith('landmark-')) color = '#e7a08c';
      ctx.save();
      ctx.translate(this.mapX(b.x), this.mapZ(b.z));
      ctx.rotate(-b.rotation);
      ctx.fillStyle = color;
      const bw = Math.max(1.2, b.halfWidth * 2 * sx);
      const bd = Math.max(1.2, b.halfDepth * 2 * sx);
      ctx.fillRect(-bw / 2, -bd / 2, bw, bd);
      ctx.restore();
    }

    // Roads: sidewalk halo then asphalt, traced from Layout.ROADS.
    const strokeRoad = (road: (typeof ROADS)[number], widthMeters: number, color: string): void => {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.4, widthMeters * sx);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(this.mapX(road.ax), this.mapZ(road.az));
      ctx.lineTo(this.mapX(road.bx), this.mapZ(road.bz));
      ctx.stroke();
    };
    for (const road of ROADS) {
      const corridor = (road.halfWidth + road.kerbWidth + road.sidewalkWidth) * 2;
      strokeRoad(road, corridor, '#cfd5dc');
    }
    for (const road of ROADS) strokeRoad(road, road.halfWidth * 2, '#aeb7c4');

    // Roundabout ring.
    for (const rb of ROUNDABOUTS) {
      const cx = this.mapX(rb.x);
      const cz = this.mapZ(rb.z);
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
      ctx.arc(cx, cz, Math.max(1.5, (rb.radius - rb.halfWidth) * sx), 0, Math.PI * 2);
      ctx.fill();
    }

    // Landmark markers.
    for (const lm of LANDMARKS) {
      ctx.fillStyle = lm.kind === 'school' ? '#c65a25' : '#2f7a5a';
      ctx.beginPath();
      ctx.arc(this.mapX(lm.x), this.mapZ(lm.z), 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fffaf0';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // City-limit border.
    ctx.strokeStyle = 'rgba(255, 250, 240, 0.95)';
    ctx.lineWidth = 3;
    ctx.strokeRect(left, top, w, h);
    ctx.strokeStyle = 'rgba(30, 48, 40, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(left - 2, top - 2, w + 4, h + 4);

    // Compass N.
    ctx.fillStyle = '#1b3a2d';
    ctx.font = '700 15px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('N', CANVAS_W / 2, 3);
  }
}
