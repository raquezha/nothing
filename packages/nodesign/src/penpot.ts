import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ProviderStatus, UiPropertyInput } from "./types.js";
import type { FigmaExtractSpec } from "./figma/types.js";

export interface PenpotTokenItem {
  name: string;
  type: string;
  value: string;
  resolvedValue?: string;
  setName?: string;
}

export interface PenpotTokenSummary {
  rawCount?: number;
  resolvedCount?: number;
  missingStringTokens?: string[];
  alphaMismatches?: Array<{
    name: string;
    raw: string;
    resolved: string;
  }>;
  catalog?: PenpotTokenItem[];
}

export interface PenpotSnapshot {
  schemaVersion?: string;
  fileId: string;
  pageId?: string;
  boardId: string;
  revn?: number;
  capturedAt?: string;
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
  revn?: number;
  hasInvalidRevn?: boolean;
  rawRevn?: string;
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
      if (searchParams.has(k)) return searchParams.get(k) ?? "";
      if (hashParams.has(k)) return hashParams.get(k) ?? "";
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
  const paramRevnStr = getParam(["revn", "rev", "version"]);
  const hasInvalidRevn =
    paramRevnStr !== undefined && !/^\d+$/.test(paramRevnStr);
  const paramRevn =
    paramRevnStr && /^\d+$/.test(paramRevnStr)
      ? parseInt(paramRevnStr, 10)
      : undefined;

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
    revn: paramRevn,
    hasInvalidRevn,
    rawRevn: paramRevnStr,
  };
}

function validateLayoutSpec(
  layout: unknown,
  contextName: string
): { valid: boolean; error?: string } {
  if (!layout || typeof layout !== "object" || Array.isArray(layout)) {
    return {
      valid: false,
      error: `Penpot snapshot ${contextName} has invalid layout object.`,
    };
  }
  const l = layout as Record<string, unknown>;
  if (l.direction !== undefined && typeof l.direction !== "string") {
    return {
      valid: false,
      error: `Penpot snapshot ${contextName} layout.direction must be a string.`,
    };
  }
  if (l.reverse !== undefined && typeof l.reverse !== "boolean") {
    return {
      valid: false,
      error: `Penpot snapshot ${contextName} layout.reverse must be a boolean.`,
    };
  }
  for (const prop of ["width", "height", "x", "y", "gap"]) {
    if (l[prop] !== undefined && typeof l[prop] !== "number") {
      return {
        valid: false,
        error: `Penpot snapshot ${contextName} layout.${prop} must be a number.`,
      };
    }
  }
  if (l.padding !== undefined) {
    if (!l.padding || typeof l.padding !== "object" || Array.isArray(l.padding)) {
      return {
        valid: false,
        error: `Penpot snapshot ${contextName} layout.padding must be an object.`,
      };
    }
    const p = l.padding as Record<string, unknown>;
    for (const side of ["top", "right", "bottom", "left"]) {
      if (p[side] !== undefined && typeof p[side] !== "number") {
        return {
          valid: false,
          error: `Penpot snapshot ${contextName} layout.padding.${side} must be a number.`,
        };
      }
    }
  }
  return { valid: true };
}

function validateHierarchyNodes(nodes: unknown[]): { valid: boolean; error?: string } {
  for (const node of nodes) {
    if (!node || typeof node !== "object" || Array.isArray(node)) {
      return {
        valid: false,
        error: "Penpot snapshot extract.hierarchy contains invalid or null node entries.",
      };
    }
    const n = node as Record<string, unknown>;
    if (typeof n.name !== "string" || !n.name.trim()) {
      return {
        valid: false,
        error: "Penpot snapshot node missing or invalid string name.",
      };
    }
    if (n.color !== undefined && typeof n.color !== "string") {
      return {
        valid: false,
        error: `Penpot snapshot node '${n.name}' has invalid non-string color.`,
      };
    }
    if (n.text !== undefined && typeof n.text !== "string") {
      return {
        valid: false,
        error: `Penpot snapshot node '${n.name}' has invalid non-string text.`,
      };
    }
    if (n.type !== undefined && typeof n.type !== "string") {
      return {
        valid: false,
        error: `Penpot snapshot node '${n.name}' has invalid non-string type.`,
      };
    }
    if (n.opacity !== undefined && typeof n.opacity !== "number") {
      return {
        valid: false,
        error: `Penpot snapshot node '${n.name}' has invalid non-numeric opacity.`,
      };
    }
    if (n.layout !== undefined) {
      const nodeLayoutRes = validateLayoutSpec(n.layout, `node '${n.name}'`);
      if (!nodeLayoutRes.valid) return nodeLayoutRes;
    }
    if (n.font !== undefined) {
      if (!n.font || typeof n.font !== "object" || Array.isArray(n.font)) {
        return {
          valid: false,
          error: `Penpot snapshot node '${n.name}' has invalid font object.`,
        };
      }
      const fo = n.font as Record<string, unknown>;
      if (fo.fontFamily !== undefined && typeof fo.fontFamily !== "string") {
        return {
          valid: false,
          error: `Penpot snapshot node '${n.name}' font.fontFamily must be a string.`,
        };
      }
      if (fo.fontSize !== undefined && typeof fo.fontSize !== "number") {
        return {
          valid: false,
          error: `Penpot snapshot node '${n.name}' font.fontSize must be a number.`,
        };
      }
      if (
        fo.fontWeight !== undefined &&
        typeof fo.fontWeight !== "number" &&
        typeof fo.fontWeight !== "string"
      ) {
        return {
          valid: false,
          error: `Penpot snapshot node '${n.name}' font.fontWeight must be a number or string.`,
        };
      }
      if (fo.lineHeight !== undefined && typeof fo.lineHeight !== "number") {
        return {
          valid: false,
          error: `Penpot snapshot node '${n.name}' font.lineHeight must be a number.`,
        };
      }
    }
    if (n.children !== undefined) {
      if (!Array.isArray(n.children)) {
        return {
          valid: false,
          error: "Penpot snapshot node children must be an array.",
        };
      }
      const childRes = validateHierarchyNodes(n.children);
      if (!childRes.valid) return childRes;
    }
  }
  return { valid: true };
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

  const rootLayoutRes = validateLayoutSpec(extract.layout, "extract.layout");
  if (!rootLayoutRes.valid) {
    return { valid: false, error: rootLayoutRes.error! };
  }

  if (extract.hierarchy.length === 0) {
    return {
      valid: false,
      error: "Penpot snapshot extract.hierarchy must contain at least one root node.",
    };
  }

  const hierarchyRes = validateHierarchyNodes(extract.hierarchy);
  if (!hierarchyRes.valid) {
    return { valid: false, error: hierarchyRes.error! };
  }

  for (const c of extract.colors) {
    if (!c) {
      return {
        valid: false,
        error: "Penpot snapshot extract.colors contains null or empty color entries.",
      };
    }
    if (typeof c === "string") {
      if (!c.trim()) {
        return {
          valid: false,
          error: "Penpot snapshot extract.colors contains empty color string.",
        };
      }
    } else if (typeof c === "object" && !Array.isArray(c)) {
      const co = c as Record<string, unknown>;
      if (typeof co.hex !== "string" || !co.hex.trim()) {
        return {
          valid: false,
          error: "Penpot snapshot extract.colors object missing required string 'hex'.",
        };
      }
    } else {
      return {
        valid: false,
        error: "Penpot snapshot extract.colors contains invalid color entry.",
      };
    }
  }

  for (const t of extract.typography) {
    if (!t || typeof t !== "object" || Array.isArray(t)) {
      return {
        valid: false,
        error: "Penpot snapshot extract.typography contains invalid typography entries.",
      };
    }
    const to = t as Record<string, unknown>;
    if (to.fontSize !== undefined && typeof to.fontSize !== "number") {
      return {
        valid: false,
        error: "Penpot snapshot extract.typography fontSize must be a number.",
      };
    }
    if (to.color !== undefined && typeof to.color !== "string") {
      return {
        valid: false,
        error: "Penpot snapshot extract.typography color must be a string.",
      };
    }
    if (
      to.fontWeight !== undefined &&
      typeof to.fontWeight !== "number" &&
      typeof to.fontWeight !== "string"
    ) {
      return {
        valid: false,
        error: "Penpot snapshot extract.typography fontWeight must be a number or string.",
      };
    }
    if (to.fontFamily !== undefined && typeof to.fontFamily !== "string") {
      return {
        valid: false,
        error: "Penpot snapshot extract.typography fontFamily must be a string.",
      };
    }
    if (to.text !== undefined && typeof to.text !== "string") {
      return {
        valid: false,
        error: "Penpot snapshot extract.typography text must be a string.",
      };
    }
    if (to.lineHeight !== undefined && typeof to.lineHeight !== "number") {
      return {
        valid: false,
        error: "Penpot snapshot extract.typography lineHeight must be a number.",
      };
    }
  }

  if (obj.warnings !== undefined && (!Array.isArray(obj.warnings) || obj.warnings.some((w) => typeof w !== "string"))) {
    return {
      valid: false,
      error: "Penpot snapshot warnings must be an array of strings.",
    };
  }

  if (obj.tokens !== undefined) {
    if (!obj.tokens || typeof obj.tokens !== "object" || Array.isArray(obj.tokens)) {
      return {
        valid: false,
        error: "Penpot snapshot tokens must be an object.",
      };
    }
    const tok = obj.tokens as Record<string, unknown>;
    if (tok.alphaMismatches !== undefined && !Array.isArray(tok.alphaMismatches)) {
      return {
        valid: false,
        error: "Penpot snapshot tokens.alphaMismatches must be an array.",
      };
    }
    if (tok.missingStringTokens !== undefined && !Array.isArray(tok.missingStringTokens)) {
      return {
        valid: false,
        error: "Penpot snapshot tokens.missingStringTokens must be an array.",
      };
    }
    if (tok.catalog !== undefined && !Array.isArray(tok.catalog)) {
      return {
        valid: false,
        error: "Penpot snapshot tokens.catalog must be an array.",
      };
    }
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

  return `return (() => {
  const toNum = (val) => {
    if (val === undefined || val === null || val === "") return undefined;
    if (typeof val === "number") return Number.isFinite(val) ? val : undefined;
    if (typeof val === "string") {
      const n = Number(val);
      return Number.isFinite(n) ? n : undefined;
    }
    return undefined;
  };
  const boardId = ${JSON.stringify(id)};
  const board = penpotUtils.findShapeById(boardId);
  if (!board) {
    throw new Error("NODE_NOT_FOUND: Penpot board " + boardId + " not found in active file.");
  }
  if (board.type !== "board") {
    throw new Error("INVALID_NODE_TYPE: Shape " + boardId + " has type '" + board.type + "', expected 'board'.");
  }
  let owningPageId = board.pageId;
  if (!owningPageId && penpot.currentPage && typeof penpot.currentPage.findShapeById === "function" && penpot.currentPage.findShapeById(boardId)) {
    owningPageId = penpot.currentPage.id;
  }
  if (!owningPageId && typeof penpotUtils.getPages === "function") {
    try {
      const allPages = penpotUtils.getPages() || [];
      for (const pg of allPages) {
        const pObj = typeof penpotUtils.getPageById === "function" ? penpotUtils.getPageById(pg.id) : null;
        if (pObj && (typeof pObj.findShapeById === "function" ? pObj.findShapeById(boardId) : typeof pObj.getShapeById === "function" ? pObj.getShapeById(boardId) : null)) {
          owningPageId = pg.id;
          break;
        }
      }
    } catch {}
  }
  const colorsMap = new Map();
  const typography = [];
  const addColor = (hex, opacity) => {
    if (!hex) return;
    const cleanHex = String(hex).toUpperCase();
    if (opacity !== undefined && opacity !== 1) {
      const a = Math.round(opacity * 255).toString(16).padStart(2, "0").toUpperCase();
      const hex8 = cleanHex.startsWith("#") && cleanHex.length === 7 ? cleanHex + a : cleanHex;
      const key = hex8 + ":" + opacity;
      if (!colorsMap.has(key)) {
        colorsMap.set(key, { hex: hex8, opacity });
      }
    } else {
      if (!colorsMap.has(cleanHex)) {
        colorsMap.set(cleanHex, { hex: cleanHex });
      }
    }
  };
  const walk = (shape) => {
    const fills = Array.isArray(shape.fills) ? shape.fills : [];
    const primaryFill = fills.find((f) => f && f.fillColor);
    if (primaryFill) addColor(primaryFill.fillColor, primaryFill.fillOpacity);
    const layout = {
      width: toNum(shape.width) !== undefined ? toNum(shape.width) : shape.width,
      height: toNum(shape.height) !== undefined ? toNum(shape.height) : shape.height,
      x: toNum(shape.x) !== undefined ? toNum(shape.x) : shape.x,
      y: toNum(shape.y) !== undefined ? toNum(shape.y) : shape.y,
    };
    if (shape.flex) {
      const dir = shape.flex.dir ? String(shape.flex.dir).toUpperCase() : "";
      layout.direction = dir.includes("ROW") ? "ROW" : "COLUMN";
      if (dir.includes("REVERSE")) {
        layout.reverse = true;
      }
      const rawGap = dir.includes("ROW") ? shape.flex.columnGap : shape.flex.rowGap;
      const parsedGap = toNum(rawGap);
      layout.gap = parsedGap !== undefined ? parsedGap : rawGap;
      layout.padding = {
        top: toNum(shape.flex.topPadding) !== undefined ? toNum(shape.flex.topPadding) : shape.flex.topPadding,
        right: toNum(shape.flex.rightPadding) !== undefined ? toNum(shape.flex.rightPadding) : shape.flex.rightPadding,
        bottom: toNum(shape.flex.bottomPadding) !== undefined ? toNum(shape.flex.bottomPadding) : shape.flex.bottomPadding,
        left: toNum(shape.flex.leftPadding) !== undefined ? toNum(shape.flex.leftPadding) : shape.flex.leftPadding,
      };
    }
    if (shape.grid) {
      layout.grid = {
        rows: shape.grid.rows,
        columns: shape.grid.columns,
        rowGap: toNum(shape.grid.rowGap) !== undefined ? toNum(shape.grid.rowGap) : shape.grid.rowGap,
        columnGap: toNum(shape.grid.columnGap) !== undefined ? toNum(shape.grid.columnGap) : shape.grid.columnGap,
      };
    }
    const node = {
      name: shape.name || "shape",
      type: shape.type,
      layout,
    };
    if (shape.tokens) {
      node.tokens = shape.tokens;
    }
    if (primaryFill) {
      const rawHex = String(primaryFill.fillColor).toUpperCase();
      if (primaryFill.fillOpacity !== undefined && primaryFill.fillOpacity !== 1) {
        const a = Math.round(primaryFill.fillOpacity * 255).toString(16).padStart(2, "0").toUpperCase();
        node.color = rawHex.startsWith("#") && rawHex.length === 7 ? rawHex + a : rawHex;
        node.fillOpacity = primaryFill.fillOpacity;
      } else {
        node.color = rawHex;
      }
    }
    if (shape.opacity !== undefined && shape.opacity !== 1) {
      node.opacity = shape.opacity;
    }
    if (shape.type === "text") {
      node.text = shape.characters;
      const parsedFontSize = toNum(shape.fontSize);
      const parsedLineHeight = toNum(shape.lineHeight);
      node.font = {
        fontFamily: shape.fontFamily,
        fontSize: parsedFontSize !== undefined ? parsedFontSize : shape.fontSize,
        fontWeight: shape.fontWeight,
      };
      typography.push({
        text: shape.characters,
        fontFamily: shape.fontFamily,
        fontWeight: shape.fontWeight,
        fontSize: parsedFontSize !== undefined ? parsedFontSize : shape.fontSize,
        lineHeight: parsedLineHeight !== undefined ? parsedLineHeight : shape.lineHeight,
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
  const catalog = [];
  let rawCount = 0;
  let resolvedCount = 0;
  const sets = penpot.library?.local?.tokens?.sets || [];
  for (const set of sets) {
    for (const tok of set.tokens || []) {
      rawCount++;
      if (tok.resolvedValue !== undefined) resolvedCount++;
      catalog.push({
        name: tok.name,
        type: tok.type,
        value: tok.value,
        resolvedValue: tok.resolvedValue,
        setName: set.name,
      });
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
    pageId: owningPageId,
    boardId: board.id,
    revn: penpot.currentFile.revn,
    capturedAt: new Date().toISOString(),
    name: board.name,
    renderedImage: ${renderedImage},
    extract: {
      colors: Array.from(colorsMap.values()),
      typography,
      layout: rootNode.layout,
      hierarchy: [rootNode],
    },
    tokens: { rawCount, resolvedCount, alphaMismatches, catalog },
    warnings,
  };
})();`;
}

export function resolvePenpotSnapshot(
  urlOrPath: string,
  baseDir = process.cwd()
): PenpotResolutionResult {
  const parsed = parsePenpotUrl(urlOrPath);
  if (!parsed.isPenpot) {
    return {
      status: "AMBIGUOUS_URL",
      normalizedStatus: "AMBIGUOUS_URL",
      url: urlOrPath,
      errorDescription: "Unrecognized Penpot URL or snapshot path.",
    };
  }

  if (!parsed.isSnapshotPath) {
    return {
      status: "API_UNAVAILABLE",
      normalizedStatus: "API_UNAVAILABLE",
      url: urlOrPath,
      fileId: parsed.fileId,
      pageId: parsed.pageId,
      boardId: parsed.boardId,
      errorDescription:
        "Live Penpot URL extraction requires a local .penpot-snapshot.json captured via Penpot MCP.",
    };
  }

  const resolvedPath = path.isAbsolute(urlOrPath)
    ? urlOrPath
    : path.resolve(baseDir, urlOrPath);
  if (!existsSync(resolvedPath)) {
    return {
      status: "NODE_NOT_FOUND",
      normalizedStatus: "NODE_NOT_FOUND",
      url: urlOrPath,
      errorDescription: `Penpot snapshot file not found: ${resolvedPath}`,
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(resolvedPath, "utf8"));
  } catch (err) {
    return {
      status: "AMBIGUOUS_URL",
      normalizedStatus: "AMBIGUOUS_URL",
      url: urlOrPath,
      errorDescription: `Invalid JSON in Penpot snapshot: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }

  const validated = validatePenpotSnapshot(raw);
  if (!validated.valid) {
    return {
      status: "AMBIGUOUS_URL",
      normalizedStatus: "AMBIGUOUS_URL",
      url: urlOrPath,
      errorDescription: validated.error,
    };
  }

  const snap = validated.snapshot;
  const warnings = Array.isArray(snap.warnings) ? [...snap.warnings] : [];
  if (
    snap.tokens?.alphaMismatches?.length &&
    !warnings.some((w) => w.includes("alpha"))
  ) {
    warnings.push(
      `${snap.tokens.alphaMismatches.length} color token(s) have alpha in raw value omitted from resolvedValue.`
    );
  }
  if (snap.tokens?.missingStringTokens?.length) {
    warnings.push(
      `${snap.tokens.missingStringTokens.length} string token(s) absent from Penpot token catalog.`
    );
  }

  const noteParts = [...warnings];
  if (snap.revn !== undefined) {
    noteParts.push(
      `Snapshot revn ${snap.revn}${
        snap.capturedAt ? ` captured at ${snap.capturedAt}` : ""
      }; live freshness unverified.`
    );
  }

  return {
    status: "SUCCESS",
    normalizedStatus: "SUCCESS",
    url: urlOrPath,
    fileId: snap.fileId,
    pageId: snap.pageId,
    boardId: snap.boardId,
    revn: snap.revn,
    name: snap.name || snap.boardId,
    extract: snap.extract,
    renderedImage: snap.renderedImage,
    warnings: warnings.length ? warnings : undefined,
    note: noteParts.length ? noteParts.join(" ") : undefined,
  };
}

export function penpotSnapshotToUiProperties(
  snapshot: PenpotSnapshot
): UiPropertyInput[] {
  const props: UiPropertyInput[] = [];
  const { layout, colors, typography } = snapshot.extract;

  if (layout.width !== undefined && layout.height !== undefined) {
    props.push({
      property: "dimensions",
      expected: `${layout.width}x${layout.height}`,
    });
  }
  if (layout.gap !== undefined) {
    props.push({ property: "spacing", expected: `${layout.gap}dp` });
  }
  if (layout.padding) {
    const p = layout.padding;
    props.push({
      property: "padding",
      expected: `${p.top ?? 0},${p.right ?? 0},${p.bottom ?? 0},${p.left ?? 0}`,
    });
  }
  const rootNode = snapshot.extract.hierarchy[0];
  const rootColor = rootNode?.color;
  if (rootColor) {
    props.push({ property: "backgroundColor", expected: rootColor });
  }
  if (rootNode?.opacity !== undefined && rootNode.opacity !== 1) {
    props.push({ property: "opacity", expected: String(rootNode.opacity) });
  }
  const firstText = typography[0];
  if (firstText) {
    if (firstText.fontSize !== undefined) {
      props.push({ property: "textSize", expected: `${firstText.fontSize}sp` });
    }
    if (firstText.fontFamily) {
      props.push({ property: "fontFamily", expected: firstText.fontFamily });
    }
    if (firstText.fontWeight !== undefined) {
      props.push({
        property: "fontWeight",
        expected: String(firstText.fontWeight),
      });
    }
    if (firstText.color) {
      props.push({ property: "textColor", expected: firstText.color });
    }
  }
  return props;
}
