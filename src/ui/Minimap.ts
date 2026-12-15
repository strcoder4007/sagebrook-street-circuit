import {
  ACADEMY,
  BRIDGES,
  CENTRAL_PARK,
  CITY_BOUNDS,
  CRESCENT,
  CRESCENT_CORRIDOR_HALF,
  EXTRA_ARCS,
  EXTRA_STRAIGHTS,
  HOSPITAL,
  PONDS,
  RINY_PARK,
  RIVER,
  SCHOOL,
  TOWN_SQUARE,
  WAREHOUSE_WAY,
  riverZAt,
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
const MAP_PAD = 16;

/**
 * Rectangular north-up minimap matching the real-city bounds. The static city
 * map (land, parks, river, ponds, plaza, roads, bridges, buildings, landmark
 * letters and the rectangular city-limit wall) is painted once onto an
 * offscreen bitmap; each update only blits it and draws the player arrow.
 */
export class Minimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly background: HTMLCanvasElement;
  private readonly data: MinimapData;
  private readonly scaleX: number;
  private readonly scaleZ: number;
  private readonly scale: number;
  private readonly originX: number;
  private readonly originZ: number;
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
    const width = CITY_BOUNDS.maxX - CITY_BOUNDS.minX;
    const height = CITY_BOUNDS.maxZ - CITY_BOUNDS.minZ;
    this.scaleX = (CANVAS_SIZE - MAP_PAD * 2) / width;
    this.scaleZ = (CANVAS_SIZE - MAP_PAD * 2) / height;
    this.scale = Math.min(this.scaleX, this.scaleZ);
    this.originX = CANVAS_SIZE / 2 - ((CITY_BOUNDS.minX + CITY_BOUNDS.maxX) / 2) * this.scale;
    this.originZ = CANVAS_SIZE / 2 - ((CITY_BOUNDS.minZ + CITY_BOUNDS.maxZ) / 2) * this.scale;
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
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    ctx.drawImage(this.background, 0, 0);

    const px = this.mapX(x);
    const pz = this.mapZ(z);
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(Math.PI - yaw);
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(9, 10);
    ctx.lineTo(0, 5);
    ctx.lineTo(-9, 10);
    ctx.closePath();
    ctx.fillStyle = '#ff7a2f';
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#fffaf0';
    ctx.stroke();
    ctx.restore();
  }

  dispose(): void {
    this.ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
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
    const scale = this.scale;
    const mapX = (x: number): number => this.mapX(x);
    const mapZ = (z: number): number => this.mapZ(z);

    // Green belt land everywhere inside the city limits.
    ctx.fillStyle = '#6f9558';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    const gradient = ctx.createLinearGradient(0, 0, 0, CANVAS_SIZE);
    gradient.addColorStop(0, 'rgba(255,255,255,0.05)');
    gradient.addColorStop(1, 'rgba(20,45,25,0.16)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    const fillRectWorld = (minX: number, maxX: number, minZ: number, maxZ: number, color: string): void => {
      ctx.fillStyle = color;
      ctx.fillRect(mapX(minX), mapZ(minZ), (maxX - minX) * scale, (maxZ - minZ) * scale);
    };
    // Parks and gardens.
    fillRectWorld(CENTRAL_PARK.minX, CENTRAL_PARK.maxX, CENTRAL_PARK.minZ, CENTRAL_PARK.maxZ, '#4f7a47');
    fillRectWorld(RINY_PARK.minX, RINY_PARK.maxX, RINY_PARK.minZ, RINY_PARK.maxZ, '#4d7d45');
    ctx.fillStyle = '#4f7a47';
    ctx.beginPath();
    ctx.arc(mapX(CRESCENT.cx), mapZ(CRESCENT.cz), (CRESCENT.radius - CRESCENT_CORRIDOR_HALF) * scale, 0, Math.PI);
    ctx.fill();
    for (const pond of PONDS) {
      ctx.fillStyle = '#4f7a47';
      ctx.beginPath();
      ctx.arc(mapX(pond.x), mapZ(pond.z), (pond.r + 28) * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Winding Riny River.
    ctx.strokeStyle = '#4b93ab';
    ctx.lineWidth = Math.max(4, RIVER.waterHalfWidth * 2 * scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let first = true;
    for (let x = RIVER.xMin; x <= RIVER.xMax; x += 12) {
      const px = mapX(x);
      const pz = mapZ(riverZAt(x));
      if (first) {
        ctx.moveTo(px, pz);
        first = false;
      } else {
        ctx.lineTo(px, pz);
      }
    }
    ctx.stroke();
    ctx.lineCap = 'butt';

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

    const roadColor = '#555b60';
    const roadEdge = '#8f9497';
    const strokeLine = (ax: number, az: number, bx: number, bz: number, widthMeters: number, color: string): void => {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2, widthMeters * scale);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(mapX(ax), mapZ(az));
      ctx.lineTo(mapX(bx), mapZ(bz));
      ctx.stroke();
    };

    // Sidewalk halos.
    for (const edge of this.data.edges) {
      strokeLine(edge.ax, edge.az, edge.bx, edge.bz, 5.8 * 2 + 7, roadEdge);
    }
    for (const def of EXTRA_STRAIGHTS) {
      strokeLine(def.ax, def.az, def.bx, def.bz, def.halfWidth * 2 + 7, roadEdge);
    }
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
      strokeLine(edge.ax, edge.az, edge.bx, edge.bz, 5.8 * 2, roadColor);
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

    // Dashed centre hints.
    ctx.strokeStyle = 'rgba(230, 196, 92, 0.78)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 6]);
    const hintColor = 'rgba(230, 196, 92, 0.78)';
    for (const edge of this.data.edges) {
      strokeLine(edge.ax, edge.az, edge.bx, edge.bz, 1.0, hintColor);
    }
    for (const def of EXTRA_STRAIGHTS) {
      strokeLine(def.ax, def.az, def.bx, def.bz, 1.0, hintColor);
    }
    for (const arc of EXTRA_ARCS) {
      ctx.beginPath();
      ctx.arc(mapX(arc.cx), mapZ(arc.cz), arc.radius * scale, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Stone-arch road bridges.
    for (const bridge of BRIDGES) {
      ctx.save();
      ctx.translate(mapX(bridge.x), mapZ(bridge.z));
      if (bridge.axis === 'z') ctx.rotate(Math.PI / 2);
      const len = bridge.halfLength * 2 * scale;
      const deckW = (bridge.roadHalfWidth + bridge.sidewalkWidth) * 2 * scale + 3;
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
      else if (b.id.startsWith('warehouse')) color = '#8a5a46';
      else if (b.id.startsWith('crescent-')) color = '#b3755b';
      else if (b.id.startsWith('terrace-')) color = '#a5745f';
      else if (b.id.startsWith('square-')) color = '#a16b55';
      else if (b.id.startsWith('grid-')) color = '#a98066';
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

    // Rectangular city-limit wall.
    const left = mapX(CITY_BOUNDS.minX);
    const top = mapZ(CITY_BOUNDS.minZ);
    const w = (CITY_BOUNDS.maxX - CITY_BOUNDS.minX) * scale;
    const h = (CITY_BOUNDS.maxZ - CITY_BOUNDS.minZ) * scale;
    ctx.strokeStyle = 'rgba(255, 245, 220, 0.92)';
    ctx.lineWidth = 4;
    ctx.strokeRect(left, top, w, h);
    ctx.strokeStyle = 'rgba(20, 51, 40, 0.6)';
    ctx.lineWidth = 2;
    ctx.strokeRect(left - 3, top - 3, w + 6, h + 6);

    // Compass N.
    ctx.fillStyle = '#fffaf0';
    ctx.font = '700 20px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('N', CANVAS_SIZE / 2, 6);
  }
}
