/**
 * Lets nested elements on the canvas reach the page's Markdown. The canvas
 * provides this for each top-level block. Components read it to show their own
 * edit and delete controls, and to accept drops from the element panel. Outside
 * the canvas there is no provider, so nothing changes.
 */
import { createContext, useContext } from 'react';
import type { RawProp } from '../../../shared/analyticsBi/types';

export interface CanvasEditApi {
  /** Added to a node's line within its block to get its line in the page. */
  lineOffset: number;
  /** Line of the top-level block itself, which has its own controls. */
  rootLine: number;
  /** True while an element is being dragged over the canvas. */
  dragging: boolean;
  /** Line in the page of the nested element being moved, or null. */
  movingLine: number | null;
  onEdit: (line: number, tag: string, props: RawProp[]) => void;
  onRemove: (line: number, tag: string) => void;
  /** Starts moving a nested element, by its line and tag in the page. */
  startMove: (line: number, tag: string) => void;
  endMove: () => void;
  /** Sets the span of the Col whose opening tag is on `line`. */
  resizeColumn: (line: number, span: number) => void;
  /** Clears any outer block reorder line when a nested/section target takes over. */
  clearDropAt?: () => void;
  /**
   * Puts the dragged panel element inside the container whose opening tag is on
   * `parentLine`, before the child on `beforeLine` (null: at the end).
   */
  dropInside: (
    parentLine: number,
    parentTag: string,
    beforeLine: number | null,
  ) => void;
}

export const CanvasEditContext = createContext<CanvasEditApi | null>(null);

export function useCanvasEdit(): CanvasEditApi | null {
  return useContext(CanvasEditContext);
}

/** The container a nested element sits in. */
export interface CanvasSectionApi {
  /** Line of the container's opening tag, in the page. */
  parentLine: number;
  parentTag: string;
  /** Lines in the page of the container's component children, in order. */
  childLines: number[];
}

export const CanvasSectionContext = createContext<CanvasSectionApi | null>(
  null,
);

export function useCanvasSection(): CanvasSectionApi | null {
  return useContext(CanvasSectionContext);
}

/**
 * Containers that accept dropped elements. Row takes only Col, and Tabs and
 * Accordion take only their own parts (Tab, AccordionItem), so those two are
 * left out as containers; a Tab or AccordionItem accepts elements in its body.
 */
export const SECTION_TAGS: ReadonlySet<string> = new Set([
  'Col',
  'Grid',
  'Stack',
  'Box',
  'Tab',
  'AccordionItem',
]);
