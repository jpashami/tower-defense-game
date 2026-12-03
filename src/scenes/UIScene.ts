import Phaser from 'phaser';
import { FONT, GAME_H, MAP_W, PANEL_W, TILE } from '../config/constants';
import { SPELLS, SPELL_ORDER, type SpellKey } from '../config/spells';
import type { TargetMode, TowerDef } from '../config/towers';
import type { TrapDef } from '../config/traps';
import { Button } from '../ui/Button';
import { isTouchDevice } from '../ui/touch';
import { view } from '../ui/layout';
import type { GameScene } from './GameScene';

const X = MAP_W + 8;
const W = PANEL_W - 16;

// Panel layout (y positions). Buttons are 28 pixels tall so they are easy to hit with a finger.
const SHOP_Y = 40;
const SHOP_STEP = 32;
const SHOP_H = 30;
const INFO_Y = 204;
const INFO_H = 104;
const PREVIEW_ROWS = 6;
const BTN_H = 28;
const ROW_STEP = BTN_H + 4;
const ACTION_Y = INFO_Y + INFO_H + 4;
const SPELL_Y = ACTION_Y + 2 * ROW_STEP;
const START_Y = SPELL_Y + ROW_STEP;
const SPEED_Y = START_Y + ROW_STEP;

// The two halves of the panel, used to show it as two enlarged columns on wide screens.
const TOP_PART = { y: 0, h: SHOP_Y + 4 * SHOP_STEP + SHOP_H + 4 };
const BOTTOM_PART = { y: INFO_Y - 4, h: GAME_H - (INFO_Y - 4) };
/** Below this enlargement the normal single panel is used. */
const MIN_ZOOM = 1.1;

const TARGET_LABEL: Record<TargetMode, string> = { first: 'FIRST', strongest: 'STRONG', closest: 'CLOSE' };

/** Shop slots: five rows, or a grid of up to eight smaller cards when a version brings more. */
const SHOP_COLS_AT = 6;
const CARD_W = (W - 4) / 2;
const CARD_H = 38;
const CARD_STEP = 41;

interface ShopItem {
  key: string;
  trap: boolean;
  button: Button;
  parts: Phaser.GameObjects.Components.Alpha[];
  lock: Phaser.GameObjects.Image;
  lockText: Phaser.GameObjects.Text;
}

/** Right-hand HUD. Polls the game scene each frame and forwards button presses to it. */
export class UIScene extends Phaser.Scene {
  private gs!: GameScene;
  private livesText!: Phaser.GameObjects.Text;
  private moneyText!: Phaser.GameObjects.Text;
  private waveText!: Phaser.GameObjects.Text;
  private shop: ShopItem[] = [];
  private infoTitle!: Phaser.GameObjects.Text;
  private infoBody!: Phaser.GameObjects.Text;
  private previewIcons: Phaser.GameObjects.Image[] = [];
  private previewTexts: Phaser.GameObjects.Text[] = [];
  private upgradeBtn!: Button;
  private sellBtn!: Button;
  private targetBtn!: Button;
  private spellBtns!: Record<SpellKey, Button>;
  private startBtn!: Button;
  private speedBtn!: Button;
  private pauseBtn!: Button;
  private menuBtn!: Button;
  private leaveBtn!: Button;
  private keepBtn!: Button;
  private cancelBtn!: Button;
  private repairBtn!: Button;

  constructor() {
    super('UI');
  }

  create(): void {
    this.layoutForScreen();
    this.gs = this.scene.get('Game') as GameScene;
    this.shop = [];
    this.previewIcons = [];
    this.previewTexts = [];

    const g = this.add.graphics();
    g.fillStyle(this.gs.custom ? 0x1a1c2c : this.gs.content.theme.panel, 1).fillRect(MAP_W, 0, PANEL_W, GAME_H);
    g.fillStyle(0x333c57, 1).fillRect(MAP_W, 0, 2, GAME_H);
    g.fillStyle(0x262b3e, 1).fillRect(X, INFO_Y, W, INFO_H);
    g.lineStyle(1, 0x333c57, 1).strokeRect(X + 0.5, INFO_Y + 0.5, W - 1, INFO_H - 1);

    this.add.image(X + 6, 11, 'icon_heart').setOrigin(0.5);
    this.livesText = this.text(X + 16, 7, '');
    this.add.image(X + 78, 11, 'icon_coin').setOrigin(0.5);
    this.moneyText = this.text(X + 88, 7, '', '#ffcd75');
    this.waveText = this.text(X + 2, 24, '');
    const d = this.gs.difficulty;
    if (this.gs.custom) this.text(X + W - 2, 24, 'CUSTOM', '#73eff7').setOrigin(1, 0);
    else this.text(X + W - 2, 24, d.name.toUpperCase(), d.color).setOrigin(1, 0);

    const items = [...this.gs.towerOrder.map((key) => ({ key, trap: false })), ...this.gs.trapOrder.map((key) => ({ key, trap: true }))];
    const grid = items.length >= SHOP_COLS_AT;
    items.slice(0, 8).forEach((item, i) => {
      if (grid) this.makeShopCard(item.key, item.trap, i, X + (i % 2) * (CARD_W + 4), SHOP_Y + Math.floor(i / 2) * CARD_STEP);
      else this.makeShopItem(item.key, item.trap, i, SHOP_Y + i * SHOP_STEP);
    });

    this.infoTitle = this.text(X + 6, INFO_Y + 6, '', '#ffcd75');
    this.infoBody = this.text(X + 6, INFO_Y + 22, '', '#d0dae2').setLineSpacing(4).setWordWrapWidth(W - 12);
    for (let i = 0; i < PREVIEW_ROWS; i++) {
      const y = INFO_Y + 30 + i * 13;
      this.previewIcons.push(this.add.image(X + 14, y, 'px').setScale(0.4).setVisible(false));
      this.previewTexts.push(this.text(X + 26, y - 4, '').setVisible(false));
    }

    const half = (W - 4) / 2;
    const sellY = ACTION_Y + ROW_STEP;
    this.upgradeBtn = new Button(this, { x: X, y: ACTION_Y, w: W, h: BTN_H, label: '', variant: 'primary', onClick: () => this.gs.upgradeSelected() });
    this.sellBtn = new Button(this, { x: X, y: sellY, w: half, h: BTN_H, label: '', variant: 'danger', onClick: () => this.gs.sellSelected() });
    this.targetBtn = new Button(this, { x: X + half + 4, y: sellY, w: half, h: BTN_H, label: '', onClick: () => this.gs.cycleTargetSelected() });
    // Phones have no right-click or Esc, so placing a tower or aiming the meteor gets a button to stop.
    this.repairBtn = new Button(this, { x: X, y: ACTION_Y, w: W, h: BTN_H, label: '', variant: 'primary', onClick: () => this.gs.repairSelected() });
    this.cancelBtn = new Button(this, { x: X, y: ACTION_Y, w: W, h: BTN_H, label: 'CANCEL', variant: 'danger', onClick: () => this.gs.cancelAll() });
    // Shown after MENU: leave this game, or carry on.
    this.leaveBtn = new Button(this, {
      x: X,
      y: ACTION_Y,
      w: W,
      h: BTN_H,
      label: this.gs.custom ? 'BACK TO CREATOR' : 'LEAVE',
      variant: 'danger',
      onClick: () => this.gs.quit(),
    });
    this.keepBtn = new Button(this, { x: X, y: sellY, w: W, h: BTN_H, label: 'KEEP PLAYING', variant: 'primary', onClick: () => this.gs.keepPlaying() });

    this.spellBtns = {} as Record<SpellKey, Button>;
    SPELL_ORDER.forEach((key, i) => {
      this.spellBtns[key] = new Button(this, {
        x: X + i * (half + 4),
        y: SPELL_Y,
        w: half,
        h: BTN_H,
        label: '',
        variant: 'accent',
        onClick: () => this.gs.castSpell(key),
      });
    });

    this.startBtn = new Button(this, { x: X, y: START_Y, w: W, h: BTN_H, label: 'START WAVE', variant: 'primary', onClick: () => this.gs.startNextWave() });
    // Speed, pause and menu share the last row. Whole-pixel widths keep the button edges sharp.
    this.speedBtn = new Button(this, { x: X, y: SPEED_Y, w: 44, h: BTN_H, label: '', onClick: () => this.gs.toggleSpeed() });
    this.pauseBtn = new Button(this, { x: X + 48, y: SPEED_Y, w: 48, h: BTN_H, label: '', onClick: () => this.gs.togglePause() });
    this.menuBtn = new Button(this, { x: X + 100, y: SPEED_Y, w: W - 100, h: BTN_H, label: 'MENU', onClick: () => this.gs.askLeave() });
    if (!isTouchDevice()) this.text(X + W / 2, SPEED_Y + BTN_H + 3, 'Q METEOR  W FREEZE', '#566c86').setOrigin(0.5, 0);
  }

  /**
   * On wide screens (phones held sideways) the panel's two halves are shown side
   * by side through two zoomed cameras, making text and buttons bigger. The layout
   * itself is unchanged, so taps still land on the right buttons.
   */
  private layoutForScreen(): void {
    const onResize = () => this.scene.restart();
    this.scale.on(Phaser.Scale.Events.RESIZE, onResize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, onResize));

    const space = view.width - MAP_W;
    const zoom = Math.min((space - 12) / (2 * PANEL_W), GAME_H / BOTTOM_PART.h);
    if (zoom < MIN_ZOOM) return;
    const colW = PANEL_W * zoom;
    const gap = (space - 2 * colW) / 3;
    const centreX = MAP_W + PANEL_W / 2;
    this.cameras.main
      .setViewport(MAP_W + gap, 0, colW, TOP_PART.h * zoom)
      .setZoom(zoom)
      .centerOn(centreX, TOP_PART.y + TOP_PART.h / 2);
    this.cameras
      .add(MAP_W + 2 * gap + colW, 0, colW, BOTTOM_PART.h * zoom)
      .setZoom(zoom)
      .centerOn(centreX, BOTTOM_PART.y + BOTTOM_PART.h / 2);
  }

  update(): void {
    const gs = this.gs;
    const { money, lives } = gs.economy;

    this.livesText.setText(String(lives)).setColor(lives <= 5 ? '#ef7d57' : '#f4f4f4');
    this.moneyText.setText(String(money));
    this.waveText.setText(`WAVE ${Math.max(gs.waves.current, 1)}/${gs.waves.total}`);

    for (const item of this.shop) {
      const trap = item.trap ? gs.content.traps[item.key] : null;
      const cost = trap ? trap.cost : gs.towerDefs[item.key].cost;
      const unlocked = trap ? gs.trapCount(item.key) < trap.max : gs.isUnlocked(item.key);
      const affordable = money >= cost;
      item.button.setEnabled(unlocked && affordable && !gs.isOver).setActive(gs.placement.type === item.key);
      item.parts.forEach((p) => p.setAlpha(unlocked && affordable ? 1 : 0.4));
      item.lock.setVisible(!unlocked && !trap);
      item.lockText.setVisible(!unlocked);
    }

    this.updateInfo();

    for (const key of SPELL_ORDER) {
      const cd = gs.spellCooldown[key];
      const label = cd > 0 ? `${Math.ceil(cd)}s` : SPELLS[key].name.toUpperCase();
      this.spellBtns[key]
        .setLabel(label)
        .setEnabled(gs.spellReady(key))
        .setActive(key === 'meteor' && gs.aimingMeteor);
    }

    if (gs.phase === 'wave') this.startBtn.setLabel(`ENEMIES ${gs.enemiesAlive}`).setEnabled(false);
    else if (gs.isOver) this.startBtn.setLabel('GAME OVER').setEnabled(false);
    else if (gs.countdown > 0) this.startBtn.setLabel(`NEXT IN ${Math.ceil(gs.countdown)}s`).setEnabled(true);
    else this.startBtn.setLabel('START WAVE').setEnabled(true);

    this.speedBtn.setLabel(gs.speed === 2 ? '2X' : '1X').setActive(gs.speed === 2);
    this.pauseBtn.setLabel(gs.paused ? 'PLAY' : 'PAUSE').setActive(gs.paused && !gs.leaving);
    this.menuBtn.setEnabled(!gs.isOver).setActive(gs.leaving);
  }

  private updateInfo(): void {
    const gs = this.gs;
    const t = gs.selected;
    const paused = gs.paused && !gs.isOver;
    const leaving = paused && gs.leaving;
    this.leaveBtn.setVisible(leaving);
    this.keepBtn.setVisible(leaving);
    this.cancelBtn.setVisible(!paused && gs.isChoosing && !gs.isOver);
    this.showPreview(false);
    this.upgradeBtn.setVisible(false);
    this.sellBtn.setVisible(false);
    this.targetBtn.setVisible(false);
    this.repairBtn.setVisible(false);

    if (leaving) {
      this.infoTitle.setText('LEAVE?');
      this.infoBody.setText(gs.custom ? 'Go back to the\nCreator to\nchange your\nlevel?' : 'Leave this\ngame for the\ntitle screen?\n\nThis game will\nnot be saved.');
      return;
    }
    if (paused) {
      this.infoTitle.setText('PAUSED');
      this.infoBody.setText('Press PLAY to\ncarry on.\n\nMENU leaves\nthis game.');
      return;
    }
    if (gs.aimingMeteor) {
      this.infoTitle.setText('METEOR');
      this.infoBody.setText(
        gs.touchMode
          ? 'Tap the map to\naim, then tap\ninside the\ncircle to drop\nit.'
          : 'Click the map\nto drop it.\n\nRight-click or\nESC to cancel.',
      );
      return;
    }
    if (t) {
      const next = t.isMaxLevel ? null : t.level + 1;
      this.infoTitle.setText(`${t.def.name.toUpperCase()} LV${t.level + 1}`);
      this.infoBody.setText(t.broken ? 'BROKEN!\n\nEnemies wrecked\nit. Repair it\nto shoot again.' : statLines(t.def, t.level, next));
      const cost = t.upgradeCost;
      if (t.broken) {
        this.repairBtn.setVisible(true).setLabel(`REPAIR ${t.repairCost}`).setEnabled(gs.economy.canAfford(t.repairCost));
      } else {
        this.upgradeBtn
          .setVisible(true)
          .setLabel(cost === null ? 'MAX LEVEL' : `UPGRADE ${cost}`)
          .setEnabled(cost !== null && gs.economy.canAfford(cost));
      }
      this.sellBtn.setVisible(true).setLabel(`SELL ${t.sellValue}`);
      this.targetBtn.setVisible(true).setLabel(TARGET_LABEL[t.targetMode]);
      return;
    }
    const trap = gs.selectedTrap;
    if (trap) {
      this.infoTitle.setText(trap.def.name.toUpperCase());
      this.infoBody.setText(trapLines(trap.def, trap.armed, trap.usesLeft));
      if (trap.def.kind === 'bomb' && !trap.armed) {
        this.repairBtn.setVisible(true).setLabel(`REARM ${trap.def.rearm}`).setEnabled(gs.economy.canAfford(trap.def.rearm));
      }
      this.sellBtn.setVisible(true).setLabel(`SELL ${trap.sellValue}`);
      return;
    }
    const placing = gs.placement.type;
    if (placing && gs.placement.isTrap) {
      const def = gs.content.traps[placing];
      this.infoTitle.setText(def.name.toUpperCase());
      const hint = gs.touchMode ? (gs.placement.hover ? 'Tap the same\nsquare again\nto lay it.' : 'Tap a road\nsquare.') : 'Click a road\nsquare.';
      this.infoBody.setText(`${trapLines(def, true, def.uses)}\n\n${hint}`);
      return;
    }
    if (placing) {
      const def = gs.towerDefs[placing];
      this.infoTitle.setText(def.name.toUpperCase());
      const s0 = def.levels[0];
      const stats = `DMG ${s0.damage} RNG ${(s0.range / TILE).toFixed(1)}`;
      // On touch the first tap only previews, so say how to build.
      const hint = gs.touchMode ? (gs.placement.hover ? 'Tap the same\ntile again to\nbuild it.' : 'Tap a grass\ntile to see\nwhere it goes.') : '';
      this.infoBody.setText(hint ? `${stats}\n\n${hint}` : `${def.description}\n\n${stats}`);
      return;
    }
    // Before the first wave, teach the basics step by step.
    if (gs.phase === 'build' && gs.waves.current === 0) {
      const tap = gs.touchMode ? 'Tap' : 'Click';
      this.infoTitle.setText('HOW TO PLAY');
      this.infoBody.setText(
        gs.towerCount === 0
          ? `1. ${tap} a tower
in the shop.

2. ${tap} the
grass next to
the road to
build it.`
          : `Great! Build
more, or ${tap.toLowerCase()}
START WAVE.

Towers shoot
monsters on
the road.
${tap} a tower
to upgrade.`,
      );
      return;
    }
    const preview = gs.nextWavePreview();
    if (!preview) {
      this.infoTitle.setText('FINAL WAVE!');
      this.infoBody.setText('Hold on!');
      return;
    }
    this.infoTitle.setText(`${gs.phase === 'wave' ? 'NEXT' : 'COMING'}: WAVE ${preview.wave}`);
    this.infoBody.setText('');
    this.showPreview(true, preview.items);
  }

  /** One row per enemy type in the coming wave: icon, count and name. */
  private showPreview(show: boolean, items: { enemy: string; count: number }[] = []): void {
    for (let i = 0; i < PREVIEW_ROWS; i++) {
      const item = show ? items[i] : undefined;
      const icon = this.previewIcons[i];
      const text = this.previewTexts[i];
      icon.setVisible(!!item);
      text.setVisible(!!item);
      if (!item) continue;
      const def = this.gs.content.enemies[item.enemy];
      if (!def) continue;
      icon.setTexture(`${def.texture}_0`).setScale(0.45);
      if (def.tint !== undefined) icon.setTint(def.tint);
      else icon.clearTint();
      text.setText(`${String(item.count).padStart(2)} ${def.name.toUpperCase()}`).setColor(def.boss ? '#ef7d57' : '#d0dae2');
    }
  }

  /** The picture for a shop slot: a tower's base and head, or a trap. */
  private itemArt(key: string, trap: boolean, x: number, y: number, scale: number): Phaser.GameObjects.Image[] {
    if (trap) {
      const def = this.gs.content.traps[key];
      const img = this.add.image(x, y, def.texture).setScale(scale);
      if (def.tint !== undefined) img.setTint(def.tint);
      return [img];
    }
    const def = this.gs.towerDefs[key];
    const base = this.add.image(x, y, def.baseTexture).setScale(scale);
    const head = this.add.image(x, y, def.headTexture).setScale(scale).setRotation(def.rotates ? -Math.PI / 4 : 0);
    if (def.tint !== undefined) [base, head].forEach((i) => i.setTint(def.tint!));
    return [base, head];
  }

  private pick(key: string, trap: boolean): void {
    if (trap) this.gs.beginTrap(key);
    else this.gs.beginPlacement(key);
  }

  private makeShopItem(key: string, trap: boolean, index: number, y: number): void {
    const def: TowerDef | TrapDef = trap ? this.gs.content.traps[key] : this.gs.towerDefs[key];
    const button = new Button(this, { x: X, y, w: W, h: SHOP_H, onClick: () => this.pick(key, trap) });
    const cy = y + SHOP_H / 2;
    const art = this.itemArt(key, trap, X + 16, cy, 0.8);
    const name = this.text(X + 34, y + 5, def.name.toUpperCase());
    const coin = this.add.image(X + 38, y + 21, 'icon_coin').setScale(0.75);
    const cost = this.text(X + 46, y + 17, String(def.cost), '#ffcd75');
    const hotkey = this.text(X + W - 10, y + 4, String(index + 1), '#566c86');
    const lock = this.add.image(X + W - 34, y + 21, 'icon_lock').setVisible(false);
    const lockLabel = trap ? `MAX ${(def as TrapDef).max}` : `W${(def as TowerDef).unlockWave ?? ''}`;
    const lockText = this.text(X + W - (trap ? 44 : 24), y + 17, lockLabel, '#94b0c2').setVisible(false);
    this.shop.push({ key, trap, button, parts: [...art, name, coin, cost, hotkey], lock, lockText });
  }

  /** A smaller two-column card, used when the shop has six or more things. */
  private makeShopCard(key: string, trap: boolean, index: number, x: number, y: number): void {
    const def: TowerDef | TrapDef = trap ? this.gs.content.traps[key] : this.gs.towerDefs[key];
    const button = new Button(this, { x, y, w: CARD_W, h: CARD_H, onClick: () => this.pick(key, trap) });
    const art = this.itemArt(key, trap, x + 14, y + 14, 0.65);
    const name = this.text(x + 4, y + 27, def.name.toUpperCase().slice(0, 8));
    const coin = this.add.image(x + 32, y + 9, 'icon_coin').setScale(0.6);
    const cost = this.text(x + 38, y + 5, String(def.cost), '#ffcd75');
    const hotkey = this.text(x + CARD_W - 9, y + 16, String(index + 1), '#566c86');
    const lock = this.add.image(x + 34, y + 20, 'icon_lock').setScale(0.75).setVisible(false);
    const lockLabel = trap ? 'MAX' : `W${(def as TowerDef).unlockWave ?? ''}`;
    const lockText = this.text(x + 42, y + 16, lockLabel, '#94b0c2').setVisible(false);
    this.shop.push({ key, trap, button, parts: [...art, name, coin, cost, hotkey], lock, lockText });
  }

  private text(x: number, y: number, str: string, color = '#f4f4f4'): Phaser.GameObjects.Text {
    return this.add.text(x, y, str, { fontFamily: FONT, fontSize: '8px', color });
  }
}

/** What a trap does, for the info box. */
function trapLines(def: TrapDef, armed: boolean, usesLeft: number): string {
  if (def.kind === 'bomb') return `${armed ? 'READY' : 'USED UP'}\nDMG  ${def.damage}\nAREA ${(def.radius / TILE).toFixed(1)}`;
  if (def.kind === 'spikes') return `DMG  ${def.damage}\nLEFT ${usesLeft}`;
  return `SLOW ${Math.round((1 - def.slow) * 100)}%`;
}

/** Stat block for a tower level, with "> next" values when an upgrade exists. */
function statLines(def: TowerDef, level: number, next: number | null): string {
  const s = def.levels[level];
  const n = next === null ? null : def.levels[next];
  const fmt = (label: string, a: string, b?: string) => `${label.padEnd(5)}${a}${b && b !== a ? `>${b}` : ''}`;
  const lines = [
    fmt('DMG', String(s.damage), n ? String(n.damage) : undefined),
    fmt('RNG', (s.range / TILE).toFixed(1), n ? (n.range / TILE).toFixed(1) : undefined),
    fmt('RATE', (1 / s.cooldown).toFixed(1), n ? (1 / n.cooldown).toFixed(1) : undefined),
  ];
  if (s.splash > 0 || (n && n.splash > 0)) {
    lines.push(fmt('AREA', (s.splash / TILE).toFixed(1), n ? (n.splash / TILE).toFixed(1) : undefined));
  }
  if (s.slow) {
    const pct = (f: number) => `${Math.round((1 - f) * 100)}%`;
    lines.push(fmt('SLOW', pct(s.slow.factor), n?.slow ? pct(n.slow.factor) : undefined));
  }
  if (s.chain) lines.push(fmt('JUMP', String(s.chain.count), n?.chain ? String(n.chain.count) : undefined));
  const tags = [def.hitsAir ? 'AIR' : 'GROUND', def.pierce ? 'PIERCE' : '', def.reveal ? 'SEES' : ''].filter(Boolean).join(' ');
  lines.push(tags);
  return lines.join('\n');
}
