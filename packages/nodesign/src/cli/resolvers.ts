import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { DesignLink } from "../types.js";
import { resolveZeplinScreen } from "../zeplin.js";
import { resolveFigmaLink } from "../figma.js";
import {
  parsePenpotUrl,
  resolvePenpotSnapshot,
  type PenpotResolutionResult,
} from "../penpot.js";

export function findWorkflowTaskPath(startDir: string): string | undefined {
  let current = path.resolve(startDir);
  while (true) {
    const activePath = path.join(current, ".workflow", "active.json");
    if (existsSync(activePath)) {
      try {
        const active = JSON.parse(readFileSync(activePath, "utf8"));
        if (active?.taskPath) return path.resolve(current, active.taskPath);
      } catch {
        return undefined;
      }
    }
    const parent = path.dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

export async function resolveZeplinLinks(
  designLinks: DesignLink[],
  fetchFn: typeof fetch,
  outputDir?: string
) {
  const results = [];
  for (const link of designLinks) {
    if (link.provider !== "zeplin") continue;
    results.push(
      await resolveZeplinScreen(link.url, undefined, outputDir, fetchFn)
    );
  }
  return results;
}

export async function resolveFigmaLinks(
  designLinks: DesignLink[],
  fetchFn: typeof fetch,
  outputDir?: string
) {
  const results = [];
  for (const link of designLinks) {
    if (link.provider !== "figma") continue;
    results.push(
      await resolveFigmaLink(link.url, undefined, outputDir, fetchFn)
    );
  }
  return results;
}

export function discoverPenpotSnapshots(evidenceDir?: string): string[] {
  if (!evidenceDir || !existsSync(evidenceDir)) return [];
  try {
    return readdirSync(evidenceDir)
      .filter(
        (f) => f.endsWith(".penpot-snapshot.json") || f.endsWith(".penpot.json")
      )
      .map((f) => path.join(evidenceDir, f));
  } catch {
    return [];
  }
}

export function resolvePenpotLinks(
  designLinks: DesignLink[],
  baseDir: string,
  evidenceDir?: string
): PenpotResolutionResult[] {
  const results: PenpotResolutionResult[] = [];
  const snapshots = discoverPenpotSnapshots(evidenceDir);

  for (const link of designLinks) {
    if (link.provider !== "penpot") continue;
    const parsed = parsePenpotUrl(link.url);
    if (parsed.hasInvalidRevn) {
      results.push({
        status: "AMBIGUOUS_URL",
        normalizedStatus: "AMBIGUOUS_URL",
        url: link.url,
        fileId: parsed.fileId,
        pageId: parsed.pageId,
        boardId: parsed.boardId,
        errorDescription: `Invalid Penpot revision parameter: '${parsed.rawRevn}'. Revision must be a non-negative integer.`,
      });
      continue;
    }
    if (parsed.isSnapshotPath) {
      results.push(resolvePenpotSnapshot(link.url, baseDir));
      continue;
    }
    if (parsed.boardId && snapshots.length > 0) {
      const candidates: Array<{ snapPath: string; res: PenpotResolutionResult }> = [];
      for (const snapPath of snapshots) {
        const res = resolvePenpotSnapshot(snapPath, baseDir);
        if (
          res.status === "SUCCESS" &&
          res.boardId === parsed.boardId &&
          (!parsed.fileId || res.fileId === parsed.fileId) &&
          (!parsed.pageId || res.pageId === parsed.pageId)
        ) {
          candidates.push({ snapPath, res });
        }
      }

      if (candidates.length > 0) {
        const revns = new Set(
          candidates.map((c) => c.res.revn).filter((r) => r !== undefined)
        );
        const hasConflictingRevisions = revns.size > 1;

        if (hasConflictingRevisions) {
          results.push({
            status: "AMBIGUOUS_URL",
            normalizedStatus: "AMBIGUOUS_URL",
            url: link.url,
            fileId: parsed.fileId,
            pageId: parsed.pageId,
            boardId: parsed.boardId,
            errorDescription: `Conflicting snapshot revisions found for board ${
              parsed.boardId
            } (${Array.from(revns).join(
              ", "
            )}). Disambiguate by removing stale snapshots or providing an explicit snapshot path.`,
          });
          continue;
        }

        // Sort by revn descending, latest first
        candidates.sort((a, b) => (b.res.revn ?? 0) - (a.res.revn ?? 0));
        const best = candidates[0];
        const rel = path.relative(baseDir, best.snapPath);

        if (
          parsed.revn !== undefined &&
          (best.res.revn === undefined || best.res.revn < parsed.revn)
        ) {
          results.push({
            status: "AMBIGUOUS_URL",
            normalizedStatus: "AMBIGUOUS_URL",
            url: link.url,
            fileId: parsed.fileId,
            pageId: parsed.pageId,
            boardId: parsed.boardId,
            errorDescription: `Snapshot for board ${
              parsed.boardId
            } is stale (snapshot revn ${
              best.res.revn ?? "unknown"
            } < expected revn ${
              parsed.revn
            }). Capture an updated snapshot via Penpot MCP.`,
          });
          continue;
        }

        const notes = [
          best.res.note,
          `Offline evidence lock selected: ${rel} (revn ${best.res.revn ?? "unknown"}). Live freshness unverified against remote Penpot server.`,
          candidates.length > 1
            ? `Multiple matching snapshots found (${candidates.length}); selected latest revn ${best.res.revn ?? "unknown"}.`
            : undefined,
        ].filter(Boolean);

        results.push({
          ...best.res,
          url: link.url,
          note: notes.join(" "),
        });
        continue;
      }
    }

    if (!parsed.boardId) {
      results.push({
        status: "AMBIGUOUS_URL",
        normalizedStatus: "AMBIGUOUS_URL",
        url: link.url,
        fileId: parsed.fileId,
        pageId: parsed.pageId,
        boardId: parsed.boardId,
        errorDescription:
          "Penpot URL lacks board-id parameter; specify ?board-id=<id> or provide a board snapshot.",
      });
      continue;
    }

    results.push({
      status: "API_UNAVAILABLE",
      normalizedStatus: "API_UNAVAILABLE",
      url: link.url,
      fileId: parsed.fileId,
      pageId: parsed.pageId,
      boardId: parsed.boardId,
      errorDescription: `No local snapshot found for Penpot board ${parsed.boardId}${
        parsed.fileId ? ` in file ${parsed.fileId}` : ""
      }. Capture one via Penpot MCP.`,
    });
  }
  return results;
}
