import assert from "node:assert/strict";
import { ANTIGRAVITY_MODELS, getAntigravityRequestModelId } from "../dist/antigravity/models.js";
import * as oauth from "../dist/antigravity/oauth.js";
import { streamAntigravity } from "../dist/antigravity/cloud-code-assist.js";

assert.equal(oauth.DEFAULT_ENDPOINT, "https://daily-cloudcode-pa.googleapis.com");
assert.equal(oauth.ENDPOINT_FALLBACKS[0], oauth.DEFAULT_ENDPOINT);
const clientHeaders = oauth.antigravityHeaders("test");
assert.match(clientHeaders["User-Agent"], /^antigravity\/2\.32\.1 /);
assert.equal(clientHeaders["X-Goog-Api-Client"], "google-cloud-sdk vscode/1.0");
assert.deepEqual(JSON.parse(clientHeaders["Client-Metadata"]), {
  ideType: "ANTIGRAVITY",
  platform: process.platform === "darwin" ? "MACOS" : process.platform === "win32" ? "WINDOWS" : "LINUX",
  pluginType: "GEMINI",
});

const catalog = { models: {
  "gemini-3.5-flash-extra-low": { displayName: "Gemini 3.5 Flash (Low)", model: "MODEL_PLACEHOLDER_M187" },
  "claude-opus-5-5-low": { displayName: "Claude Opus 5.5 (Low)", model: "MODEL_PLACEHOLDER_M26" },
  "claude-sonnet-5-5-low": { displayName: "Claude Sonnet 5.5 (Low)", model: "MODEL_PLACEHOLDER_M35" },
  "claude-opus-5-5-high": { displayName: "Claude Opus 5.5 (High)", model: "MODEL_PLACEHOLDER_M27" },
  "claude-sonnet-5-5-high": { displayName: "Claude Sonnet 5.5 (High)", model: "MODEL_PLACEHOLDER_M36" },
  "gemini-3.8-flash-tiered": { model: "MODEL_PLACEHOLDER_M322" },
  "gemini-4-argon": { displayName: "Gemini 4 Argon", model: "MODEL_PLACEHOLDER_M400" },
  "gemini-4-hydrogen": { displayName: "Gemini 4 Hydrogen", model: "MODEL_PLACEHOLDER_M410" },
} };
for (const id of Object.keys(catalog.models)) assert.equal(oauth.findDynamicModel(catalog, id)?.id, id);
assert.equal(oauth.findDynamicModel(catalog, "gemini-3.5-flash-low")?.id, "gemini-3.5-flash-extra-low");
assert.equal(oauth.findDynamicModel(catalog, "missing"), undefined);
assert.equal(oauth.lastMatchedModelDebug, undefined, "no stale Gemini match on later requests");
assert.match(oauth.lastAvailableModels, /gemini-3\.8-flash-tiered/, "include unlabeled catalog keys");
assert.equal(getAntigravityRequestModelId("claude-sonnet-5-5", "high"), "claude-sonnet-5-5-high");
assert.equal(getAntigravityRequestModelId("claude-sonnet-5-5", "max"), "claude-sonnet-5-5-high");
assert.equal(getAntigravityRequestModelId("claude-sonnet-5-5", "low"), "claude-sonnet-5-5-low");
assert.equal(getAntigravityRequestModelId("claude-opus-5-5", "high"), "claude-opus-5-5-high");
for (const version of ["3.8"]) {
  for (const effort of [undefined, "off", "low", "medium", "high", "xhigh", "max"]) {
    assert.equal(getAntigravityRequestModelId(`gemini-${version}-flash`, effort), `gemini-${version}-flash-tiered`);
  }
}
assert.equal(getAntigravityRequestModelId("gemini-3.8.flash", "medium"), "gemini-3.8-flash-tiered");
assert.equal(getAntigravityRequestModelId("gemini-4-argon", "high"), "gemini-4-argon-high");
assert.equal(getAntigravityRequestModelId("gemini-4-argon", "low"), "gemini-4-argon-low");
assert.equal(getAntigravityRequestModelId("gemini-4-argon", "medium"), "gemini-4-argon-medium");
assert.equal(getAntigravityRequestModelId("gemini-4-argon", "off"), "gemini-4-argon-low");
assert.equal(oauth.findDynamicModel(catalog, "gemini-4-argon-medium")?.id, "gemini-4-argon");
for (const effort of [undefined, "off", "low", "medium", "high", "xhigh", "max"]) {
  assert.equal(getAntigravityRequestModelId("gemini-4-hydrogen", effort), "gemini-4-hydrogen-sonar");
}
assert.equal(oauth.findDynamicModel(catalog, "gemini-4-hydrogen")?.id, "gemini-4-hydrogen");
const sonarCatalog = { models: { "gemini-4-hydrogen-sonar": { model: "MODEL_PLACEHOLDER_M578" } } };
assert.equal(oauth.findDynamicModel(sonarCatalog, "gemini-4-hydrogen")?.id, "gemini-4-hydrogen-sonar");
assert.equal(oauth.findDynamicModel(sonarCatalog, "gemini-4-hydrogen-high")?.id, "gemini-4-hydrogen-sonar");

const parameters = { type: "object", properties: {
  const: { type: "string", const: "ok" },
  choices: { type: "array", items: { anyOf: [
    { type: "string", const: "yes", $comment: "metadata" },
    { type: "string", const: "no" },
  ] } },
}, required: ["const"] };
const original = structuredClone(parameters);
const context = { messages: [{ role: "system", content: "Call check for OK", sections: { tools: "Use available tools" }, toolsAdded: [{ name: "check", parameters }] }, { role: "user", content: "OK" }] };
const options = { apiKey: JSON.stringify({ token: "test", projectId: "test" }) };
const originalFetch = globalThis.fetch;
let sent;
let rejectRequest = false;
let quotaReached = false;
let finishReason = "STOP";
globalThis.fetch = async (url, init) => {
  if (url.includes("loadCodeAssist")) return Response.json({ project: "test" });
  if (url.includes("fetchAvailableModels")) return Response.json(catalog);
  assert.ok(url.includes("streamGenerateContent"));
  sent = JSON.parse(init.body);
  const systemParts = sent.request.systemInstruction.parts.map((part) => part.text).join("\n");
  assert.doesNotMatch(systemParts, /Google DeepMind|You are Antigravity,/);
  assert.match(sent.request.systemInstruction.parts.at(-1).text, /Call check for OK/);
  assert.equal(sent.request.tools[0].functionDeclarations[0].name, sent.request.systemInstruction.parts.at(-1).text.includes("Now call next") ? "next" : "check");
  if (rejectRequest) return Response.json({ error: { message: 'Invalid JSON payload. Unknown name "unsupported"' } }, { status: 400 });
  if (quotaReached) return Response.json({ error: { message: "Project quota policy blocked this request" } }, { status: 429 });
  return new Response(`data: {"response":{"candidates":[{"content":{"parts":[{"text":"OK"}]},"finishReason":"${finishReason}"}]}}\n\n`);
};
try {
  for (const id of ["claude-sonnet-5-5", "claude-opus-5-5"]) {
    const result = await streamAntigravity(ANTIGRAVITY_MODELS.find(m => m.id === id), context, options).result();
    assert.equal(result.stopReason, "stop");
    assert.equal(sent.model, getAntigravityRequestModelId(id));
    const schema = sent.request.tools[0].functionDeclarations[0].parameters;
    assert.deepEqual(schema.properties.const, { type: "STRING", enum: ["ok"] });
    assert.deepEqual(schema.properties.choices.items.anyOf[0], { type: "STRING", enum: ["yes"] });
    assert.match(oauth.lastMatchedModelDebug, /Claude/);
  }
  for (const id of ["gemini-3.8-flash", "gemini-3.5-flash", "gemini-4-argon", "gemini-4-hydrogen"]) {
    await streamAntigravity(ANTIGRAVITY_MODELS.find(m => m.id === id), context, options).result();
    assert.equal(sent.model, id === "gemini-3.5-flash" ? "gemini-3.5-flash-extra-low" : id === "gemini-4-argon" || id === "gemini-4-hydrogen" ? id : `${id}-tiered`);
    assert.equal(sent.request.tools[0].functionDeclarations[0].parametersJsonSchema.properties.const.const, "ok");
  }
  const updatedContext = { messages: [...context.messages, { role: "system", content: "Now call next", toolsRemoved: [{ name: "check" }], toolsAdded: [{ name: "next", parameters }] }] };
  await streamAntigravity(ANTIGRAVITY_MODELS.find(m => m.id === "gemini-3.8-flash"), updatedContext, options).result();
  assert.match(sent.request.systemInstruction.parts.at(-1).text, /Now call next/);
  assert.deepEqual(sent.request.tools[0].functionDeclarations.map(tool => tool.name), ["next"]);
  const filteredContext = { messages: [{ role: "system", sections: { preamble: "omit preamble", docs: "omit docs", rules: "keep rules" }, toolsAdded: [{ name: "check", parameters }] }, { role: "user", content: "OK" }] };
  await streamAntigravity(ANTIGRAVITY_MODELS.find(m => m.id === "gemini-3.8-flash"), filteredContext, options).result();
  const filteredSystem = sent.request.systemInstruction.parts.map((part) => part.text).join("\n");
  assert.doesNotMatch(filteredSystem, /omit preamble|omit docs/);
  assert.match(filteredSystem, /keep rules/);
  rejectRequest = true;
  const result = await streamAntigravity(ANTIGRAVITY_MODELS[0], context, options).result();
  assert.equal(result.stopReason, "error");
  assert.match(result.errorMessage, /Unknown name "unsupported"/);
  rejectRequest = false;
  quotaReached = true;
  const quota = await streamAntigravity(ANTIGRAVITY_MODELS[0], context, options).result();
  assert.equal(quota.stopReason, "error");
  assert.match(quota.errorMessage, /Backend said: Project quota policy blocked this request/);
  assert.match(quota.errorMessage, /endpoint=/);
  assert.equal(oauth.readDiagnostics().lastStatus, 429);
  assert.equal(oauth.readDiagnostics().lastError, quota.errorMessage);
  quotaReached = false;
  finishReason = "MALFORMED_FUNCTION_CALL";
  const malformed = await streamAntigravity(ANTIGRAVITY_MODELS.find(m => m.id === "gemini-3.8-flash"), context, options).result();
  assert.equal(malformed.stopReason, "error");
  assert.match(malformed.errorMessage, /MALFORMED_FUNCTION_CALL/);
  assert.deepEqual(parameters, original, "conversion does not mutate caller schemas");
  finishReason = "STOP";

  // Replaying tool calls without thoughtSignature on Gemini 3+/4 injects skip_thought_signature_validator
  const toolCallContext = {
    messages: [
      { role: "user", content: "Run check" },
      {
        role: "assistant",
        provider: "other-provider",
        model: "other-model",
        content: [
          { type: "toolCall", id: "call_123", name: "check", arguments: {} },
        ],
      },
      { role: "toolResult", toolCallId: "call_123", toolName: "check", content: [{ type: "text", text: "done" }] },
    ],
  };
  await streamAntigravity(ANTIGRAVITY_MODELS.find(m => m.id === "gemini-4-hydrogen"), toolCallContext, options).result();
  assert.equal(sent.request.contents[1].parts[0].functionCall.name, "check");
  assert.equal(sent.request.contents[1].parts[0].thoughtSignature, "skip_thought_signature_validator", "Gemini 4 injects skip_thought_signature_validator for unsigned calls");

  // Replaying signed tool calls preserves the original signature
  const signedToolCallContext = {
    messages: [
      { role: "user", content: "Run check" },
      {
        role: "assistant",
        provider: "antigravity",
        model: "gemini-4-hydrogen",
        content: [
          { type: "toolCall", id: "call_456", name: "check", arguments: {}, thoughtSignature: "dGVzdC1zaWduYXR1cmU=" },
        ],
      },
      { role: "toolResult", toolCallId: "call_456", toolName: "check", content: [{ type: "text", text: "done" }] },
    ],
  };
  await streamAntigravity(ANTIGRAVITY_MODELS.find(m => m.id === "gemini-4-hydrogen"), signedToolCallContext, options).result();
  assert.equal(sent.request.contents[1].parts[0].thoughtSignature, "dGVzdC1zaWduYXR1cmU=", "valid thoughtSignature is preserved");

  // Claude does not get thoughtSignature injected
  await streamAntigravity(ANTIGRAVITY_MODELS.find(m => m.id === "claude-sonnet-5-5"), toolCallContext, options).result();
  assert.equal(sent.request.contents[1].parts[0].thoughtSignature, undefined, "Claude does not receive thoughtSignature");

  // Replay filtering mode converts unsigned tool calls to plain text observations
  process.env.ANTIGRAVITY_FILTER_UNSIGNED_TOOL_CALLS = "true";
  await streamAntigravity(ANTIGRAVITY_MODELS.find(m => m.id === "gemini-4-hydrogen"), toolCallContext, options).result();
  delete process.env.ANTIGRAVITY_FILTER_UNSIGNED_TOOL_CALLS;
  assert.match(sent.request.contents[1].parts[0].text, /omitted because its signature is unavailable/);
  assert.match(sent.request.contents[2].parts[0].text, /Observation from `check`:\ndone/);

  // Automatic retry with replay filtering when backend rejects with thought_signature error
  let rejectedOnce = true;
  globalThis.fetch = async (url, init) => {
    if (url.includes("loadCodeAssist")) return Response.json({ project: "test" });
    if (url.includes("fetchAvailableModels")) return Response.json(catalog);
    sent = JSON.parse(init.body);
    if (rejectedOnce) {
      rejectedOnce = false;
      return Response.json({ error: { message: "Function call is missing a thought_signature in functionCall parts." } }, { status: 400 });
    }
    return new Response(`data: {"response":{"candidates":[{"content":{"parts":[{"text":"OK_REPLAY_FILTERED"}]},"finishReason":"STOP"}]}}\n\n`);
  };
  const filteredRetryResult = await streamAntigravity(ANTIGRAVITY_MODELS.find(m => m.id === "gemini-4-hydrogen"), toolCallContext, options).result();
  assert.equal(filteredRetryResult.stopReason, "stop");
  assert.match(filteredRetryResult.content[0].text, /OK_REPLAY_FILTERED/);
  assert.match(sent.request.contents[1].parts[0].text, /omitted because its signature is unavailable/);
  assert.match(sent.request.contents[2].parts[0].text, /Observation from `check`:\ndone/);
} finally {
  globalThis.fetch = originalFetch;
}
console.log("Antigravity routing, schema and diagnostics checks passed");
