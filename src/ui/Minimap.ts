import { CONFIG } from '../config';
import {
  ACADEMY,
  BRIDGES,
  CANAL,
  CENTRAL_PARK,
  CRESCENT,
  CRESCENT_CORRIDOR_HALF,
  EXTRA_ARCS,
  EXTRA_STRAIGHTS,
  HOSPITAL,
  PONDS,
  RINY_PARK,
  SCHOOL,
  TOWN_SQUARE,
  WAREHOUSE_WAY,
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

const CANVAS_SIZE = 512;

function hexToRgba(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Circular north-up minimap. The static city map (background, parks, roads,
 * buildings, landmark letters and the boundary wall) is painted once onto an
 * offscreen canvas; each update only blits that bitmap and draws the player
 * arrow, keeping the per-frame cost tiny.
 */
export class Minimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly background: HTMLCanvasElement;
  private readonly data: MinimapData;
  private readonly radius: number;
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastYaw = Infinity;

  constructor(canvas: HTMLCanvasElement, data: MinimapData) {
    this.canvas = canvas;
    this.canvas.width = CANVAS_SIZE;
    this.canvas.height = CANVAS_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for minimap');
    this.ctx = ctx;
    this.data = data;
    this.radius = CONFIG.world.boundaryRadius;
    this.background = document.createElement('canvas');
    this.background.width = CANVAS_SIZE;
    this.background.height = CANVAS_SIZE;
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
    const size = CANVAS_SIZE;
    const half = size / 2;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 4, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(this.background, 0, 0);

    // Player arrow (map north-up: x right, z down).
    const scale = (half - 18) / this.radius;
    const px = half + x * scale;
    const pz = half + z * scale;
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(Math.PI - yaw);
    ctx.beginPath();
    ctx.moveTo(0, -15);
    ctx.lineTo(10, 11);
    ctx.lineTo(0, 5.5);
    ctx.lineTo(-10, 11);
    ctx.closePath();
    ctx.fillStyle = '#ff7a2f';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fffaf0';
    ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  dispose(): void {
    this.ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  }

  private paintBackground(): void {
    const ctx = this.background.getContext('2d');
    if (!ctx) return;
    const size = CANVAS_SIZE;
    const half = size / 2;
    const scale = (half - 18) / this.radius;
    const mapX = (x: number): number => half + x * scale;
    const mapZ = (z: number): number => half + z * scale;

    // Green belt land.
    ctx.fillStyle = '#6f9558';
    ctx.fillRect(0, 0, size, size);
    // Subtle outer country variation.
    const gradient = ctx.createRadialGradient(half, half, 90, half, half, half);
    gradient.addColorStop(0, 'rgba(255,255,255,0.06)');
    gradient.addColorStop(1, 'rgba(20,45,25,0.28)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);

    const fillRectWorld = (minX: number, maxX: number, minZ: number, maxZ: number, color: string): void => {
      ctx.fillStyle = color;
      ctx.fillRect(mapX(minX), mapZ(minZ), (maxX - minX) * scale, (maxZ - minZ) * scale);
    };
    // Parks and gardens.
    fillRectWorld(CENTRAL_PARK.minX, CENTRAL_PARK.maxX, CENTRAL_PARK.minZ, CENTRAL_PARK.maxZ, '#4f7a47');
    fillRectWorld(RINY_PARK.minX, RINY_PARK.maxX, RINY_PARK.minZ, RINY_PARK.maxZ, '#4d7d45');
    // Crescent inner gardens (south half-circle).
    ctx.fillStyle = '#4f7a47';
    ctx.beginPath();
    ctx.arc(mapX(CRESCENT.cx), mapZ(CRESCENT.cz), (CRESCENT.radius - CRESCENT_CORRIDOR_HALF) * scale, 0, Math.PI);
    ctx.fill();
    // Pond parks: soft darker green halos plus blue water discs.
    for (const pond of PONDS) {
      ctx.fillStyle = '#4f7a47';
      ctx.beginPath();
      ctx.arc(mapX(pond.x), mapZ(pond.z), (pond.r + 26) * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    // Ring canal (Riny Waterway): wide blue stroke along the canal centerline.
    ctx.strokeStyle = '#4b93ab';
    ctx.lineWidth = Math.max(3, (CANAL.waterOuter - CANAL.waterInner) * scale);
    ctx.beginPath();
    ctx.arc(mapX(CANAL.cx), mapZ(CANAL.cz), CANAL.radius * scale, 0, Math.PI * 2);
    ctx.stroke();
    // Riny Park pond and the outer-district ponds.
    ctx.fillStyle = '#4b93ab';
    ctx.beginPath();
    ctx.arc(mapX(RINY_PARK.pondX), mapZ(RINY_PARK.pondZ), RINY_PARK.pondR * scale, 0, Math.PI * 2);
    ctx.fill();
    for (const pond of PONDS) {
      ctx.beginPath();
      ctx.arc(mapX(pond.x), mapZ(pond.z), (pond.r + 1.9) * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    // Town square.
    fillRectWorld(TOWN_SQUARE.minX, TOWN_SQUARE.maxX, TOWN_SQUARE.minZ, TOWN_SQUARE.maxZ, '#cfc7b5');
    fillRectWorld(-TOWN_SQUARE.entranceHalfWidth, TOWN_SQUARE.entranceHalfWidth, TOWN_SQUARE.maxZ, TOWN_SQUARE.entranceMaxZ, '#cfc7b5');

    // Road helper.
    const strokeLine = (ax: number, az: number, bx: number, bz: number, widthMeters: number, color: string): void => {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2, widthMeters * scale);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(mapX(ax), mapZ(az));
      ctx.lineTo(mapX(bx), mapZ(bz));
      ctx.stroke();
    };
    const roadColor = '#555b60';
    const roadEdge = '#8a8f92';

    // Sidewalk halo under every road for readability.
    for (const edge of this.data.edges) {
      strokeLine(edge.ax, edge.az, edge.bx, edge.bz, CONFIG.track.halfWidth * 2 + 7, roadEdge);
    }
    for (const def of EXTRA_STRAIGHTS) {
      strokeLine(def.ax, def.az, def.bx, def.bz, def.halfWidth * 2 + 7, roadEdge);
    }
    // Crescent and ring halos.
    ctx.strokeStyle = roadEdge;
    ctx.lineWidth = (CRESCENT.halfWidth * 2 + 7) * scale;
    ctx.beginPath();
    ctx.arc(mapX(CRESCENT.cx), mapZ(CRESCENT.cz), CRESCENT.radius * scale, 0, Math.PI);
    ctx.stroke();
    for (const arc of EXTRA_ARCS) {
      ctx.lineWidth = (arc.halfWidth * 2 + 7) * scale;
      ctx.beginPath();
      ctx.arc(mapX(arc.cx), mapZ(arc.cz), arc.radius * scale, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Asphalt.
    for (const edge of this.data.edges) {
      strokeLine(edge.ax, edge.az, edge.bx, edge.bz, CONFIG.track.halfWidth * 2, roadColor);
    }
    for (const def of EXTRA_STRAIGHTS) {
      strokeLine(def.ax, def.az, def.bx, def.bz, def.halfWidth * 2, roadColor);
    }
    ctx.strokeStyle = roadColor;
    ctx.lineWidth = CRESCENT.halfWidth * 2 * scale;
    ctx.beginPath();
    ctx.arc(mapX(CRESCENT.cx), mapZ(CRESCENT.cz), CRESCENT.radius * scale, 0, Math.PI);
    ctx.stroke();
    for (const arc of EXTRA_ARCS) {
      ctx.lineWidth = arc.halfWidth * 2 * scale;
      ctx.beginPath();
      ctx.arc(mapX(arc.cx), mapZ(arc.cz), arc.radius * scale, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Yellow centre hints on the main boulevards.
    ctx.strokeStyle = 'rgba(230, 196, 92, 0.8)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 6]);
    for (const edge of this.data.edges) {
      strokeLine(edge.ax, edge.az, edge.bx, edge.bz, 1.0, 'rgba(230, 196, 92, 0.75)');
    }
    for (const def of EXTRA_STRAIGHTS) {
      strokeLine(def.ax, def.az, def.bx, def.bz, 1.0, 'rgba(230, 196, 92, 0.75)');
    }
    for (const arc of EXTRA_ARCS) {
      ctx.beginPath();
      ctx.arc(mapX(arc.cx), mapZ(arc.cz), arc.radius * scale, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Stone-arch bridges spanning the ring canal.
    for (const bridge of BRIDGES) {
      ctx.save();
      ctx.translate(mapX(bridge.x), mapZ(bridge.z));
      if (bridge.axis === 'z') ctx.rotate(Math.PI / 2);
      const len = bridge.halfLength * 2 * scale;
      const deckW = (bridge.roadHalfWidth + bridge.sidewalkWidth) * 2 * scale + 2;
      ctx.fillStyle = '#d6cdb8';
      ctx.strokeStyle = '#5b5448';
      ctx.lineWidth = 1.4;
      ctx.fillRect(-len / 2, -deckW / 2, len, deckW);
      ctx.strokeRect(-len / 2, -deckW / 2, len, deckW);
      ctx.fillStyle = roadColor;
      ctx.fillRect(-len / 2 + 1.5, -deckW / 2 + 2.0, len - 3, deckW - 4.0);
      ctx.restore();
    }

    // Buildings.
    for (const b of this.data.buildings) {
      let color = '#b08a6d';
      if (b.id.startsWith('town-hall')) color = '#d8b45c';
      else if (b.id.startsWith('hospital')) color = '#d9534f';
      else if (b.id.startsWith('school')) color = '#e08a4b';
      else if (b.id.startsWith('academy')) color = '#5b86b8';
      else if (b.id.startsWith('chapel')) color = '#9a6ea8';
      else if (b.id.startsWith('riny-tower')) color = '#3f6e7f';
      else if (b.id.startsWith('crescent-')) color = '#b3755b';
      else if (b.id.startsWith('warehouse')) color = '#8a5a46';
      else if (b.id.startsWith('canal-wall') || b.id.startsWith('pond-bank')) color = '#9aa39a';
      else if (b.id.startsWith('terrace-')) color = '#a5745f';
      else if (b.id.startsWith('square-')) color = '#a16b55';
      else if (b.id.startsWith('bandstand')) color = '#3d7a62';
      else if (b.id.startsWith('fountain')) color = '#5ba8c2';
      ctx.save();
      ctx.translate(mapX(b.x), mapZ(b.z));
      ctx.rotate(-b.rotation);
      ctx.fillStyle = color;
      const w = Math.max(1.4, b.halfWidth * 2 * scale);
      const d = Math.max(1.4, b.halfDepth * 2 * scale);
      ctx.fillRect(-w / 2, -d / 2, w, d);
      ctx.restore();
    }

    // Landmark letters.
    const marker = (x: number, z: number, label: string, color: string): void => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(mapX(x), mapZ(z), 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fffaf0';
      ctx.font = '700 12px "Avenir Next", "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, mapX(x), mapZ(z) + 0.5);
    };
    marker(HOSPITAL.x, HOSPITAL.z, 'H', '#c0392b');
    marker(SCHOOL.x, SCHOOL.z, 'S', '#c26a2e');
    marker(ACADEMY.x, ACADEMY.z, 'A', '#3f6c9c');
    marker((RINY_PARK.minX + RINY_PARK.maxX) / 2, (RINY_PARK.minZ + RINY_PARK.maxZ) / 2, 'P', '#2f6b3f');
    marker(0, 3, 'T', '#8f6f24');
    marker(WAREHOUSE_WAY.xMin + 90, WAREHOUSE_WAY.z, 'W', '#7a4a34');

    // Boundary wall ring + subtle inner border.
    ctx.strokeStyle = 'rgba(255, 245, 220, 0.85)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(half, half, this.radius * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = hexToRgba('#143328', 0.55);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(half, half, this.radius * scale + 4.5, 0, Math.PI * 2);
    ctx.stroke();

    // Compass N.
    ctx.fillStyle = '#fffaf0';
    ctx.font = '700 22px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('N', half, 8);
  }
}
