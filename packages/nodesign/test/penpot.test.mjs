import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import {
  parseDesignLink,
  determineEvidenceStatus,
  parsePenpotUrl,
  validatePenpotSnapshot,
  buildPenpotCaptureScript,
  resolvePenpotSnapshot,
  penpotSnapshotToUiProperties,
  verifyUiProperties,
  extractDesignLinksFromText,
  generateCodeSnippet,
  run,
} from "../dist/index.js";
import { resolvePenpotLinks } from "../dist/cli/resolvers.js";

// 1. Cloud Penpot URL with board-id -> ready
const cloudBoardUrl =
  "https://design.penpot.app/#/workspace/proj-1/file-123?page-id=page-1&board-id=board-99";
const parsedCloud = parsePenpotUrl(cloudBoardUrl);
assert.equal(parsedCloud.isPenpot, true);
assert.equal(parsedCloud.fileId, "file-123");
assert.equal(parsedCloud.pageId, "page-1");
assert.equal(parsedCloud.boardId, "board-99");

const linkCloud = parseDesignLink(cloudBoardUrl);
assert.equal(linkCloud.link.provider, "penpot");
assert.equal(linkCloud.status, "ready");

// 2. Self-hosted Penpot URL with board-id -> ready
const selfHostedBoardUrl =
  "https://penpot.internal.example/#/workspace/proj-2/file-456?board-id=board-77";
const linkSelfHosted = parseDesignLink(selfHostedBoardUrl);
assert.equal(linkSelfHosted.link.provider, "penpot");
assert.equal(linkSelfHosted.status, "ready");

// 3. Local snapshot path -> ready
const snapshotPath = ".workflow/tasks/local-1/evidence/home.penpot-snapshot.json";
const linkSnapshot = parseDesignLink(snapshotPath);
assert.equal(linkSnapshot.link.provider, "penpot");
assert.equal(linkSnapshot.status, "ready");

// 4. Negative: File-only Penpot URL without board-id -> ambiguous
const fileOnlyUrl = "https://design.penpot.app/#/workspace/proj-1/file-123";
const linkFileOnly = parseDesignLink(fileOnlyUrl);
assert.equal(linkFileOnly.link.provider, "penpot");
assert.equal(linkFileOnly.status, "ambiguous");

// 4b. Negative: Penpot URL with invalid revn parameter -> ambiguous
const invalidRevnUrl =
  "https://design.penpot.app/#/workspace/proj-1/file-123?board-id=board-99&revn=invalid";
const parsedInvalidRevn = parsePenpotUrl(invalidRevnUrl);
assert.equal(parsedInvalidRevn.hasInvalidRevn, true);
assert.equal(parsedInvalidRevn.rawRevn, "invalid");
const linkInvalidRevn = parseDesignLink(invalidRevnUrl);
assert.equal(linkInvalidRevn.status, "ambiguous");
assert.ok(linkInvalidRevn.note?.includes("Invalid Penpot revision parameter"));

// 4c. Negative: Penpot URL with empty revn parameter -> ambiguous
const emptyRevnUrl =
  "https://design.penpot.app/#/workspace/proj-1/file-123?board-id=board-99&revn=";
const parsedEmptyRevn = parsePenpotUrl(emptyRevnUrl);
assert.equal(parsedEmptyRevn.hasInvalidRevn, true);
assert.equal(parsedEmptyRevn.rawRevn, "");
const linkEmptyRevn = parseDesignLink(emptyRevnUrl);
assert.equal(linkEmptyRevn.status, "ambiguous");
assert.ok(linkEmptyRevn.note?.includes("Invalid Penpot revision parameter"));

// 5. determineEvidenceStatus: ready only with board-level link + SUCCESS resolution
assert.equal(
  determineEvidenceStatus([linkCloud.link], true, [], [], [
    {
      status: "SUCCESS",
      normalizedStatus: "SUCCESS",
      url: cloudBoardUrl,
      fileId: "file-123",
      boardId: "board-99",
    },
  ]),
  "ready"
);

assert.equal(
  determineEvidenceStatus([linkFileOnly.link], true, [], [], [
    {
      status: "SUCCESS",
      normalizedStatus: "SUCCESS",
      url: fileOnlyUrl,
      fileId: "file-123",
    },
  ]),
  "ambiguous"
);

// 6. validatePenpotSnapshot positive & negative
const validSnapshot = validatePenpotSnapshot({
  fileId: "file-123",
  boardId: "board-99",
  revn: 42,
  name: "Home",
  extract: {
    colors: [{ hex: "#F5F2F0" }],
    typography: [],
    layout: { width: 390, height: 844 },
    hierarchy: [{ name: "Home", type: "board" }],
  },
});
assert.equal(validSnapshot.valid, true);

const missingBoard = validatePenpotSnapshot({
  fileId: "file-123",
  extract: { colors: [], typography: [], layout: {}, hierarchy: [] },
});
assert.equal(missingBoard.valid, false);

const invalidExtract = validatePenpotSnapshot({
  fileId: "file-123",
  boardId: "board-99",
  extract: { colors: "bad" },
});
assert.equal(invalidExtract.valid, false);

// Invariant: bad warnings / bad tokens / invalid hierarchy rejected
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [], typography: [], layout: {}, hierarchy: [] },
  }).valid,
  false,
  "empty hierarchy must be rejected"
);
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [], typography: [], layout: {}, hierarchy: [{ name: "root" }] },
    tokens: null,
  }).valid,
  false,
  "null tokens must be rejected without crashing"
);
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [], typography: [], layout: {}, hierarchy: [{ name: "root" }] },
    warnings: { bad: true },
  }).valid,
  false
);
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [], typography: [], layout: {}, hierarchy: [{ name: "root", children: [null] }] },
  }).valid,
  false,
  "nested null child must be rejected"
);
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [null], typography: [], layout: {}, hierarchy: [{ name: "root" }] },
  }).valid,
  false,
  "null color must be rejected"
);
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [], typography: [null], layout: {}, hierarchy: [{ name: "root" }] },
  }).valid,
  false,
  "null typography must be rejected"
);
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [{}], typography: [], layout: {}, hierarchy: [{ name: "root" }] },
  }).valid,
  false,
  "color object missing hex must be rejected"
);
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [], typography: [], layout: {}, hierarchy: [{ name: "root", color: 12 }] },
  }).valid,
  false,
  "numeric node color must be rejected"
);
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [], typography: [], layout: {}, hierarchy: [{ name: "root", opacity: "half" }] },
  }).valid,
  false,
  "non-numeric node opacity must be rejected"
);
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [], typography: [], layout: {}, hierarchy: [{ name: "root", font: { fontWeight: {} } }] },
  }).valid,
  false,
  "malformed font object with non-primitive fontWeight must be rejected"
);
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [], typography: [], layout: {}, hierarchy: [{ name: "root", font: { fontSize: "16" } }] },
  }).valid,
  false,
  "string fontSize must be rejected"
);
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [], typography: [], layout: { padding: { top: {} } }, hierarchy: [{ name: "root" }] },
  }).valid,
  false,
  "root layout padding with non-number side must be rejected"
);
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [], typography: [], layout: {}, hierarchy: [{ name: "root", layout: { padding: { top: "16" } } }] },
  }).valid,
  false,
  "string padding must be rejected"
);
assert.equal(
  validatePenpotSnapshot({
    fileId: "file-123",
    boardId: "board-99",
    extract: { colors: [], typography: [{ fontWeight: {} }], layout: {}, hierarchy: [{ name: "root" }] },
  }).valid,
  false,
  "malformed typography fontWeight must be rejected"
);

// 7. Regression: unrelated URL stays "other" / "ambiguous"
const otherLink = parseDesignLink("https://example.com/design/123");
assert.equal(otherLink.link.provider, "other");
assert.equal(otherLink.status, "ambiguous");

// 8. Slice 2: buildPenpotCaptureScript positive & negative
assert.throws(() => buildPenpotCaptureScript("   "), /boardId is required/);

const script = buildPenpotCaptureScript("board-99", {
  renderedImage: ".workflow/tasks/local-1/evidence/home.png",
});
const mockBoard = {
  id: "board-99",
  pageId: "page-1",
  name: "Home",
  type: "board",
  width: 390,
  height: 844,
  x: 0,
  y: 0,
  fills: [{ fillColor: "#f5f2f0", fillOpacity: 1 }],
  flex: { dir: "column", rowGap: 12, topPadding: 16, rightPadding: 16, bottomPadding: 16, leftPadding: 16 },
  children: [
    {
      id: "txt-1",
      name: "Title",
      type: "text",
      width: 200,
      height: 24,
      x: 16,
      y: 16,
      characters: "Welcome",
      fontFamily: "Inter",
      fontSize: "20",
      fontWeight: "600",
      lineHeight: "28",
      fills: [{ fillColor: "#121212", fillOpacity: 0.8 }],
    },
  ],
};
const mockContext = {
  penpot: {
    currentFile: { id: "file-123", revn: 7 },
    currentPage: {
      id: "page-1",
      findShapeById: (id) => (id === "board-99" ? mockBoard : null),
    },
    library: {
      local: {
        tokens: {
          sets: [
            {
              tokens: [
                {
                  name: "surface.overlay",
                  type: "color",
                  value: "rgba(18, 18, 18, 0.16)",
                  resolvedValue: "#121212",
                },
              ],
            },
          ],
        },
      },
    },
  },
  penpotUtils: {
    findShapeById: (id) => (id === "board-99" ? mockBoard : null),
  },
};
const runPenpotScript = (code, ctx) =>
  new Function("penpot", "penpotUtils", code)(ctx.penpot, ctx.penpotUtils);

const captured = runPenpotScript(script, mockContext);
const validatedCapture = validatePenpotSnapshot(captured);
assert.equal(validatedCapture.valid, true);
assert.equal(captured.revn, 7);
assert.equal(captured.tokens.alphaMismatches.length, 1);
assert.equal(captured.warnings.length, 1);
assert.equal(captured.extract.typography[0].text, "Welcome");
assert.equal(typeof captured.extract.typography[0].fontSize, "number");
assert.equal(captured.extract.typography[0].fontSize, 20);
assert.equal(typeof captured.extract.hierarchy[0].children[0].font.fontSize, "number");
assert.equal(captured.extract.hierarchy[0].children[0].font.fontSize, 20);
assert.ok(Array.isArray(captured.tokens.catalog));
assert.equal(captured.tokens.catalog[0]?.name, "surface.overlay");

// Verify MCP function-body execution works via new Function(...)
const functionResult = new Function("penpot", "penpotUtils", script)(
  mockContext.penpot,
  mockContext.penpotUtils
);
assert.equal(functionResult?.boardId, "board-99");
assert.equal(functionResult?.revn, 7);

// Negative: non-board shape type throws INVALID_NODE_TYPE
const rectShape = { ...mockBoard, type: "rectangle" };
const rectScript = buildPenpotCaptureScript("board-99");
assert.throws(
  () =>
    runPenpotScript(rectScript, {
      ...mockContext,
      penpotUtils: { findShapeById: () => rectShape },
    }),
  /INVALID_NODE_TYPE/
);

// Layout direction & code generation: "row" -> "ROW" -> generates Compose Row
const rowBoard = {
  ...mockBoard,
  id: "board-row",
  flex: { dir: "row", columnGap: 8 },
  opacity: 0.9,
  fills: [{ fillColor: "#121212", fillOpacity: 0.16 }],
  children: [],
};
const rowScript = buildPenpotCaptureScript("board-row");
const rowCaptured = runPenpotScript(rowScript, {
  ...mockContext,
  penpotUtils: { findShapeById: () => rowBoard },
});
assert.equal(rowCaptured.extract.hierarchy[0].layout.direction, "ROW");
assert.equal(rowCaptured.extract.hierarchy[0].opacity, 0.9);
assert.equal(rowCaptured.extract.hierarchy[0].color, "#12121229");
const rowSnippet = generateCodeSnippet(rowCaptured.extract.hierarchy, "compose", "RowCard");
assert.ok(rowSnippet.includes("Row("), "Row flex direction should generate Compose Row");
assert.ok(rowSnippet.includes(".alpha(0.9f)"), "Node opacity should generate alpha modifier in Compose");
assert.ok(
  rowSnippet.indexOf(".alpha(0.9f)") < rowSnippet.indexOf(".background("),
  "Compose .alpha() must be chained before .background() so background is drawn with alpha"
);

// Text node with opacity in React and HTML
const textOpacityTree = [
  { name: "OpacityText", type: "text", text: "Faded Text", opacity: 0.5, color: "#121212" },
];
const textReact = generateCodeSnippet(textOpacityTree, "react", "TextScreen");
assert.ok(textReact.includes("opacity: 0.5"), "React text node must render opacity style");
const textHtml = generateCodeSnippet(textOpacityTree, "html", "TextScreen");
assert.ok(textHtml.includes("opacity: 0.5"), "HTML text node must render opacity style");

// Reverse flex layout: children rendered reversed in Compose, React, and HTML
const reverseBoard = {
  ...mockBoard,
  id: "board-reverse",
  flex: { dir: "row-reverse", columnGap: 8 },
  children: [
    { name: "FirstChild", type: "text", characters: "A" },
    { name: "SecondChild", type: "text", characters: "B" },
  ],
};
const revCaptured = runPenpotScript(buildPenpotCaptureScript("board-reverse"), {
  ...mockContext,
  penpotUtils: { findShapeById: () => reverseBoard },
});
assert.equal(revCaptured.extract.hierarchy[0].layout.direction, "ROW");
assert.equal(revCaptured.extract.hierarchy[0].layout.reverse, true);
const revCompose = generateCodeSnippet(revCaptured.extract.hierarchy, "compose", "RevScreen");
const firstIdx = revCompose.indexOf("FirstChild");
const secondIdx = revCompose.indexOf("SecondChild");
assert.ok(secondIdx < firstIdx, "Reverse layout should render SecondChild before FirstChild in Compose");
const revReact = generateCodeSnippet(revCaptured.extract.hierarchy, "react", "RevScreen");
assert.ok(revReact.includes("flex-row-reverse"), "Reverse layout should generate flex-row-reverse in React");
assert.ok(revReact.indexOf("A") < revReact.indexOf("B"), "DOM order in React should preserve source order for flex-direction reverse");
const revHtml = generateCodeSnippet(revCaptured.extract.hierarchy, "html", "RevScreen");
assert.ok(revHtml.includes("row-reverse"), "Reverse layout should generate row-reverse in HTML");
assert.ok(revHtml.indexOf("A") < revHtml.indexOf("B"), "DOM order in HTML should preserve source order for flex-direction reverse");

const rowUiProps = penpotSnapshotToUiProperties(rowCaptured);
assert.ok(rowUiProps.some((p) => p.property === "backgroundColor" && p.expected === "#12121229"));
assert.ok(rowUiProps.some((p) => p.property === "opacity" && p.expected === "0.9"));

// Translucent expected fails against opaque actual
const opaqueCheck = verifyUiProperties([
  { property: "backgroundColor", expected: "#12121229", actual: "#121212" },
]);
assert.equal(opaqueCheck.passed, false);

// Text link discovery: extracts Penpot board URLs (cloud & self-hosted) and snapshot paths
const discoveredFromText = extractDesignLinksFromText(
  "Work item design: https://design.penpot.app/#/workspace/p/f?board-id=board-99, self-host https://penpot.example/#/workspace/p/f?board-id=board-sh, and .workflow/tasks/t1/evidence/test.penpot-snapshot.json"
);
assert.equal(discoveredFromText.length, 3);
assert.equal(discoveredFromText[0].provider, "penpot");
assert.equal(discoveredFromText[1].provider, "penpot");
assert.equal(discoveredFromText[1].url, "https://penpot.example/#/workspace/p/f?board-id=board-sh");
assert.equal(discoveredFromText[2].provider, "penpot");

// Negative: missing boardId in Penpot runtime throws NODE_NOT_FOUND
const missingScript = buildPenpotCaptureScript("board-missing");
assert.throws(
  () => runPenpotScript(missingScript, mockContext),
  /NODE_NOT_FOUND/
);

// 9. Slice 3: resolvePenpotSnapshot, penpotSnapshotToUiProperties, and CLI extract
const tmpDir = mkdtempSync(path.join(tmpdir(), "nodesign-penpot-s3-"));
try {
  const snapFile = path.join(tmpDir, "quick-card.penpot-snapshot.json");
  const snapPayload = {
    ...captured,
    tokens: {
      ...captured.tokens,
      missingStringTokens: ["fonts/family/sans"],
    },
  };
  writeFileSync(snapFile, JSON.stringify(snapPayload, null, 2));

  const resolved = resolvePenpotSnapshot(snapFile);
  assert.equal(resolved.status, "SUCCESS");
  assert.equal(resolved.name, "Home");
  assert.ok(resolved.warnings?.some((w) => w.includes("alpha")));
  assert.ok(resolved.warnings?.some((w) => w.includes("string token")));

  const uiProps = penpotSnapshotToUiProperties(snapPayload);
  assert.ok(uiProps.some((p) => p.property === "dimensions" && p.expected === "390x844"));
  assert.ok(uiProps.some((p) => p.property === "backgroundColor" && p.expected === "#F5F2F0"));

  // Regression: transparent root board must not emit child color as backgroundColor
  const transparentProps = penpotSnapshotToUiProperties({
    ...snapPayload,
    extract: {
      ...snapPayload.extract,
      hierarchy: [{ name: "TransparentBoard", type: "board", layout: { width: 100, height: 100 } }],
    },
  });
  assert.equal(
    transparentProps.some((p) => p.property === "backgroundColor"),
    false
  );
  const propResult = verifyUiProperties(
    uiProps.map((p) => ({ ...p, actual: p.expected }))
  );
  assert.equal(propResult.passed, true);

  // CLI extract --manifest --json
  const logs = [];
  const origLog = console.log;
  console.log = (msg) => logs.push(String(msg));
  try {
    await run(["node", "nodesign", "extract", snapFile, "--manifest", "--json", "--path", tmpDir]);
  } finally {
    console.log = origLog;
  }
  const manifestOut = JSON.parse(logs.join("\n"));
  assert.equal(manifestOut.screenName, "Home");
  assert.ok(Array.isArray(manifestOut.blueprint));
  assert.ok(manifestOut.warnings?.some((w) => w.includes("alpha")), "manifest should preserve fidelity warnings");

  // CLI extract --manifest (markdown) includes warnings section
  const mdLogs = [];
  try {
    console.log = (msg) => mdLogs.push(String(msg));
    await run(["node", "nodesign", "extract", snapFile, "--manifest", "--path", tmpDir]);
  } finally {
    console.log = origLog;
  }
  const mdOut = mdLogs.join("\n");
  assert.ok(mdOut.includes("### Fidelity Warnings"), "markdown manifest should include fidelity warnings section");

  // Negative: missing & corrupt snapshot
  const missingRes = resolvePenpotSnapshot(path.join(tmpDir, "missing.penpot-snapshot.json"));
  assert.equal(missingRes.status, "NODE_NOT_FOUND");

  const corruptFile = path.join(tmpDir, "corrupt.penpot-snapshot.json");
  writeFileSync(corruptFile, "{not-json");
  const corruptRes = resolvePenpotSnapshot(corruptFile);
  assert.equal(corruptRes.status, "AMBIGUOUS_URL");

  const errLogs = [];
  const origErr = console.error;
  console.error = (msg) => errLogs.push(String(msg));
  const prevExit = process.exitCode;
  try {
    await run(["node", "nodesign", "extract", corruptFile, "--manifest"]);
    assert.equal(process.exitCode, 1);
  } finally {
    process.exitCode = prevExit;
    console.error = origErr;
  }

  // 10. Slice 4: nodesign preflight integration
  const preflightRepo = path.join(tmpDir, "compose-repo");
  mkdirSync(path.join(preflightRepo, "app"), { recursive: true });
  writeFileSync(
    path.join(preflightRepo, "app", "build.gradle.kts"),
    'dependencies { implementation("androidx.compose.ui:ui:1.0.0") }'
  );
  const taskEvidenceDir = path.join(
    preflightRepo,
    ".workflow",
    "tasks",
    "local-1",
    "evidence"
  );
  mkdirSync(taskEvidenceDir, { recursive: true });
  writeFileSync(
    path.join(preflightRepo, ".workflow", "active.json"),
    JSON.stringify({ taskPath: ".workflow/tasks/local-1" })
  );

  const binPath = path.resolve(import.meta.dirname, "../bin/nodesign.js");
  const runPreflight = (extraArgs) => {
    const res = spawnSync(
      "node",
      [binPath, "preflight", "--json", "--path", preflightRepo, ...extraArgs],
      { encoding: "utf8" }
    );
    assert.equal(res.status, 0, res.stderr);
    return JSON.parse(res.stdout);
  };

  const fileOnlyBrief = runPreflight(["--url", fileOnlyUrl]);
  assert.equal(fileOnlyBrief.preflight.evidenceStatus, "ambiguous");

  const missingSnapBrief = runPreflight(["--url", cloudBoardUrl]);
  assert.equal(missingSnapBrief.preflight.evidenceStatus, "ambiguous");

  // Positive: snapshot in .workflow/tasks/local-1/evidence/ -> ready
  writeFileSync(
    path.join(taskEvidenceDir, "home.penpot-snapshot.json"),
    JSON.stringify(snapPayload, null, 2)
  );
  const readyBrief = runPreflight([]);
  assert.equal(readyBrief.preflight.evidenceStatus, "ready");
  assert.equal(readyBrief.preflight.resolvedPenpot?.[0]?.status, "SUCCESS");

  const urlMatchedBrief = runPreflight(["--url", cloudBoardUrl]);
  assert.equal(urlMatchedBrief.preflight.evidenceStatus, "ready");
  assert.ok(
    urlMatchedBrief.preflight.notes?.some((n) =>
      n.includes("Offline evidence lock selected")
    ),
    "Preflight notes must indicate offline evidence lock selection"
  );

  // Negative: invalid revn in preflight -> ambiguous
  const invalidRevnBrief = runPreflight(["--url", invalidRevnUrl]);
  assert.equal(invalidRevnBrief.preflight.evidenceStatus, "ambiguous");
  assert.equal(
    invalidRevnBrief.preflight.resolvedPenpot?.[0]?.status,
    "AMBIGUOUS_URL"
  );

  // Negative: empty revn parameter in preflight -> ambiguous
  const emptyRevnBrief = runPreflight(["--url", emptyRevnUrl]);
  assert.equal(emptyRevnBrief.preflight.evidenceStatus, "ambiguous");
  assert.equal(
    emptyRevnBrief.preflight.resolvedPenpot?.[0]?.status,
    "AMBIGUOUS_URL"
  );

  // Regression: unrelated snapshot must NOT satisfy a requested board or file-only url
  const unrelatedBoardBrief = runPreflight([
    "--url",
    "https://design.penpot.app/#/workspace/proj-1/file-123?page-id=page-1&board-id=unrelated-board",
  ]);
  assert.equal(unrelatedBoardBrief.preflight.evidenceStatus, "ambiguous");

  const crossFileBrief = runPreflight([
    "--url",
    "https://design.penpot.app/#/workspace/proj-other/file-other?board-id=board-99",
  ]);
  assert.equal(crossFileBrief.preflight.evidenceStatus, "ambiguous");

  // Resolver: cross-file isolation and latest revision selection
  const snapV1 = path.join(tmpDir, "v1.penpot-snapshot.json");
  const snapV2 = path.join(tmpDir, "v2.penpot-snapshot.json");
  writeFileSync(
    snapV1,
    JSON.stringify({
      ...snapPayload,
      fileId: "file-A",
      boardId: "board-X",
      revn: 2,
    })
  );
  writeFileSync(
    snapV2,
    JSON.stringify({
      ...snapPayload,
      fileId: "file-A",
      boardId: "board-X",
      revn: 10,
    })
  );
  // Resolver: conflicting revisions return AMBIGUOUS_URL
  const matchedMulti = resolvePenpotLinks(
    [{ provider: "penpot", url: "https://design.penpot.app/#/workspace/p/file-A?board-id=board-X" }],
    tmpDir,
    tmpDir
  );
  assert.equal(matchedMulti[0]?.status, "AMBIGUOUS_URL");
  assert.ok(
    matchedMulti[0]?.errorDescription?.includes("Conflicting snapshot revisions"),
    "Conflicting revisions should return ambiguous status with description"
  );

  // Removing older conflicting revision resolves cleanly to SUCCESS with latest revision
  rmSync(snapV1, { force: true });
  const matchedSingle = resolvePenpotLinks(
    [{ provider: "penpot", url: "https://design.penpot.app/#/workspace/p/file-A?board-id=board-X" }],
    tmpDir,
    tmpDir
  );
  assert.equal(matchedSingle[0]?.status, "SUCCESS");
  assert.equal(matchedSingle[0]?.revn, 10);

  // Stale snapshot rejection: URL requires revn=15 but snapshot is revn=10
  const staleRes = resolvePenpotLinks(
    [{ provider: "penpot", url: "https://design.penpot.app/#/workspace/p/file-A?board-id=board-X&revn=15" }],
    tmpDir,
    tmpDir
  );
  assert.equal(staleRes[0]?.status, "AMBIGUOUS_URL");
  assert.ok(
    staleRes[0]?.errorDescription?.includes("stale"),
    "Stale snapshot should return AMBIGUOUS_URL with staleness description"
  );

  const mismatchedFile = resolvePenpotLinks(
    [{ provider: "penpot", url: "https://design.penpot.app/#/workspace/p/file-B?board-id=board-X" }],
    tmpDir,
    tmpDir
  );
  assert.equal(mismatchedFile[0]?.status, "API_UNAVAILABLE");

  // Page isolation: URL with page-id=page-2 must reject snapshot without matching pageId
  const mismatchedPage = resolvePenpotLinks(
    [{ provider: "penpot", url: "https://design.penpot.app/#/workspace/p/file-A?page-id=page-2&board-id=board-X" }],
    tmpDir,
    tmpDir
  );
  assert.equal(mismatchedPage[0]?.status, "API_UNAVAILABLE");
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}

console.log("nodesign penpot test ok");
