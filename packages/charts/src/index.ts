export type { MermaidSourceOptions } from './diagram-source.js'
export type { MermaidThemeColors } from './theme.js'
export { normalizeMermaidDiagramSource, prepareMermaidDiagramSource, restoreMermaidDiagramLabels } from './diagram-source.js'
export {
  normalizeMermaidDatabaseLabelPosition,
  normalizeMermaidEdgeLabelBounds,
  normalizeMermaidEdgeStyles,
  normalizeMermaidKanbanSectionColors,
  normalizeMermaidKanbanSectionTitles,
  normalizeMermaidMindmapRootLabel,
  normalizeMermaidNodeCorners,
  normalizeMermaidRasterColors,
  normalizeMermaidRasterText,
  normalizeMermaidRasterTextContrast,
  normalizeMermaidStateDiagramLabelAlignment,
  normalizeMermaidTimelineSectionColors,
} from './svg-style.js'
export { createMermaidThemeConfig, MERMAID_NEUTRAL_THEME_COLORS, resolveMermaidThemeColors } from './theme.js'
