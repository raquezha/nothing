import { createAssistantMessageEventStream, type AssistantMessageEventStream } from "@earendil-works/pi-ai";
import {
	lastEndpoint,
	lastMatchedModelDebug,
	lastAvailableModels,
	setLastStatus,
	setLastEndpoint,
	setLastError,
	setLastProjectId,
	setLastResolvedRuntimeModel,
	setLastAvailableModels,
	endpointCandidates,
	safeError,
	sanitizeText,
	parseApiKey,
	antigravityEnv,
	antigravityHeaders,
	jsonOrTextError,
	loadCodeAssist,
	fetchAvailableRuntimeModel,
	DEFAULT_PROJECT_ID,
	nowRequestId,
} from "./oauth.js";
import { getAntigravityRequestModelId, PROVIDER_ID } from "./models.js";

const ANTIGRAVITY_SYSTEM_INSTRUCTION =
	"You are a coding assistant. Be concise, practical, and tool aware.";

const ANTIGRAVITY_NO_PREAMBLE_INSTRUCTION =
	'CRITICAL: NEVER output rule checks, formatting guidelines, constraint checklists (e.g. "No emdashes"), or your thinking/personality preambles in the final response. Output only the final response.';

const SKIP_THOUGHT_SIGNATURE_VALIDATOR = "skip_thought_signature_validator";

const base64SignaturePattern = /^[A-Za-z0-9+/]+={0,2}$/;
function isValidThoughtSignature(signature?: string): boolean {
	if (!signature || typeof signature !== "string" || signature.length === 0) return false;
	if (signature === SKIP_THOUGHT_SIGNATURE_VALIDATOR) return true;
	if (signature.length % 4 !== 0) return false;
	return base64SignaturePattern.test(signature);
}

function geminiRequiresThoughtSignature(runtimeModel: string): boolean {
	const lower = runtimeModel.toLowerCase();
	if (!lower.startsWith("gemini-")) return false;
	const match = lower.match(/^gemini-(\d+)/);
	if (match) {
		const major = Number.parseInt(match[1], 10);
		return major >= 3;
	}
	return false;
}

function extractThoughtSignature(part: any): string | undefined {
	if (!part || typeof part !== "object") return undefined;
	const sig = part.thoughtSignature || part.thought_signature || part.functionCall?.thoughtSignature || part.functionCall?.thought_signature;
	return typeof sig === "string" && sig.trim() ? sig.trim() : undefined;
}

function sanitizeSystemPrompt(text: string): string {
	return text
		.replace(
			/^You are a coding assistant running inside [^.]*\.\s*Help users inspect files, run commands, and modify code\./i,
			"You are a coding agent helping the user with their project.",
		)
		.replace(
			/running inside pi(?:-bolt)?,\s*a coding agent harness/gi,
			"running inside your development environment",
		)
		.replace(
			/inside pi(?:-bolt)?,\s*a coding agent harness/gi,
			"inside your development environment",
		)
		.replace(
			/(coding assistant )running inside pi(?:-bolt)?(?=[.,!?;:\s]|$)(?!\.\w)/gi,
			"$1running inside your development environment",
		)
		.replace(
			/(coding agent )inside pi(?:-bolt)?(?=[.,!?;:\s]|$)(?!\.\w)/gi,
			"$1inside your development environment",
		)
		.replace(/\bpractical,\s*and tool-aware\./gi, "practical, and tool aware.");
}

let _toolCallCounter = 0;

function sanitizeToolCallId(id: string, fallbackName?: string): string {
	const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, "_");
	// Cap ID length to 64 characters (matching yofriadi / API limitations)
	const capped = cleaned.slice(0, 64);
	return capped || `${fallbackName || "tool"}_${Date.now()}_${++_toolCallCounter}`;
}

function toolCallIdNeeded(modelId: string, runtimeModel: string): boolean {
	return modelId.startsWith("claude-") || modelId.startsWith("gpt-oss-") ||
		runtimeModel.startsWith("claude-") || runtimeModel.startsWith("gpt-oss-");
}

function asTextParts(content: unknown): any[] {
	if (typeof content === "string") return [{ text: sanitizeText(content) }];
	if (!Array.isArray(content)) return [];
	return content.flatMap<any>((item) => {
		if (!item || typeof item !== "object") return [];
		const block = item as any;
		if (block.type === "text") return [{ text: sanitizeText(block.text) }];
		if (block.type === "image") {
			const data = block.data || block.source?.data;
			const mimeType = block.mimeType || block.mediaType || block.source?.mediaType || "image/png";
			return data ? [{ inlineData: { mimeType, data } }] : [];
		}
		return [];
	});
}

function convertMessages(model: any, context: any, runtimeModel: string, filterUnsigned = false): any[] {
	const contents: any[] = [];
	const messages = Array.isArray(context.messages) ? context.messages : [];
	const requiresSig = geminiRequiresThoughtSignature(runtimeModel);
	const droppedToolCallIds = new Set<string>();

	for (const msg of messages) {
		if (msg.role === "user") {
			const parts = asTextParts(msg.content);
			if (parts.length) contents.push({ role: "user", parts });
		} else if (msg.role === "assistant") {
			const parts: any[] = [];
			const isSameModel = msg.provider === PROVIDER_ID && msg.model === model.id;
			let sawUnsignedCall = false;

			for (const block of msg.content || []) {
				if (block.type === "text" && String(block.text || "").trim()) {
					parts.push({ text: sanitizeText(block.text) });
				} else if (block.type === "thinking" && String(block.thinking || "").trim()) {
					if (isSameModel) {
						const sig = block.thinkingSignature || block.thoughtSignature;
						parts.push({
							thought: true,
							text: sanitizeText(block.thinking),
							...(sig && isValidThoughtSignature(sig) ? { thoughtSignature: sig } : {}),
						});
					}
				} else if (block.type === "toolCall") {
					const ownSig = block.thoughtSignature || block.thought_signature;
					const hasValidSig = Boolean(ownSig && isValidThoughtSignature(ownSig));

					if (requiresSig && filterUnsigned && !hasValidSig) {
						const callId = block.id || block.name;
						if (callId) droppedToolCallIds.add(callId);
						sawUnsignedCall = true;
					} else {
						const thoughtSignature = hasValidSig
							? ownSig
							: (requiresSig ? SKIP_THOUGHT_SIGNATURE_VALIDATOR : undefined);

						parts.push({
							functionCall: {
								name: block.name,
								args: block.arguments ?? {},
								...(toolCallIdNeeded(model.id, runtimeModel) ? { id: sanitizeToolCallId(block.id || "", block.name) } : {}),
							},
							...(thoughtSignature ? { thoughtSignature } : {}),
						});
					}
				}
			}
			if (!parts.length && sawUnsignedCall) {
				parts.push({ text: "[Earlier tool call omitted because its signature is unavailable.]" });
			}
			if (parts.length) contents.push({ role: "model", parts });
		} else if (msg.role === "toolResult") {
			const content = Array.isArray(msg.content) ? msg.content : [];
			const text = content.filter((c: any) => c.type === "text").map((c: any) => sanitizeText(c.text)).join("\n");
			const responseText = text || (msg.isError ? "Tool failed" : "");
			const imageParts = content
				.filter((c: any) => c.type === "image")
				.flatMap((c: any) => {
					const data = c.data || c.source?.data;
					const mimeType = c.mimeType || c.mediaType || c.source?.mediaType || "image/png";
					return data ? [{ inlineData: { mimeType, data } }] : [];
				});

			const isDropped = Boolean(
				(msg.toolCallId && droppedToolCallIds.has(msg.toolCallId)) ||
				(msg.toolName && droppedToolCallIds.has(msg.toolName))
			);

			if (isDropped) {
				const observationText = sanitizeText(`[Observation from \`${msg.toolName}\`:\n${responseText}]`);
				contents.push({ role: "user", parts: [{ text: observationText }, ...imageParts] });
			} else {
				const part: any = {
					functionResponse: {
						name: msg.toolName,
						response: msg.isError ? { error: responseText } : { output: responseText },
						...(toolCallIdNeeded(model.id, runtimeModel) ? { id: sanitizeToolCallId(msg.toolCallId || "", msg.toolName) } : {}),
					},
				};
				const last = contents[contents.length - 1];
				if (last?.role === "user" && last.parts?.some((p: any) => p.functionResponse)) {
					last.parts.push(part, ...imageParts);
				} else {
					contents.push({ role: "user", parts: [part, ...imageParts] });
				}
			}
		}
	}

	if (toolCallIdNeeded(model.id, runtimeModel)) {
		for (let index = 0; index < contents.length - 1; index += 1) {
			const turn = contents[index];
			if (turn?.role !== "model") continue;
			const callParts = turn.parts.filter((p: any) => p.functionCall);
			if (callParts.length === 0) continue;

			let nextTurn = contents[index + 1];
			if (!nextTurn || nextTurn.role !== "user") {
				nextTurn = { role: "user", parts: [] };
				contents.splice(index + 1, 0, nextTurn);
			}

			const responseParts = nextTurn.parts.filter((p: any) => p.functionResponse);
			const nonResponseParts = nextTurn.parts.filter((p: any) => !p.functionResponse);
			const existingIds = new Set(responseParts.map((p: any) => p.functionResponse.id).filter(Boolean));

			for (const callPart of callParts) {
				const callId = callPart.functionCall.id;
				if (callId && !existingIds.has(callId)) {
					responseParts.push({
						functionResponse: {
							name: callPart.functionCall.name,
							id: callId,
							response: { error: "Tool execution was interrupted before a result was recorded." },
						},
					});
					existingIds.add(callId);
				}
			}

			nextTurn.parts = [...responseParts, ...nonResponseParts];
		}
	}

	return contents;
}

function stripMetaSchema(schema: unknown): unknown {
	if (!schema || typeof schema !== "object") return schema;
	if (Array.isArray(schema)) return schema.map(stripMetaSchema);
	const omit = new Set(["$schema", "$id", "$anchor", "$dynamicAnchor", "$vocabulary", "$comment", "$defs", "definitions"]);
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(schema)) {
		if (!omit.has(key)) out[key] = stripMetaSchema(value);
	}
	return out;
}

function normalizeGoogleSchema(schema: unknown): unknown {
	if (!schema || typeof schema !== "object") return schema;
	if (Array.isArray(schema)) return schema.map(normalizeGoogleSchema);
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(schema)) {
		if (key === "properties" && value && typeof value === "object") {
			out[key] = Object.fromEntries(Object.entries(value).map(([name, property]) => [name, normalizeGoogleSchema(property)]));
		} else if (key === "const") out.enum = [value];
		else if (key === "type" && typeof value === "string") out[key] = value.toUpperCase();
		else out[key] = normalizeGoogleSchema(value);
	}
	return out;
}

function convertTools(tools: any[] | undefined, useLegacyParameters = false): any[] | undefined {
	if (!tools?.length) return undefined;
	return [
		{
			functionDeclarations: tools.map((tool) => {
				const parameters = stripMetaSchema(tool.parameters);
				return {
					name: tool.name,
					description: tool.description,
					...(useLegacyParameters
						? { parameters: normalizeGoogleSchema(parameters) }
						: { parametersJsonSchema: parameters }),
				};
			}),
		},
	];
}

function buildRequest(model: any, context: any, projectId: string, options: any, runtimeModel: string, filterUnsigned = false): any {
	const promptParts: string[] = context.systemPrompt ? [context.systemPrompt] : [];
	const sections = new Map<string, string>();
	const activeTools = new Map<string, any>((context.tools || []).map((tool: any) => [tool.name, tool]));
	for (const message of context.messages || []) {
		if (message.role !== "system") continue;
		const text = typeof message.content === "string" ? message.content : (message.content || []).filter((part: any) => part.type === "text").map((part: any) => part.text).join("\n");
		if (text) promptParts.push(text);
		for (const [name, value] of Object.entries(message.sections || {})) {
			if (value === null) sections.delete(name);
			else sections.set(name, String(value));
		}
		for (const tool of message.toolsRemoved || []) activeTools.delete(tool.name);
		for (const tool of message.toolsAdded || []) activeTools.set(tool.name, tool);
	}
	// shortcut: Cloud Code Assist rejects Pi's preamble and docs with 429; remove when the backend accepts them.
	const rawSystemPrompt = [...promptParts, ...[...sections].filter(([name]) => name !== "preamble" && name !== "docs").map(([, value]) => value)].filter(Boolean).join("\n\n");
	const systemPrompt = rawSystemPrompt ? sanitizeSystemPrompt(rawSystemPrompt) : "";
	const request: any = {
		contents: convertMessages(model, context, runtimeModel, filterUnsigned),
		systemInstruction: {
			role: "user",
			parts: [
				{ text: ANTIGRAVITY_SYSTEM_INSTRUCTION },
				{ text: ANTIGRAVITY_NO_PREAMBLE_INSTRUCTION },
				...(systemPrompt ? [{ text: sanitizeText(systemPrompt) }] : [])
			],
		},
	};
	const generationConfig: any = {};
	if (options?.temperature !== undefined) generationConfig.temperature = options.temperature;
	if (options?.maxTokens !== undefined) generationConfig.maxOutputTokens = options.maxTokens;
	else generationConfig.maxOutputTokens = Math.min(65536, model.maxTokens || 65536);

	// Thinking Config: Antigravity model IDs already encode their thinking variant in runtimeModel
	// (e.g. claude-sonnet-5-5-low or gemini-3.5-flash-low). Sending thinkingConfig explicitly is rejected by the API.
	
	if (Object.keys(generationConfig).length) request.generationConfig = generationConfig;
	const tools = convertTools([...activeTools.values()], model.id.startsWith("claude-"));
	if (tools) {
		request.tools = tools;
		if (model.id.startsWith("claude-")) {
			request.toolConfig = options?.toolChoice
				? {
						functionCallingConfig: {
							mode: options.toolChoice === "none" ? "NONE" : options.toolChoice === "any" ? "ANY" : "AUTO",
						},
					}
				: {
						functionCallingConfig: {
							mode: "VALIDATED",
						},
					};
		} else if (options?.toolChoice) {
			request.toolConfig = {
				functionCallingConfig: {
					mode: options.toolChoice === "none" ? "NONE" : options.toolChoice === "any" ? "ANY" : "AUTO",
				},
			};
		}
	}
	if (options?.sessionId) request.sessionId = options.sessionId;
	const payload: any = { project: projectId, model: runtimeModel, request, requestType: "agent", userAgent: "antigravity", requestId: nowRequestId() };
	
	return payload;
}

function mapStopReason(reason: string | undefined): "stop" | "length" | "toolUse" | "error" {
	if (reason === "STOP") return "stop";
	if (reason === "MAX_TOKENS") return "length";
	return reason ? "error" : "stop";
}

function friendlyAntigravityError(status: number | undefined, text: string): string {
	const msg = jsonOrTextError(text);
	if (status === 400) {
		if (/API key not valid|API_KEY_INVALID/i.test(msg)) return "Antigravity login expired or credentials are invalid. Next: run /login antigravity, then retry.";
		if (/Invalid JSON payload|Unknown name/i.test(msg)) return `Antigravity request format was rejected by the backend. Backend said: ${msg}`;
		if (/Request contains an invalid argument/i.test(msg)) return "Antigravity rejected this request. Next: retry once; if it keeps failing, switch models or re-login.";
		return `Bad request from Antigravity. Next: retry once, then run /login antigravity if it keeps failing. Backend said: ${msg}`;
	}
	if (status === 401) {
		return "Antigravity authentication failed. Next: run /login antigravity, then retry.";
	}
	if (status === 403) {
		if (/permission|forbidden|access/i.test(msg)) return "Antigravity access was denied for this account or project. Next: try another model, re-login, or use an account with access.";
		return `Antigravity denied this request. Next: re-login or try another model. Backend said: ${msg}`;
	}
	if (status === 404) {
		if (/Requested entity was not found/i.test(msg)) return "This model is not available right now. Next: switch to gemini-3.8-flash, gemini-4-hydrogen, gemini-3.5-flash, gemini-3.1-pro, or another working model.";
		return `Antigravity could not find the requested resource. Next: retry or switch models. Backend said: ${msg}`;
	}
	if (status === 408) {
		return "Antigravity timed out. Next: retry the same request.";
	}
	if (status === 409) {
		return "Antigravity reported a conflict for this request. Next: retry once or start a new chat session.";
	}
	if (status === 429) {
		const wait = msg.match(/Resets? in ([^.\n]+)/i)?.[1]?.trim();
		if (/Individual quota reached/i.test(msg)) return `Quota reached. Please wait ${wait || "for reset"}. Next: switch models or try again after reset. Backend said: ${msg}`;
		if (/quota/i.test(msg)) return `Quota reached.${wait ? ` Please wait ${wait}.` : ""} Next: switch models or retry later. Backend said: ${msg}`;
		return `Rate limited by Antigravity. Next: wait a bit and retry.${wait ? ` Reset: ${wait}.` : ""}`;
	}
	if (status === 500) {
		return "Antigravity had an internal server error. Next: retry in a moment or switch models.";
	}
	if (status === 502) {
		return "Antigravity returned a bad gateway error. Next: retry in a moment.";
	}
	if (status === 503) {
		if (/No capacity available/i.test(msg)) return "This model has no capacity right now. Next: retry later or switch to another model.";
		return "Antigravity is temporarily unavailable. Next: retry in a moment or switch models.";
	}
	if (status === 504) {
		return "Antigravity timed out upstream. Next: retry in a moment.";
	}
	return msg;
}

function createOutput(model: any): any {
	return {
		role: "assistant",
		content: [],
		api: "antigravity-api",
		provider: PROVIDER_ID,
		model: model.id,
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
		stopReason: "stop",
		timestamp: Date.now(),
	};
}

async function streamResponse(response: Response, stream: AssistantMessageEventStream, output: any): Promise<boolean> {
	if (!response.body) throw new Error("No response body");
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	let started = false;
	let currentBlock: any = null;
	let hasContent = false;
	let turnThoughtSignature: string | undefined;
	const blocks = output.content;
	const blockIndex = () => blocks.length - 1;
	const ensureStarted = () => {
		if (!started) {
			stream.push({ type: "start", partial: output });
			started = true;
		}
	};
	const finishCurrent = () => {
		if (!currentBlock) return;
		if (currentBlock.type === "text") stream.push({ type: "text_end", contentIndex: blockIndex(), content: currentBlock.text, partial: output });
		else if (currentBlock.type === "thinking") stream.push({ type: "thinking_end", contentIndex: blockIndex(), content: currentBlock.thinking, partial: output });
		currentBlock = null;
	};

	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		buffer += decoder.decode(value, { stream: true });
		const lines = buffer.split("\n");
		buffer = lines.pop() || "";
		for (const line of lines) {
			if (!line.startsWith("data:")) continue;
			const json = line.slice(5).trim();
			if (!json || json === "[DONE]") continue;
			let chunk: any;
			try {
				chunk = JSON.parse(json);
			} catch {
				continue;
			}
			if (chunk.error) throw new Error(chunk.error.message || JSON.stringify(chunk.error));
			const responseData = chunk.response || chunk;
			const candidate = responseData.candidates?.[0];
			if (candidate?.finishReason && mapStopReason(candidate.finishReason) === "error") {
				throw new Error(`Antigravity response stopped with ${candidate.finishReason}`);
			}
			for (const part of candidate?.content?.parts || []) {
				const sig = extractThoughtSignature(part);
				if (sig) turnThoughtSignature = sig;

				if (part.text !== undefined) {
					hasContent = true;
					const isThinking = part.thought === true;
					const type = isThinking ? "thinking" : "text";
					if (!currentBlock || currentBlock.type !== type) {
						finishCurrent();
						currentBlock = isThinking ? { type: "thinking", thinking: "", thinkingSignature: undefined } : { type: "text", text: "" };
						blocks.push(currentBlock);
						ensureStarted();
						stream.push({ type: isThinking ? "thinking_start" : "text_start", contentIndex: blockIndex(), partial: output });
					}
					if (isThinking) {
						currentBlock.thinking += part.text;
						if (sig) currentBlock.thinkingSignature = sig;
						stream.push({ type: "thinking_delta", contentIndex: blockIndex(), delta: part.text, partial: output });
					} else {
						currentBlock.text += part.text;
						if (sig) currentBlock.textSignature = sig;
						stream.push({ type: "text_delta", contentIndex: blockIndex(), delta: part.text, partial: output });
					}
				}
				if (part.functionCall) {
					hasContent = true;
					finishCurrent();
					const rawId = part.functionCall.id || "";
					const callSig = sig || turnThoughtSignature;
					const toolCall = {
						type: "toolCall" as const,
						id: sanitizeToolCallId(rawId, part.functionCall.name),
						name: part.functionCall.name || "",
						arguments: part.functionCall.args || {},
						...(callSig ? { thoughtSignature: callSig } : {}),
					};
					blocks.push(toolCall);
					ensureStarted();
					stream.push({ type: "toolcall_start", contentIndex: blockIndex(), partial: output });
					stream.push({ type: "toolcall_delta", contentIndex: blockIndex(), delta: JSON.stringify(toolCall.arguments), partial: output });
					stream.push({ type: "toolcall_end", contentIndex: blockIndex(), toolCall, partial: output });
				}
			}
			if (candidate?.finishReason) output.stopReason = blocks.some((b: any) => b.type === "toolCall") ? "toolUse" : mapStopReason(candidate.finishReason);
			if (responseData.usageMetadata) {
				const prompt = responseData.usageMetadata.promptTokenCount || 0;
				const cacheRead = responseData.usageMetadata.cachedContentTokenCount || 0;
				output.usage.input = prompt - cacheRead;
				output.usage.output = (responseData.usageMetadata.candidatesTokenCount || 0) + (responseData.usageMetadata.thoughtsTokenCount || 0);
				output.usage.cacheRead = cacheRead;
				output.usage.totalTokens = responseData.usageMetadata.totalTokenCount || 0;

				// Cost tracking math (critical for notrace dashboard UI)
				let inCost = 0, outCost = 0, cacheCost = 0;
				const m = (output.model || "").toLowerCase();
				if (m.includes("pro")) {
					inCost = 1.25; outCost = 5.0; cacheCost = 0.31;
				} else {
					inCost = 0.075; outCost = 0.3; cacheCost = 0.018;
				}
				output.usage.cost.input = output.usage.input * inCost / 1000000;
				output.usage.cost.output = output.usage.output * outCost / 1000000;
				output.usage.cost.cacheRead = output.usage.cacheRead * cacheCost / 1000000;
				output.usage.cost.cacheWrite = 0;
				output.usage.cost.total = output.usage.cost.input + output.usage.cost.output + output.usage.cost.cacheRead;
			}
		}
	}
	finishCurrent();
	return hasContent;
}

export function streamAntigravity(model: any, context: any, options?: any): any {
	const stream = createAssistantMessageEventStream();
	void (async () => {
		const output = createOutput(model);
		try {
			const creds = parseApiKey(options?.apiKey);
			const warmedProject = await loadCodeAssist(creds.token);
			const projectId = antigravityEnv("PROJECT_ID")?.trim() || warmedProject || creds.projectId || DEFAULT_PROJECT_ID;
			setLastProjectId(projectId);
			// Dynamic effort-based model routing
			const effort = options?.reasoning ?? "off";
			const baseRuntimeModel = antigravityEnv("RUNTIME_MODEL")?.trim() || getAntigravityRequestModelId(model.id, effort);
			
			const discovered = await fetchAvailableRuntimeModel(creds.token, projectId, baseRuntimeModel);
			const runtimeModel = discovered?.id ?? baseRuntimeModel;
			
			setLastResolvedRuntimeModel(runtimeModel);

			let filterUnsigned = antigravityEnv("FILTER_UNSIGNED_TOOL_CALLS") === "true";
			let body = JSON.stringify(buildRequest(model, context, projectId, options || {}, runtimeModel, filterUnsigned));
			
			// Claude interleaving beta header if using a Claude reasoning model
			const isClaudeReasoning = model.id.startsWith("claude-") && model.reasoning;
			const requestHeaders: Record<string, string> = {
				...antigravityHeaders(creds.token),
				...(isClaudeReasoning ? { "anthropic-beta": "interleaved-thinking-2025-05-14" } : {}),
			};

			let response: Response | undefined;
			let lastText = "";
			let received = false;

			// Empty-stream retry loop (up to 2 retries with backoff)
			for (let emptyAttempt = 0; emptyAttempt <= 2; emptyAttempt++) {
				if (options?.signal?.aborted) throw new Error("Request was aborted");
				if (emptyAttempt > 0) {
					const delay = 500 * Math.pow(2, emptyAttempt - 1);
					await new Promise((res) => setTimeout(res, delay));
				}

				for (const endpoint of endpointCandidates()) {
					setLastEndpoint(endpoint);
					response = await fetch(`${endpoint}/v1internal:streamGenerateContent?alt=sse`, {
						method: "POST",
						headers: requestHeaders,
						body,
						signal: options?.signal,
					});
					setLastStatus(response.status);
					if (response.ok) break;
					lastText = await response.text();
					if (response.status === 400 && !filterUnsigned && /thought_signature/i.test(lastText)) {
						filterUnsigned = true;
						body = JSON.stringify(buildRequest(model, context, projectId, options || {}, runtimeModel, true));
						continue;
					}
					if (response.status === 429) break;
					if (response.status === 404 && !discovered && lastAvailableModels) break;
					if (![403, 404, 500, 502, 503, 504].includes(response.status)) break;
				}

				if (!response || !response.ok) {
					const friendly = friendlyAntigravityError(response?.status, lastText);
					throw new Error(`Antigravity API error (${response?.status ?? "no response"}, endpoint=${lastEndpoint || "unknown"}, client=${requestHeaders["User-Agent"]}, project=${projectId}, runtimeModel=${runtimeModel}, matched=${lastMatchedModelDebug || "none"}, available=${lastAvailableModels || "unknown"}): ${friendly}`);
				}

				// Reset output contents before retry
				output.content = [];
				output.usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
				output.stopReason = "stop";

				received = await streamResponse(response, stream, output);
				if (received) break;
			}

			if (!received) throw new Error("Antigravity API returned an empty response");
			stream.push({ type: "done", reason: output.stopReason, message: output });
			stream.end();
		} catch (error) {
			output.stopReason = options?.signal?.aborted ? "aborted" : "error";
			output.errorMessage = safeError(error);
			setLastError(output.errorMessage);
			stream.push({ type: "error", reason: output.stopReason, error: output });
			stream.end();
		}
	})();
	return stream;
}
