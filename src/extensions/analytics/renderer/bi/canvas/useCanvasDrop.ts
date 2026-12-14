/**
 * Drop handling shared by nested elements and the bodies of sections. Works out
 * where a dragged element from the panel would land at the pointer: before or
 * after a child of a section, or inside a section. Outside the canvas, or while
 * nothing is being dragged, it does nothing.
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { ComponentNode } from '../engine';
import {
  type CanvasSectionApi,
  SECTION_TAGS,
  useCanvasEdit,
  useCanvasSection,
} from './CanvasEditContext';

export type DropZone = 'before' | 'after' | 'inside';

interface Drop {
  zone: DropZone;
  parentLine: number;
  parentTag: string;
  beforeLine: number | null;
}

export function useCanvasDrop(node: ComponentNode) {
  const edit = useCanvasEdit();
  const section = useCanvasSection();
  const [zone, setZone] = useState<DropZone | null>(null);
  const dragging = edit?.dragging ?? false;

  useEffect(() => {
    if (!dragging) setZone(null);
  }, [dragging]);

  const lineOffset = edit?.lineOffset ?? 0;
  const line = node.line + lineOffset;
  const isSection = SECTION_TAGS.has(node.tag);

  const sectionValue = useMemo<CanvasSectionApi>(
    () => ({
      parentLine: line,
      parentTag: node.tag,
      childLines: node.children.flatMap((child) =>
        child.type === 'component' ? [child.line + lineOffset] : [],
      ),
    }),
    [line, lineOffset, node.tag, node.children],
  );

  /** Where a drop at the pointer's position would go, or null for none. */
  const locate = (e: React.DragEvent): Drop | null => {
    if (edit?.movingLine === line) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    const share = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
    if (section && SECTION_TAGS.has(section.parentTag)) {
      const index = section.childLines.indexOf(line);
      // Sections keep their middle for dropping inside; other children split in half.
      if (index >= 0 && (!isSection || share < 0.25 || share > 0.75)) {
        if (share < 0.5) {
          return {
            zone: 'before',
            parentLine: section.parentLine,
            parentTag: section.parentTag,
            beforeLine: line,
          };
        }
        return {
          zone: 'after',
          parentLine: section.parentLine,
          parentTag: section.parentTag,
          beforeLine: section.childLines[index + 1] ?? null,
        };
      }
    }
    if (isSection) {
      // Top-level sections (Grid, Stack, Box) keep their outer edges free so
      // blocks can still be dropped above or below them.
      if (
        edit &&
        line === edit.rootLine &&
        rect.height > 0 &&
        (share < 0.15 || share > 0.85)
      ) {
        return null;
      }
      return {
        zone: 'inside',
        parentLine: line,
        parentTag: node.tag,
        beforeLine: null,
      };
    }
    return null;
  };

  const handlers = {
    onDragOver: (e: React.DragEvent) => {
      if (!dragging) return;
      const drop = locate(e);
      if (!drop) {
        setZone(null);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      edit?.clearDropAt?.();
      setZone(drop.zone);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setZone(null);
      }
    },
    onDrop: (e: React.DragEvent) => {
      if (!edit || !dragging) return;
      const drop = locate(e);
      setZone(null);
      if (!drop) return;
      e.preventDefault();
      e.stopPropagation();
      edit.dropInside(drop.parentLine, drop.parentTag, drop.beforeLine);
    },
  };

  return { edit, line, section, sectionValue, zone, handlers };
}
