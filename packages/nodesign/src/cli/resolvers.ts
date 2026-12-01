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
    if (parsed.isSnapshotPath) {
      results.push(resolvePenpotSnapshot(link.url, baseDir));
      continue;
    }
    if (parsed.boardId && snapshots.length > 0) {
      const match = snapshots.find((snapPath) => {
        const res = resolvePenpotSnapshot(snapPath, baseDir);
        return res.status === "SUCCESS" && res.boardId === parsed.boardId;
      });
      if (match) {
        results.push(resolvePenpotSnapshot(match, baseDir));
        continue;
      }
    }
    results.push(resolvePenpotSnapshot(link.url, baseDir));
  }
  return results;
}
