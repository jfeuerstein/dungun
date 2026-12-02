/**
 * The rotate card: the game is portrait only, and iOS ignores the manifest's orientation, so on a
 * touch screen held sideways a full-screen card asks for the phone upright and play pauses. Desktop
 * windows are often wider than tall, so the card only shows where the main pointer is coarse.
 */
import { el } from './dom';

/** Pure: whether the rotate card shows for a viewport. */
export function rotateShown(width: number, height: number, coarsePointer: boolean): boolean {
  return coarsePointer && width > height;
}

export class RotateCard {
  readonly el: HTMLElement;
  constructor() {
    this.el = el('div', 'hd-rotate');
    const card = el('div', 'hd-tag');
    card.style.fontSize = '20px';
    card.textContent = 'Turn your phone upright';
    this.el.appendChild(card);
  }
  set shown(on: boolean) {
    this.el.classList.toggle('on', on);
  }
}
