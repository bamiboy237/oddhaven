import Phaser from "phaser";
import type { ResidentMeta } from "@oddhaven/shared";
import { net } from "../net.js";
import { bus } from "../bus.js";
import { weatherFor } from "../life.js";

const TILE = 32;
const SCALE = 1;

type Facing = "north" | "south" | "east" | "west";

interface PositionTarget {
  tile: [number, number];
  nextTile?: [number, number];
  progress?: number;
  facing: Facing;
  status?: string;
  remainingTiles?: number;
}

interface Bubble {
  container: Phaser.GameObjects.Container;
  background: Phaser.GameObjects.Graphics;
  nameText: Phaser.GameObjects.Text;
  text: Phaser.GameObjects.Text;
  cue: Phaser.GameObjects.Text;
  full: string;
  shown: number;
  width: number;
  height: number;
  thinking: boolean;
  streaming?: boolean;
  pending: string;
  streamDone?: boolean;
  timer?: Phaser.Time.TimerEvent;
  revealTimer?: Phaser.Time.TimerEvent;
  hold?: Phaser.Time.TimerEvent;
  cueTween?: Phaser.Tweens.Tween;
}

interface Snapshot {
  time: number;
  x: number;
  y: number;
  facing: Facing;
  moving: boolean;
}

interface Character {
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Image;
  meta: ResidentMeta;
  snapshots: Snapshot[];
  baseX: number;
  baseY: number;
  offsetX: number;
  offsetY: number;
}

/** Render slightly behind the newest sample so two samples always bracket the
 * render time. Constant-speed interpolation removes the easing pulse. */
const INTERP_DELAY_MS = 90;
const MAX_SNAPSHOTS = 8;

const DIR_ROW: Record<Facing, number> = { south: 0, west: 1, east: 2, north: 3 };

export class TownScene extends Phaser.Scene {
  private ground!: Phaser.Tilemaps.TilemapLayer;
  private decor!: Phaser.Tilemaps.TilemapLayer;
  private map!: Phaser.Tilemaps.Tilemap;
  private player!: Phaser.GameObjects.Sprite;
  private playerShadow!: Phaser.GameObjects.Image;
  private playerTarget: PositionTarget = { tile: [38, 65], facing: "south" };
  private playerSnapshots: Snapshot[] = [];
  private characters = new Map<string, Character>();
  private meta = new Map<string, ResidentMeta>();
  private selectedId: string | null = null;
  private ring!: Phaser.GameObjects.Image;
  private nameLabel!: Phaser.GameObjects.Text;
  private hovered: string | null = null;
  private overlay!: Phaser.GameObjects.Rectangle;
  private glows: Phaser.GameObjects.Image[] = [];
  private waterTiles: Array<[number, number]> = [];
  private waterIndices: [number, number] = [10, 11];
  private lampTile = 28;
  private waterPhase = 0;
  private waterTimer = 0;
  private locationTimer = 0;
  private currentLocation = "";
  private dragStart: { x: number; y: number; scrollX: number; scrollY: number } | null = null;
  private dragging = false;
  private pendingMove: { x: number; y: number } | null = null;
  private unsubscribe: (() => void) | undefined;
  private unsubscribeBus: Array<() => void> = [];
  private bubbles = new Map<string, Bubble>();
  private treePositions: Array<[number, number]> = [];
  private visualOffsets = new Map<string, { x: number; y: number }>();
  private offsetTimer = 0;
  private labels: Array<{ text: Phaser.GameObjects.Text; label: string; tileX: number; tileY: number }> = [];
  private anchorAccum = 0;
  private environmentAccum = 0;
  private clockHour = 8;
  private ready = false;
  private defaultZoom = 2;
  private userZoomed = false;
  private wasMoving = false;
  private phoneArmed = true;
  private phoneTimer = 0;
  private mistSprites: Array<{
    sprite: Phaser.GameObjects.Image;
    speed: number;
    baseAlpha: number;
    phase: number;
  }> = [];
  private rainLayer: Phaser.GameObjects.Graphics | null = null;
  private rainActive = false;
  private rainDrops: Array<{ x: number; y: number; speed: number; length: number }> = [];
  private rainTimer = 0;
  private mistLevel = 0.6;

  constructor() {
    super("town");
  }

  preload(): void {
    this.load.image("town-atlas", "/assets/town-atlas.png?rev=unmarked");
    this.load.tilemapTiledJSON("town", "/assets/town.json");
    this.load.image("tree", "/assets/tree.png");
    for (let i = 0; i < 8; i++) {
      this.load.spritesheet(`char-${i}`, `/assets/characters/char-${i}.png`, {
        frameWidth: 24,
        frameHeight: 32,
      });
    }
  }

  create(): void {
    this.textures.get("town-atlas").setFilter(Phaser.Textures.FilterMode.NEAREST);
    for (let i = 0; i < 8; i++) {
      this.textures.get(`char-${i}`).setFilter(Phaser.Textures.FilterMode.NEAREST);
    }

    this.map = this.make.tilemap({ key: "town" });
    const tileset = this.map.addTilesetImage("town", "town-atlas", TILE, TILE, 0, 0)!;
    this.ground = this.map.createLayer("ground", tileset)!;
    this.decor = this.map.createLayer("decor", tileset)!;
    this.ground.setDepth(0);
    this.decor.setDepth(2);

    // Optional overhead layer: roofs, awnings and canopies that draw above
    // characters. Declared by map property "overheadLayer" or by name.
    const overheadName = this.mapProperty("overheadLayer") ?? "overhead";
    if (this.map.getLayer(overheadName)) {
      const overhead = this.map.createLayer(overheadName, tileset);
      overhead?.setDepth(7000);
    }

    const waterProperty = this.mapProperty("waterTiles");
    if (waterProperty) {
      const [a, b] = waterProperty.split(",").map((value) => Number(value.trim()));
      if (Number.isFinite(a) && Number.isFinite(b)) this.waterIndices = [a!, b!];
    }
    const lampProperty = this.mapProperty("lampTile");
    if (lampProperty && Number.isFinite(Number(lampProperty))) this.lampTile = Number(lampProperty);

    this.createAnimations();
    this.createTextures();

    this.player = this.add
      .sprite(this.tileX(this.playerTarget.tile[0]), this.tileY(this.playerTarget.tile[1]), "char-7", 0)
      .setScale(SCALE)
      .setOrigin(0.5, 0.94)
      .setDepth(2000);
    this.player.setTint(0xffe9c8);
    this.playerShadow = this.add.image(this.player.x, this.player.y + 2, "shadow").setDepth(1999).setAlpha(0.5).setScale(0.6);

    const camera = this.cameras.main;
    camera.setBounds(0, 0, this.map.widthInPixels, this.map.heightInPixels);
    this.defaultZoom = this.computeDefaultZoom();
    camera.setZoom(this.defaultZoom);
    camera.startFollow(this.player, true, 0.09, 0.09);
    camera.setRoundPixels(true);

    this.ring = this.add.image(0, 0, "ring").setVisible(false).setDepth(3).setAlpha(0.85).setScale(0.65);
    this.nameLabel = this.add
      .text(0, 0, "", {
        fontFamily: "Georgia, serif",
        fontSize: "12px",
        color: "#f4ecd8",
        backgroundColor: "rgba(18,20,16,0.72)",
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0.5, 1)
      .setDepth(9000)
      .setVisible(false);

    this.overlay = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0xffd9a0, 0.05)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(8000);

    this.buildLampGlows();
    this.collectWater();
    this.buildTrees();
    this.buildPlaceLabels();
    this.buildMist();
    this.buildRain();

    this.input.on("wheel", (_pointer: Phaser.Input.Pointer, _objects: unknown, _dx: number, dy: number) => {
      const camera = this.cameras.main;
      this.userZoomed = true;
      camera.setZoom(Phaser.Math.Clamp(camera.zoom - dy * 0.0016, 0.34, 4));
    });

    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (pointer.rightButtonDown() || pointer.middleButtonDown()) {
        this.dragStart = {
          x: pointer.x,
          y: pointer.y,
          scrollX: this.cameras.main.scrollX,
          scrollY: this.cameras.main.scrollY,
        };
        this.dragging = false;
        this.pendingMove = null;
        this.cameras.main.stopFollow();
        return;
      }
      if (this.pointerOverCharacter(pointer)) return;
      const world = pointer.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
      this.pendingMove = {
        x: Math.floor(world.x / TILE),
        y: Math.floor(world.y / TILE),
      };
      this.dragStart = {
        x: pointer.x,
        y: pointer.y,
        scrollX: this.cameras.main.scrollX,
        scrollY: this.cameras.main.scrollY,
      };
      this.dragging = false;
      this.cameras.main.stopFollow();
    });

    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      if (!this.dragStart || !pointer.isDown) return;
      const distance = Math.max(
        Math.abs(pointer.x - this.dragStart.x),
        Math.abs(pointer.y - this.dragStart.y),
      );
      if (distance > 6) this.dragging = true;
      if (!this.dragging) return;
      const camera = this.cameras.main;
      camera.scrollX = this.dragStart.scrollX - (pointer.x - this.dragStart.x) / camera.zoom;
      camera.scrollY = this.dragStart.scrollY - (pointer.y - this.dragStart.y) / camera.zoom;
    });

    this.input.on("pointerup", () => {
      const wasDragging = this.dragging;
      const pending = this.pendingMove;
      this.dragStart = null;
      this.dragging = false;
      this.pendingMove = null;
      if (!wasDragging && pending) {
        this.moveTo(pending.x, pending.y);
        this.cameras.main.startFollow(this.player, true, 0.09, 0.09);
      }
    });

    this.input.on("pointerupoutside", () => {
      this.dragStart = null;
      this.dragging = false;
      this.pendingMove = null;
    });

    this.input.keyboard?.on("keydown-C", () => {
      this.cameras.main.startFollow(this.player, true, 0.08, 0.08);
    });

    const resize = (size: Phaser.Structs.Size) => {
      this.overlay.setSize(size.width, size.height);
      if (!this.userZoomed) {
        this.defaultZoom = this.computeDefaultZoom();
        this.cameras.main.setZoom(this.defaultZoom);
      }
    };
    this.scale.on("resize", resize);

    this.unsubscribe = net.on((message) => this.onMessage(message));
    this.unsubscribeBus.push(
      bus.on("deselect", () => this.select(null)),
      bus.on("center", () => this.cameras.main.startFollow(this.player, true, 0.08, 0.08)),
    );

    const cleanup = () => {
      this.ready = false;
      this.scale?.off("resize", resize);
      this.unsubscribe?.();
      for (const off of this.unsubscribeBus.splice(0)) off();
      this.events.off("shutdown", cleanup);
      this.events.off("destroy", cleanup);
    };
    this.events.once("shutdown", cleanup);
    this.events.once("destroy", cleanup);

    this.ready = true;
    // Dev hook for automated testing.
    (window as unknown as Record<string, unknown>).__town = this;
  }

  // ------------------------------------------------------------ assets

  private createAnimations(): void {
    const dirs: Array<[Facing, number]> = [
      ["south", 0],
      ["west", 1],
      ["east", 2],
      ["north", 3],
    ];
    for (let appearance = 0; appearance < 8; appearance++) {
      for (const [dir, row] of dirs) {
        const key = `char-${appearance}-${dir}`;
        if (this.anims.exists(key)) continue;
        this.anims.create({
          key,
          frames: [0, 1, 2, 3].map((frame) => ({ key: `char-${appearance}`, frame: row * 4 + frame })),
          frameRate: 4,
          repeat: -1,
        });
      }
    }
  }

  private createTextures(): void {
    if (!this.textures.exists("shadow")) {
      const g = this.add.graphics();
      g.fillStyle(0x10130f, 0.28);
      g.fillEllipse(24, 8, 40, 12);
      g.generateTexture("shadow", 48, 16);
      g.destroy();
    }
    if (!this.textures.exists("ring")) {
      const g = this.add.graphics();
      g.lineStyle(2, 0xd8c46a, 0.9);
      g.strokeEllipse(30, 12, 50, 18);
      g.generateTexture("ring", 60, 24);
      g.destroy();
    }
    if (!this.textures.exists("mist")) {
      const canvas = this.textures.createCanvas("mist", 256, 128);
      if (canvas) {
        const ctx = canvas.getContext();
        for (let blob = 0; blob < 14; blob++) {
          const x = 30 + Math.random() * 196;
          const y = 40 + Math.random() * 48;
          const radius = 28 + Math.random() * 34;
          const gradient = ctx.createRadialGradient(x, y, 2, x, y, radius);
          gradient.addColorStop(0, "rgba(214, 228, 226, 0.16)");
          gradient.addColorStop(0.6, "rgba(200, 218, 216, 0.06)");
          gradient.addColorStop(1, "rgba(200, 218, 216, 0)");
          ctx.fillStyle = gradient;
          ctx.fillRect(0, 0, 256, 128);
        }
        canvas.refresh();
      }
    }
    if (!this.textures.exists("glow")) {
      const canvas = this.textures.createCanvas("glow", 160, 160);
      if (canvas) {
        const ctx = canvas.getContext();
        const gradient = ctx.createRadialGradient(80, 80, 4, 80, 80, 78);
        gradient.addColorStop(0, "rgba(255, 224, 150, 0.85)");
        gradient.addColorStop(0.35, "rgba(255, 200, 110, 0.35)");
        gradient.addColorStop(1, "rgba(255, 190, 90, 0)");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 160, 160);
        canvas.refresh();
      }
    }
  }

  private buildLampGlows(): void {
    const decor = this.map.getLayer("decor")?.data;
    if (!decor) return;
    for (let y = 0; y < decor.length; y++) {
      for (let x = 0; x < decor[y].length; x++) {
        if (decor[y][x].index === this.lampTile) {
          const glow = this.add
            .image(x * TILE + TILE / 2, y * TILE + 8, "glow")
            .setBlendMode(Phaser.BlendModes.ADD)
            .setDepth(4)
            .setAlpha(0)
            .setScale(1.4);
          this.glows.push(glow);
        }
      }
    }
  }

  private collectWater(): void {
    // Prefer the authored water mask: gid 1 marks water (including rivers),
    // 0 marks land. Fall back to the animated water indices for older maps.
    const mask = this.map.getLayer("water")?.data;
    if (mask) {
      for (let y = 0; y < mask.length; y++) {
        for (let x = 0; x < mask[y].length; x++) {
          if (mask[y][x].index > 0) this.waterTiles.push([x, y]);
        }
      }
      if (this.waterTiles.length > 0) return;
    }
    const ground = this.map.getLayer("ground")?.data;
    if (!ground) return;
    for (let y = 0; y < ground.length; y++) {
      for (let x = 0; x < ground[y].length; x++) {
        const index = ground[y][x].index;
        if (index === this.waterIndices[0] || index === this.waterIndices[1]) this.waterTiles.push([x, y]);
      }
    }
  }

  // ------------------------------------------------------------ messages

  private onMessage(message: { kind: string; [key: string]: unknown }): void {
    if (message.kind === "welcome") {
      const roster = message.roster as ResidentMeta[];
      for (const resident of roster) this.meta.set(resident.id, resident);
      this.ensureCharacters();
      return;
    }
    if (message.kind === "positions") {
      const now = performance.now();
      const player = message.player as PositionTarget;
      this.playerTarget = player;
      this.pushSnapshot(this.playerSnapshots, player, now);
      const residents = message.residents as Array<PositionTarget & { residentId: string }>;
      for (const position of residents) {
        const character = this.characters.get(position.residentId);
        if (!character) continue;
        this.pushSnapshot(character.snapshots, position, now);
      }
      return;
    }
    if (message.kind === "dialogue.start") {
      this.startStreamBubble(message.residentId as string);
      return;
    }
    if (message.kind === "dialogue.delta") {
      this.appendStreamBubble(message.residentId as string, message.text as string);
      return;
    }
    if (message.kind === "dialogue.end") {
      this.endStreamBubble(message.residentId as string, message.text as string);
      this.heardLine(
        message.residentId as string,
        String(message.residentName ?? this.meta.get(message.residentId as string)?.name ?? ""),
        message.text as string,
      );
      return;
    }
    if (message.kind === "dialogue") {
      const id = message.speakerId as string;
      const text = message.text as string;
      const existing = this.bubbles.get(id);
      if (existing && (existing.streaming || existing.full === text)) return;
      this.showBubble(id, text);
      this.heardLine(id, String(message.speakerName ?? this.meta.get(id)?.name ?? ""), text);
      return;
    }
    if (message.kind === "thinking") {
      this.showBubble(message.residentId as string, "…", 6000, true);
      return;
    }
    if (message.kind === "clock") {
      const clock = message.clock as string;
      const match = clock.match(/(\d{2}):(\d{2})/);
      if (match) this.clockHour = Number(match[1]) + Number(match[2]) / 60;
      const weather = weatherFor(Number(message.day ?? 0), this.clockHour);
      this.setMist(weather.mist);
      this.setRain(weather.rain);
      this.applyLighting();
    }
  }

  private ensureCharacters(): void {
    for (const [id, meta] of this.meta) {
      if (this.characters.has(id)) continue;
      const sprite = this.add
        .sprite(0, 0, `char-${meta.appearance}`, 0)
        .setScale(SCALE)
        .setOrigin(0.5, 0.94)
        .setDepth(2000)
        .setVisible(false);
      sprite.setInteractive({ useHandCursor: true, pixelPerfect: false });
      sprite.on("pointerdown", () => {
        this.selectStacked(id);
      });
      sprite.on("pointerover", () => {
        if (this.selectedId === id) return;
        this.hovered = id;
        this.nameLabel.setText(meta.name).setVisible(true);
      });
      sprite.on("pointerout", () => {
        if (this.hovered === id) this.hovered = null;
        this.nameLabel.setVisible(false);
      });
      const shadow = this.add.image(0, 0, "shadow").setDepth(1999).setAlpha(0.5).setScale(0.6).setVisible(false);
      this.characters.set(id, {
        sprite,
        shadow,
        meta,
        snapshots: [],
        baseX: 0,
        baseY: 0,
        offsetX: 0,
        offsetY: 0,
      });
    }
  }

  // ------------------------------------------------------------ frame

  update(_time: number, delta: number): void {
    if (!this.ready) return;
    this.interpolatePlayer(delta);
    for (const [id, character] of this.characters) this.interpolateCharacter(id, character, delta);

    for (const [id, bubble] of this.bubbles) {
      const character = this.characters.get(id);
      if (!character) continue;
      bubble.container.setPosition(
        character.sprite.x,
        character.sprite.y - character.sprite.displayHeight - bubble.height / 2 - 10,
      );
    }

    if (this.selectedId) {
      const character = this.characters.get(this.selectedId);
      if (character) {
        this.ring.setPosition(character.sprite.x, character.sprite.y + 2);
      } else {
        this.ring.setVisible(false);
      }
    }
    if (this.selectedId) {
      this.nameLabel.setVisible(false);
    } else if (this.hovered) {
      const character = this.characters.get(this.hovered);
      if (character) {
        this.nameLabel.setPosition(character.sprite.x, character.sprite.y - character.sprite.displayHeight - 8);
      }
    }

    this.waterTimer += delta;
    if (this.waterTimer > 700) {
      this.waterTimer = 0;
      this.waterPhase = 1 - this.waterPhase;
      for (const [x, y] of this.waterTiles) {
        const tile = this.ground.getTileAt(x, y);
        if (!tile) continue;
        if (tile.index === this.waterIndices[0]) this.ground.putTileAt(this.waterIndices[1], x, y);
        else if (tile.index === this.waterIndices[1]) this.ground.putTileAt(this.waterIndices[0], x, y);
      }
    }

    this.locationTimer += delta;
    if (this.locationTimer > 600) {
      this.locationTimer = 0;
      this.updateLocation();
      this.updateLabels();
    }

    this.anchorAccum += delta;
    if (this.anchorAccum > 100) {
      this.anchorAccum = 0;
      this.emitAnchors();
    }

    this.environmentAccum += delta;
    if (this.environmentAccum > 800) {
      this.environmentAccum = 0;
      this.emitEnvironment();
    }

    this.offsetTimer += delta;
    if (this.offsetTimer > 250) {
      this.offsetTimer = 0;
      this.updateVisualOffsets();
    }

    // Unmarked clearing phone: one distant double ring per approach.
    this.updateWeatherVisuals(delta, _time);

    this.phoneTimer += delta;
    if (this.phoneTimer > 500) {
      this.phoneTimer = 0;
      const distance = Math.max(
        Math.abs(this.playerTarget.tile[0] - 40),
        Math.abs(this.playerTarget.tile[1] - 7),
      );
      if (distance <= 3 && this.phoneArmed) {
        this.phoneArmed = false;
        bus.emit("phone-ring", {
          pan: Phaser.Math.Clamp((40 - this.playerTarget.tile[0]) / 10, -0.7, 0.7),
        });
      } else if (distance > 6) {
        this.phoneArmed = true;
      }
    }
  }

  /** Residents sharing a tile get small deterministic offsets so names and
   * clicks can target them individually. */
  private updateVisualOffsets(): void {
    const groups = new Map<string, string[]>();
    for (const [id, character] of this.characters) {
      const key = `${Math.round(character.baseX / 20)},${Math.round(character.baseY / 20)}`;
      const list = groups.get(key);
      if (list) list.push(id);
      else groups.set(key, [id]);
    }
    const next = new Map<string, { x: number; y: number }>();
    for (const ids of groups.values()) {
      if (ids.length < 2) continue;
      ids.sort();
      ids.forEach((id, index) => {
        if (id === this.selectedId) {
          next.set(id, { x: 0, y: 0 });
          return;
        }
        const angle = (index / ids.length) * Math.PI * 2;
        const radius = Math.min(7, 3 + ids.length * 0.4);
        next.set(id, {
          x: Math.cos(angle) * radius,
          y: Math.sin(angle) * radius * 0.55,
        });
      });
    }
    this.visualOffsets = next;
  }

  private selectStacked(id: string): void {
    const clicked = this.characters.get(id);
    if (!clicked) return;
    const group = [...this.characters.entries()]
      .filter(([, character]) =>
        Math.abs(character.baseX - clicked.baseX) < 22 &&
        Math.abs(character.baseY - clicked.baseY) < 22,
      )
      .map(([otherId]) => otherId)
      .sort();
    if (group.length <= 1) {
      this.select(id);
      return;
    }
    const index = this.selectedId ? group.indexOf(this.selectedId) : -1;
    this.select(group[(index + 1) % group.length]!);
  }

  private pushSnapshot(list: Snapshot[], target: PositionTarget, time: number): void {
    const next = target.nextTile ?? target.tile;
    const progress = target.progress ?? 0;
    list.push({
      time,
      x: (target.tile[0] + (next[0] - target.tile[0]) * progress + 0.5) * TILE,
      y: (target.tile[1] + (next[1] - target.tile[1]) * progress + 0.92) * TILE,
      facing: target.facing,
      moving: Boolean(target.nextTile) && progress < 1,
    });
    if (list.length > MAX_SNAPSHOTS) list.shift();
  }

  private sample(list: Snapshot[], renderTime: number): Snapshot | null {
    if (list.length === 0) return null;
    if (list.length === 1) return list[0]!;
    const last = list[list.length - 1]!;
    if (renderTime >= last.time) {
      const previous = list[list.length - 2]!;
      const span = Math.max(1, last.time - previous.time);
      const ahead = Math.min(120, renderTime - last.time);
      return {
        time: renderTime,
        x: last.x + ((last.x - previous.x) / span) * ahead,
        y: last.y + ((last.y - previous.y) / span) * ahead,
        facing: last.facing,
        moving: last.moving,
      };
    }
    if (renderTime <= list[0]!.time) return list[0]!;
    for (let index = 0; index < list.length - 1; index++) {
      const a = list[index]!;
      const b = list[index + 1]!;
      if (renderTime >= a.time && renderTime <= b.time) {
        const span = Math.max(1, b.time - a.time);
        const t = Phaser.Math.Clamp((renderTime - a.time) / span, 0, 1);
        return {
          time: renderTime,
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          facing: t < 0.5 ? a.facing : b.facing,
          moving: a.moving || b.moving,
        };
      }
    }
    return last;
  }

  private interpolatePlayer(_delta: number): void {
    const sample = this.sample(this.playerSnapshots, performance.now() - INTERP_DELAY_MS);
    if (!sample) return;
    this.player.setPosition(sample.x, sample.y);
    this.player.setDepth(sample.y + 1000);
    this.playerShadow.setPosition(sample.x, sample.y + 2);
    this.playerShadow.setDepth(sample.y + 999);
    if (this.wasMoving && !sample.moving) bus.emit("travel-end");
    this.wasMoving = sample.moving;
    if (sample.moving) {
      const key = `char-7-${sample.facing}`;
      if (!this.player.anims.isPlaying || this.player.anims.currentAnim?.key !== key) {
        this.player.play(key);
      }
    } else {
      this.player.anims.stop();
      this.player.setFrame(DIR_ROW[sample.facing] * 4);
    }
  }

  private interpolateCharacter(id: string, character: Character, _delta: number): void {
    const sample = this.sample(character.snapshots, performance.now() - INTERP_DELAY_MS);
    if (!sample) return;
    if (!character.sprite.visible) {
      character.sprite.setVisible(true);
      character.shadow.setVisible(true);
    }
    character.baseX = sample.x;
    character.baseY = sample.y;
    const target = this.visualOffsets.get(id) ?? { x: 0, y: 0 };
    character.offsetX += (target.x - character.offsetX) * 0.12;
    character.offsetY += (target.y - character.offsetY) * 0.12;
    character.sprite.setPosition(sample.x + character.offsetX, sample.y + character.offsetY);
    character.sprite.setDepth(sample.y + character.offsetY + 1000);
    character.shadow.setPosition(sample.x + character.offsetX, sample.y + character.offsetY + 2);
    character.shadow.setDepth(sample.y + character.offsetY + 999);

    if (sample.moving) {
      const key = `char-${character.meta.appearance}-${sample.facing}`;
      if (!character.sprite.anims.isPlaying || character.sprite.anims.currentAnim?.key !== key) {
        character.sprite.play(key);
      }
    } else {
      character.sprite.anims.stop();
      character.sprite.setFrame(DIR_ROW[sample.facing] * 4);
    }

    if (this.selectedId === id) {
      this.ring.setVisible(true).setPosition(sample.x, sample.y + 2);
    }
  }

  private tileX(x: number): number {
    return (x + 0.5) * TILE;
  }

  private tileY(y: number): number {
    return (y + 0.92) * TILE;
  }

  // ------------------------------------------------------------ interaction

  private pointerOverCharacter(pointer: Phaser.Input.Pointer): boolean {
    for (const character of this.characters.values()) {
      const bounds = character.sprite.getBounds();
      if (Phaser.Geom.Rectangle.Contains(bounds, pointer.worldX, pointer.worldY)) return true;
    }
    return false;
  }

  private select(id: string | null): void {
    this.selectedId = id;
    this.ring.setVisible(false);
    this.nameLabel.setVisible(false);
    this.hovered = null;
    if (!id) {
      bus.emit("select", null);
      return;
    }
    const meta = this.meta.get(id);
    if (meta) bus.emit("select", meta);
  }

  private moveTo(tileX: number, tileY: number): void {
    const objectLayer = this.map.getObjectLayer("places");
    let destination = `tile:${tileX},${tileY}`;
    if (objectLayer) {
      for (const object of objectLayer.objects) {
        if (object.x === undefined && object.y === undefined) continue;
        const px = Math.floor((object.x ?? 0) / TILE);
        const py = Math.floor((object.y ?? 0) / TILE);
        if (Math.abs(px - tileX) <= 2 && Math.abs(py - tileY) <= 2) {
          destination = object.name;
          break;
        }
      }
    }
    net.send({ kind: "move", destination });
    bus.emit("follow");
    const placeLayer = this.map.getObjectLayer("places");
    const place = placeLayer?.objects.find((entry) => entry.name === destination);
    const label = (place?.properties as Array<{ name: string; value: unknown }> | undefined)
      ?.find((property) => property.name === "label")?.value;
    bus.emit("travel", { label: typeof label === "string" ? label : null });
  }

  private updateLocation(): void {
    if (this.playerTarget.nextTile) {
      if (this.currentLocation !== "On the road") {
        this.currentLocation = "On the road";
        bus.emit("location", { label: "On the road", id: "" });
      }
      return;
    }
    const objectLayer = this.map.getObjectLayer("places");
    if (!objectLayer) return;
    let best = "";
    let bestId = "";
    let bestDistance = Infinity;
    for (const object of objectLayer.objects) {
      const px = (object.x ?? 0) / TILE;
      const py = (object.y ?? 0) / TILE;
      const distance = Math.max(Math.abs(px - this.playerTarget.tile[0]), Math.abs(py - this.playerTarget.tile[1]));
      if (distance <= 3 && distance < bestDistance) {
        bestDistance = distance;
        best = (object.properties as Array<{ name: string; value: string }> | undefined)?.find((p) => p.name === "label")?.value ?? object.name;
        bestId = object.name;
      }
    }
    if (!best) {
      best = "Oddhaven";
      bestId = "";
    }
    if (best !== this.currentLocation) {
      this.currentLocation = best;
      bus.emit("location", { label: best, id: bestId });
    }
  }

  // ------------------------------------------------------------ bubbles

  private heardLine(speakerId: string, speakerName: string, text: string): void {
    const character = this.characters.get(speakerId);
    if (!character || !this.isNearPlayer(character) || !text.trim()) return;
    bus.emit("heard", {
      id: `${speakerId}:${Date.now()}:${text.slice(0, 24)}`,
      speakerId,
      speakerName,
      text,
      at: Date.now(),
    });
  }

  private isNearPlayer(character: Character, tiles = 9): boolean {
    return (
      Math.max(
        Math.abs(character.sprite.x - this.player.x),
        Math.abs(character.sprite.y - this.player.y),
      ) / TILE <= tiles
    );
  }

  private showBubble(id: string, text: string, duration = 15000, thinking = false): void {
    const character = this.characters.get(id);
    if (!character) return;
    if (!this.isNearPlayer(character) && id !== this.selectedId) return;
    this.destroyBubble(id);

    const speaker = (this.meta.get(id)?.name ?? "").toUpperCase();
    const full = thinking ? "…" : this.displayText(text);
    const style = {
      fontFamily: "Georgia, serif",
      fontSize: "13px",
      color: "#1d1a16",
      wordWrap: { width: 202, useAdvancedWrap: true },
      lineSpacing: 2,
    };
    const nameText = this.add.text(0, 0, speaker, {
      fontFamily: "ui-monospace, Menlo, monospace",
      fontSize: "8px",
      color: "#7a6d58",
    });
    const textObject = this.add.text(0, 0, full, style);
    const cue = this.add.text(0, 0, "▾", {
      fontFamily: "Georgia, serif",
      fontSize: "11px",
      color: "#7a6d58",
    }).setVisible(false);
    const paddingX = 10;
    const paddingY = 6;
    const nameHeight = nameText.height;
    const gap = 3;
    const width = Math.min(240, Math.max(78, Math.max(nameText.width, textObject.width) + paddingX * 2 + 10));
    const height = nameHeight + gap + textObject.height + paddingY * 2;

    const bubbleX = character.sprite.x;
    const bubbleY = character.sprite.y - character.sprite.displayHeight - height / 2 - 10;
    const container = this.add.container(bubbleX, bubbleY, []);
    const background = this.add.graphics();
    container.add([background, nameText, textObject, cue]);
    container.setDepth(9500);
    container.setAlpha(0);

    const bubble: Bubble = {
      container,
      background,
      nameText,
      text: textObject,
      cue,
      full,
      shown: thinking ? full.length : 0,
      width,
      height,
      thinking,
      pending: "",
    };
    this.bubbles.set(id, bubble);
    this.layoutBubble(bubble);
    if (!thinking) bubble.text.setText("");
    this.fadeOverlappingBubbles(id);
    this.tweens.add({ targets: container, alpha: 1, y: container.y - 4, duration: 160 });

    if (thinking) {
      bubble.hold = this.time.delayedCall(duration, () => this.fadeBubble(id));
      return;
    }

    bubble.timer = this.time.addEvent({
      delay: 32,
      loop: true,
      callback: () => {
        const current = this.bubbles.get(id);
        if (!current) return;
        if (current.shown >= current.full.length) {
          current.timer?.remove();
          current.timer = undefined;
          this.showCue(current);
          current.hold = this.time.delayedCall(duration, () => this.fadeBubble(id));
          return;
        }
        current.shown = Math.min(current.full.length, current.shown + 1);
        current.text.setText(current.full.slice(0, current.shown));
      },
    });
  }

  private displayText(text: string): string {
    return text.length > 300 ? text.slice(0, 297) + "..." : text;
  }

  private startStreamBubble(id: string): void {
    const character = this.characters.get(id);
    if (!character) return;
    if (!this.isNearPlayer(character) && id !== this.selectedId) return;
    this.destroyBubble(id);
    const container = this.add
      .container(character.sprite.x, character.sprite.y - character.sprite.displayHeight - 10)
      .setDepth(9500);
    const background = this.add.graphics();
    const nameText = this.add.text(0, 0, (this.meta.get(id)?.name ?? "").toUpperCase(), {
      fontFamily: "ui-monospace, Menlo, monospace",
      fontSize: "8px",
      color: "#7a6d58",
    });
    const text = this.add.text(0, 0, "", {
      fontFamily: "Georgia, serif",
      fontSize: "13px",
      color: "#1d1a16",
      wordWrap: { width: 202, useAdvancedWrap: true },
      lineSpacing: 2,
    });
    const cue = this.add.text(0, 0, "▾", {
      fontFamily: "Georgia, serif",
      fontSize: "11px",
      color: "#7a6d58",
    }).setVisible(false);
    container.add([background, nameText, text, cue]);
    const bubble: Bubble = {
      container,
      background,
      nameText,
      text,
      cue,
      full: "",
      shown: 0,
      width: 78,
      height: 34,
      thinking: false,
      streaming: true,
      pending: "",
      streamDone: false,
    };
    this.bubbles.set(id, bubble);
    this.layoutBubble(bubble);
  }

  private appendStreamBubble(id: string, chunk: string): void {
    let bubble = this.bubbles.get(id);
    if (!bubble) {
      this.startStreamBubble(id);
      bubble = this.bubbles.get(id);
    }
    if (!bubble) return;
    bubble.pending += chunk;
    if (bubble.revealTimer) return;
    // Reveal at a readable typewriter pace instead of the provider's burst rate.
    bubble.revealTimer = this.time.addEvent({
      delay: 24,
      loop: true,
      callback: () => {
        const current = this.bubbles.get(id);
        if (!current) return;
        if (current.pending.length > 0) {
          current.full += current.pending.slice(0, 1);
          current.pending = current.pending.slice(1);
          current.shown = current.full.length;
          current.text.setText(this.displayText(current.full));
          this.layoutBubble(current);
          return;
        }
        if (current.streamDone) {
          current.revealTimer?.remove();
          current.revealTimer = undefined;
          this.showCue(current);
          current.hold = this.time.delayedCall(15000, () => this.fadeBubble(id));
        }
      },
    });
  }

  private endStreamBubble(id: string, text: string): void {
    const bubble = this.bubbles.get(id);
    if (!bubble) {
      if (text) this.showBubble(id, text);
      return;
    }
    const known = bubble.full + bubble.pending;
    if (text && text !== known) {
      if (text.startsWith(known)) bubble.pending += text.slice(known.length);
      else {
        bubble.full = text;
        bubble.pending = "";
        bubble.shown = text.length;
        bubble.text.setText(this.displayText(text));
        this.layoutBubble(bubble);
      }
    }
    bubble.streaming = false;
    bubble.streamDone = true;
    if (!bubble.revealTimer && bubble.pending.length === 0) {
      this.showCue(bubble);
      bubble.hold?.remove();
      bubble.hold = this.time.delayedCall(15000, () => this.fadeBubble(id));
    }
  }

  private layoutBubble(bubble: Bubble): void {
    const paddingX = 10;
    const paddingY = 6;
    const nameHeight = bubble.nameText.height;
    const gap = 3;
    const width = Math.min(240, Math.max(78, Math.max(bubble.nameText.width, bubble.text.width) + paddingX * 2 + 10));
    const height = nameHeight + gap + bubble.text.height + paddingY * 2;
    bubble.width = width;
    bubble.height = height;
    bubble.background.clear();
    bubble.background.fillStyle(0xefe6d2, 0.97);
    bubble.background.lineStyle(1, 0x8a7f69, 0.9);
    bubble.background.fillRoundedRect(-width / 2, -height / 2, width, height, 4);
    bubble.background.strokeRoundedRect(-width / 2, -height / 2, width, height, 4);
    bubble.background.fillStyle(0xefe6d2, 1);
    bubble.background.fillTriangle(-5, height / 2 - 1, 5, height / 2 - 1, 0, height / 2 + 7);
    bubble.nameText.setPosition(-width / 2 + paddingX, -height / 2 + paddingY);
    bubble.text.setPosition(-width / 2 + paddingX, -height / 2 + paddingY + nameHeight + gap);
    bubble.cue.setPosition(width / 2 - 13, height / 2 - 15);
  }

  private showCue(bubble: Bubble): void {
    if (bubble.thinking || bubble.cue.visible) return;
    bubble.cue.setVisible(true).setAlpha(1);
    bubble.cueTween = this.tweens.add({
      targets: bubble.cue,
      alpha: 0.2,
      duration: 520,
      yoyo: true,
      repeat: -1,
    });
  }

  private fadeOverlappingBubbles(id: string): void {
    const current = this.bubbles.get(id);
    if (!current) return;
    const currentRect = new Phaser.Geom.Rectangle(
      current.container.x - current.width / 2 - 6,
      current.container.y - current.height / 2 - 6,
      current.width + 12,
      current.height + 12,
    );
    for (const otherId of [...this.bubbles.keys()]) {
      if (otherId === id) continue;
      const other = this.bubbles.get(otherId);
      if (!other) continue;
      const otherRect = new Phaser.Geom.Rectangle(
        other.container.x - other.width / 2,
        other.container.y - other.height / 2,
        other.width,
        other.height,
      );
      if (Phaser.Geom.Rectangle.Overlaps(currentRect, otherRect)) this.fadeBubble(otherId);
    }
  }

  private destroyBubble(id: string): void {
    const bubble = this.bubbles.get(id);
    if (!bubble) return;
    bubble.timer?.remove();
    bubble.revealTimer?.remove();
    bubble.hold?.remove();
    bubble.cueTween?.stop();
    bubble.container.destroy();
    this.bubbles.delete(id);
  }

  private fadeBubble(id: string): void {
    const bubble = this.bubbles.get(id);
    if (!bubble) return;
    this.tweens.add({
      targets: bubble.container,
      alpha: 0,
      y: bubble.container.y - 6,
      duration: 350,
      onComplete: () => this.destroyBubble(id),
    });
  }

  private earshotRing: Phaser.GameObjects.Graphics | null = null;

  private emitAnchors(): void {
    const camera = this.cameras.main;
    const screen = (x: number, y: number) => ({
      x: (x - camera.worldView.x) * camera.zoom,
      y: (y - camera.worldView.y) * camera.zoom,
    });
    const npc = this.selectedId ? this.characters.get(this.selectedId) : undefined;
    const npcVisible = npc ? this.cameras.main.worldView.contains(npc.sprite.x, npc.sprite.y) : false;
    const npcTiles = npc
      ? Math.max(Math.abs(npc.sprite.x - this.player.x), Math.abs(npc.sprite.y - this.player.y)) / TILE
      : Infinity;
    bus.emit("anchors", {
      npc: npc && npcVisible ? screen(npc.sprite.x, npc.sprite.y - npc.sprite.displayHeight - 12) : null,
      npcFeet: npc && npcVisible ? screen(npc.sprite.x, npc.sprite.y + 6) : null,
      player: screen(this.player.x, this.player.y - this.player.displayHeight - 12),
      npcName: npc?.meta.name ?? null,
      npcTiles: Number.isFinite(npcTiles) ? Math.round(npcTiles * 10) / 10 : null,
      inEarshot: npcTiles <= 9,
    });

    // Soft earshot ring while a resident is selected.
    if (!this.earshotRing) {
      this.earshotRing = this.add.graphics().setDepth(850);
    }
    this.earshotRing.clear();
    if (npc) {
      this.earshotRing.setPosition(this.player.x, this.player.y);
      this.earshotRing.fillStyle(0xf4ecd8, 0.045);
      this.earshotRing.fillCircle(0, 0, 9 * TILE);
      this.earshotRing.lineStyle(1, 0xf4ecd8, 0.14);
      this.earshotRing.strokeCircle(0, 0, 9 * TILE);
    }
  }

  private emitEnvironment(): void {
    const [px, py] = this.playerTarget.tile;
    let water = Infinity;
    for (const [x, y] of this.waterTiles) {
      const distance = Math.max(Math.abs(x - px), Math.abs(y - py));
      if (distance < water) water = distance;
    }
    let forest = Infinity;
    for (const [x, y] of this.treePositions) {
      const distance = Math.max(Math.abs(x - px), Math.abs(y - py));
      if (distance < forest) forest = distance;
    }
    bus.emit("environment", {
      water: Phaser.Math.Clamp(1 - water / 10, 0, 1),
      forest: Phaser.Math.Clamp(1 - forest / 8, 0, 1),
    });
  }

  private computeDefaultZoom(): number {
    const width = this.scale.width;
    const targetWorld = width < 700 ? 500 : 860;
    const ideal = width / targetWorld;
    return Phaser.Math.Clamp(Math.round(ideal * 4) / 4, 1, 4);
  }

  private buildMist(): void {
    const anchors: Array<[number, number]> = [];
    for (let index = 0; index < this.treePositions.length; index += 37) {
      anchors.push(this.treePositions[index]!);
    }
    for (let index = 0; index < this.waterTiles.length; index += 31) {
      anchors.push(this.waterTiles[index]!);
    }
    for (const [x, y] of anchors.slice(0, 26)) {
      const sprite = this.add
        .image((x + 1) * TILE, (y + 1.4) * TILE, "mist")
        .setDepth(850)
        .setTint(0xbfd4d0)
        .setAlpha(0.05 + Math.random() * 0.05)
        .setScale(2.2 + Math.random() * 1.8);
      this.mistSprites.push({
        sprite,
        speed: 2 + Math.random() * 5,
        baseAlpha: 0.05 + Math.random() * 0.05,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private buildRain(): void {
    this.rainLayer = this.add.graphics().setDepth(8600).setScrollFactor(0).setVisible(false);
  }

  private setMist(level: number): void {
    this.mistLevel = Math.max(0, Math.min(1.4, level));
  }

  private setRain(active: boolean): void {
    if (this.rainActive === active) return;
    this.rainActive = active;
    this.rainLayer?.setVisible(active);
    if (active && this.rainDrops.length === 0) {
      for (let index = 0; index < 70; index++) {
        this.rainDrops.push({
          x: Math.random() * this.scale.width,
          y: Math.random() * this.scale.height,
          speed: 260 + Math.random() * 180,
          length: 7 + Math.random() * 8,
        });
      }
    }
  }

  private updateWeatherVisuals(delta: number, time: number): void {
    const width = this.map.widthInPixels;
    for (const mist of this.mistSprites) {
      mist.sprite.x += (mist.speed * delta) / 1000;
      if (mist.sprite.x > width + 320) mist.sprite.x = -320;
      mist.sprite.setAlpha(
        mist.baseAlpha * this.mistLevel * (0.65 + 0.35 * Math.sin(time / 4200 + mist.phase)),
      );
    }
    if (!this.rainActive || !this.rainLayer) return;
    const layer = this.rainLayer;
    layer.clear();
    layer.lineStyle(1, 0xaec4cc, 0.16);
    for (const drop of this.rainDrops) {
      drop.y += (drop.speed * delta) / 1000;
      drop.x += (drop.speed * 0.18 * delta) / 1000;
      if (drop.y > this.scale.height + 20) {
        drop.y = -20;
        drop.x = Math.random() * this.scale.width;
      }
      layer.lineBetween(drop.x, drop.y, drop.x - 3, drop.y + drop.length);
    }
  }

  private mapProperty(name: string): string | undefined {
    const properties = this.map.properties as unknown;
    if (Array.isArray(properties)) {
      const found = (properties as Array<{ name: string; value: unknown }>).find((property) => property.name === name);
      return found ? String(found.value) : undefined;
    }
    if (properties && typeof properties === "object") {
      const value = (properties as Record<string, unknown>)[name];
      return value === undefined ? undefined : String(value);
    }
    return undefined;
  }

  private buildTrees(): void {
    const layer = this.map.getObjectLayer("trees");
    if (!layer) return;
    for (const object of layer.objects) {
      const x = (object.x ?? 0) / TILE;
      const y = (object.y ?? 0) / TILE;
      const variant = Number(
        (object.properties as Array<{ name: string; value: unknown }> | undefined)?.find((p) => p.name === "variant")?.value ?? 0,
      );
      const tree = this.add
        .image((x + 1) * TILE, (y + 2) * TILE, "tree")
        .setOrigin(0.5, 1)
        .setDepth((y + 2) * TILE + 1000)
        .setFlipX(variant % 2 === 1);
      tree.setScale(0.92 + (variant % 3) * 0.06);
      this.treePositions.push([x, y]);
    }
  }

  private buildPlaceLabels(): void {
    const layer = this.map.getObjectLayer("places");
    if (!layer) return;
    for (const object of layer.objects) {
      const properties = object.properties as Array<{ name: string; value: unknown }> | undefined;
      const label = properties?.find((property) => property.name === "label")?.value;
      if (typeof label !== "string" || label === "House") continue;
      const tileX = Math.floor((object.x ?? 0) / TILE);
      const tileY = Math.floor((object.y ?? 0) / TILE);
      const text = this.add
        .text((object.x ?? 0) + TILE / 2, (object.y ?? 0) + TILE + 7, label, {
          fontFamily: "Georgia, serif",
          fontSize: "10px",
          color: "#f4ecd8",
          stroke: "#20241c",
          strokeThickness: 3,
        })
        .setOrigin(0.5, 0)
        .setDepth(900)
        .setAlpha(0)
        .setResolution(2);
      this.labels.push({ text, label, tileX, tileY });
    }
  }

  private updateLabels(): void {
    const px = this.playerTarget.tile[0];
    const py = this.playerTarget.tile[1];
    const moving = Boolean(this.playerTarget.nextTile);
    let nearest: (typeof this.labels)[number] | null = null;
    let nearestDistance = Infinity;
    for (const label of this.labels) {
      const distance = Math.max(Math.abs(label.tileX - px), Math.abs(label.tileY - py));
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = label;
      }
    }
    for (const label of this.labels) {
      const show =
        !this.selectedId &&
        !moving &&
        label === nearest &&
        nearestDistance <= 3;
      label.text.setAlpha(Phaser.Math.Linear(label.text.alpha, show ? 0.55 : 0, 0.25));
    }
  }

  // ------------------------------------------------------------ lighting

  private applyLighting(): void {
    const hour = this.clockHour;
    let color = 0xa8c4c0;
    let alpha = 0.05;
    let glow = 0;
    if (hour < 5) {
      color = 0x0a1730;
      alpha = 0.55;
      glow = 0.85;
    } else if (hour < 7.5) {
      color = 0x8fa6b8;
      alpha = 0.18;
      glow = 0.5;
    } else if (hour < 17) {
      color = 0xa8c4c0;
      alpha = 0.05;
      glow = 0;
    } else if (hour < 19.5) {
      color = 0x5f7390;
      alpha = 0.22;
      glow = 0.6;
    } else {
      color = 0x0a1730;
      alpha = 0.5;
      glow = 0.85;
    }
    this.overlay.setFillStyle(color, alpha);
    for (const glowImage of this.glows) {
      glowImage.setAlpha(glow);
      glowImage.setScale(glow > 0.7 ? 1.9 : 1.4);
    }
  }
}
