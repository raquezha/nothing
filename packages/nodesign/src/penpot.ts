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
