import type { HdTestState } from '../../../src/app/testHook';

export type Step =
  | { do: 'down'; x: number; y: number }
  | { do: 'move'; x: number; y: number }
  | { do: 'up' }
  | { do: 'flick'; x?: number; y?: number; dx: number; dy: number }
  | { do: 'tap'; sel: string }
  | { do: 'waitFor'; label: string; test: (state: HdTestState) => boolean; max: number }
  | { do: 'wait'; ticks: number }
  | { do: 'shot'; name: string }
  | { do: 'expect'; label: string; test: (state: HdTestState, history: HdTestState[]) => boolean };

export interface Route {
  name: string;
  params?: string;
  steps: Step[];
}

export const VIEW_W: number;
export const VIEW_H: number;
export const MAX_SLICE_TICKS: number;
export const FLICK_PX: number;
export const FLICK_MOVES: number;
export function validateRoute(route: unknown): string[];
export function routeQuery(route: Pick<Route, 'params'>): string;
export function waitSlices(ticks: number): number[];
