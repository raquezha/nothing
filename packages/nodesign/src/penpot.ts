import type { ProviderStatus } from "./types.js";
import type { FigmaExtractSpec } from "./figma/types.js";

export interface PenpotTokenSummary {
  rawCount?: number;
  resolvedCount?: number;
  missingStringTokens?: string[];
  alphaMismatches?: Array<{
    name: string;
    raw: string;
    resolved: string;
  }>;
}

export interface PenpotSnapshot {
  schemaVersion?: string;
  fileId: string;
  pageId?: string;
  boardId: string;
  revn?: number;
  name?: string;
  renderedImage?: string;
  extract: FigmaExtractSpec;
  tokens?: PenpotTokenSummary;
  warnings?: string[];
}

export interface PenpotResolutionResult {
  status: ProviderStatus;
  normalizedStatus: ProviderStatus;
  url: string;
  fileId?: string;
  pageId?: string;
  boardId?: string;
  revn?: number;
  name?: string;
  extract?: FigmaExtractSpec;
  renderedImage?: string;
  warnings?: string[];
  errorDescription?: string;
  note?: string;
}

export interface ParsedPenpotUrl {
  isPenpot: boolean;
  isSnapshotPath?: boolean;
  fileId?: string;
  pageId?: string;
  boardId?: string;
}

export function parsePenpotUrl(rawUrl: string): ParsedPenpotUrl {
  const trimmed = rawUrl.trim();
  if (
    trimmed.endsWith(".penpot-snapshot.json") ||
    trimmed.endsWith(".penpot.json")
  ) {
    return { isPenpot: true, isSnapshotPath: true };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { isPenpot: false };
  }

  const hash = parsed.hash || "";
  const hashParts = hash.split("?");
  const hashPath = hashParts[0] || "";
  const hashParams = new URLSearchParams(hashParts[1] || "");
  const searchParams = parsed.searchParams;

  const getParam = (keys: string[]): string | undefined => {
    for (const k of keys) {
      const v = searchParams.get(k) || hashParams.get(k);
      if (v) return v;
    }
    return undefined;
  };

  const workspaceMatch = hashPath.match(
    /^#\/(?:workspace|view)\/([^/?#]+)(?:\/([^/?#]+))?/
  );
  const isPenpotHost = parsed.hostname === "design.penpot.app";
  const hasPenpotRoute = Boolean(workspaceMatch);
  const paramFileId = getParam(["file-id", "fileId"]);
  const paramBoardId = getParam(["board-id", "boardId"]);
  const paramPageId = getParam(["page-id", "pageId"]);

  if (!isPenpotHost && !hasPenpotRoute && !(paramFileId && paramBoardId)) {
    return { isPenpot: false };
  }

  let fileId = paramFileId;
  if (!fileId && workspaceMatch) {
    // #/workspace/<projectId>/<fileId> or #/view/<fileId>
    fileId = hashPath.startsWith("#/view/")
      ? workspaceMatch[1]
      : workspaceMatch[2];
  }

  return {
    isPenpot: true,
    fileId,
    pageId: paramPageId,
    boardId: paramBoardId,
  };
}

export function validatePenpotSnapshot(
  data: unknown
): { valid: true; snapshot: PenpotSnapshot } | { valid: false; error: string } {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { valid: false, error: "Penpot snapshot must be a JSON object." };
  }

  const obj = data as Record<string, unknown>;
  if (typeof obj.fileId !== "string" || !obj.fileId.trim()) {
    return { valid: false, error: "Penpot snapshot missing required fileId." };
  }
  if (typeof obj.boardId !== "string" || !obj.boardId.trim()) {
    return { valid: false, error: "Penpot snapshot missing required boardId." };
  }

  const extract = obj.extract as Record<string, unknown> | undefined;
  if (!extract || typeof extract !== "object" || Array.isArray(extract)) {
    return { valid: false, error: "Penpot snapshot missing extract object." };
  }
  if (
    !Array.isArray(extract.colors) ||
    !Array.isArray(extract.typography) ||
    !extract.layout ||
    typeof extract.layout !== "object" ||
    !Array.isArray(extract.hierarchy)
  ) {
    return {
      valid: false,
      error:
        "Penpot snapshot extract must include colors, typography, layout, and hierarchy.",
    };
  }

  return { valid: true, snapshot: data as PenpotSnapshot };
}

export function buildPenpotCaptureScript(
  boardId: string,
  options: { renderedImage?: string } = {}
): string {
  const id = boardId.trim();
  if (!id) {
    throw new Error("boardId is required for Penpot capture.");
  }
  const renderedImage = options.renderedImage
    ? JSON.stringify(options.renderedImage)
    : "undefined";

  return `(() => {
  const boardId = ${JSON.stringify(id)};
  const board = penpotUtils.findShapeById(boardId);
  if (!board) {
    throw new Error("NODE_NOT_FOUND: Penpot board " + boardId + " not found in active file.");
  }
  const colorsMap = new Map();
  const typography = [];
  const addColor = (hex, opacity) => {
    if (!hex) return;
    const key = String(hex).toUpperCase() + ":" + (opacity ?? 1);
    if (!colorsMap.has(key)) {
      colorsMap.set(key, opacity !== undefined && opacity !== 1 ? { hex: String(hex).toUpperCase(), opacity } : { hex: String(hex).toUpperCase() });
    }
  };
  const walk = (shape) => {
    const fills = Array.isArray(shape.fills) ? shape.fills : [];
    const primaryFill = fills.find((f) => f && f.fillColor);
    if (primaryFill) addColor(primaryFill.fillColor, primaryFill.fillOpacity);
    const layout = {
      width: shape.width,
      height: shape.height,
      x: shape.x,
      y: shape.y,
    };
    if (shape.flex) {
      layout.direction = shape.flex.dir;
      layout.gap = shape.flex.dir && shape.flex.dir.startsWith("row") ? shape.flex.columnGap : shape.flex.rowGap;
      layout.padding = {
        top: shape.flex.topPadding,
        right: shape.flex.rightPadding,
        bottom: shape.flex.bottomPadding,
        left: shape.flex.leftPadding,
      };
    }
    const node = {
      name: shape.name || "shape",
      type: shape.type,
      layout,
    };
    if (primaryFill) node.color = String(primaryFill.fillColor).toUpperCase();
    if (shape.type === "text") {
      node.text = shape.characters;
      node.font = {
        fontFamily: shape.fontFamily,
        fontSize: shape.fontSize,
        fontWeight: shape.fontWeight,
      };
      typography.push({
        text: shape.characters,
        fontFamily: shape.fontFamily,
        fontWeight: shape.fontWeight,
        fontSize: shape.fontSize,
        lineHeight: shape.lineHeight,
        color: node.color,
      });
    }
    if (Array.isArray(shape.children) && shape.children.length > 0) {
      node.children = shape.children.map(walk);
    }
    return node;
  };
  const rootNode = walk(board);
  const alphaMismatches = [];
  let rawCount = 0;
  let resolvedCount = 0;
  const sets = penpot.library?.local?.tokens?.sets || [];
  for (const set of sets) {
    for (const tok of set.tokens || []) {
      rawCount++;
      if (tok.resolvedValue !== undefined) resolvedCount++;
      if (tok.type === "color" && typeof tok.value === "string" && typeof tok.resolvedValue === "string") {
        const hasAlpha = tok.value.includes("rgba") || /^#[0-9a-fA-F]{8}$/.test(tok.value.trim());
        const resolvedOpaque = /^#[0-9a-fA-F]{6}$/.test(tok.resolvedValue.trim());
        if (hasAlpha && resolvedOpaque) {
          alphaMismatches.push({ name: tok.name, raw: tok.value, resolved: tok.resolvedValue });
        }
      }
    }
  }
  const warnings = [];
  if (alphaMismatches.length > 0) {
    warnings.push(alphaMismatches.length + " color token(s) have alpha in raw value omitted from resolvedValue.");
  }
  return {
    schemaVersion: "1.0",
    fileId: penpot.currentFile.id,
    pageId: penpot.currentPage.id,
    boardId: board.id,
    revn: penpot.currentFile.revn,
    name: board.name,
    renderedImage: ${renderedImage},
    extract: {
      colors: Array.from(colorsMap.values()),
      typography,
      layout: rootNode.layout,
      hierarchy: [rootNode],
    },
    tokens: { rawCount, resolvedCount, alphaMismatches },
    warnings,
  };
})()`;
}
