// ../adapters/deepseek-harness/src/index.ts
import { createHash, randomUUID } from "node:crypto";
import { existsSync as existsSync2, mkdirSync, readFileSync as readFileSync2, renameSync, statSync as statSync2, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path2 from "node:path";

// ../adapters/runtime/src/index.ts
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
var HOST_PROTOCOL_VERSION = "1.0";
var HOST_PROTOCOL_MAJOR = HOST_PROTOCOL_VERSION.split(".")[0];
var ASSAY_CLI_PACKAGE_NAME = "@makemehero008/assay";
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function defaultReadText(file) {
  return readFileSync(file, "utf8");
}
function isJsEntry(file) {
  return /\.(?:js|mjs|cjs)$/i.test(file);
}
function readProjectCliConfig(options) {
  if (options.projectConfig !== void 0) return options.projectConfig;
  const file = options.configFile ?? (options.projectRoot && options.hostId ? path.join(options.projectRoot, ".assay", `${options.hostId}.json`) : null);
  if (!file) return null;
  try {
    const parsed = JSON.parse((options.readText ?? defaultReadText)(file));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
function resolveFromProjectConfig(config) {
  if (config === null) return null;
  const rawCommand = config.assay_command;
  if (rawCommand !== void 0 && rawCommand !== null) {
    if (Array.isArray(rawCommand) && rawCommand.length > 0 && rawCommand.every((part) => typeof part === "string" && part.length > 0)) {
      const parts = rawCommand.map(String);
      return {
        source: "project-config",
        command: parts[0],
        args: parts.slice(1),
        detail: `project config assay_command (${parts.join(" ")})`
      };
    }
  }
  const rawCli = config.assay_cli;
  if (typeof rawCli === "string" && rawCli.trim().length > 0) {
    const cli = rawCli.trim();
    if (isJsEntry(cli)) {
      const node = typeof config.node === "string" && config.node.trim().length > 0 ? config.node.trim() : process.execPath;
      return {
        source: "project-config",
        command: node,
        args: [cli],
        detail: `project config assay_cli (${cli})`
      };
    }
    return {
      source: "project-config",
      command: cli,
      args: [],
      detail: `project config assay_cli (${cli})`
    };
  }
  return null;
}
function bundledFromPackageDir(packageDir, exists, readText, cliPackageName) {
  const manifestPath = path.join(packageDir, "package.json");
  if (!exists(manifestPath)) return null;
  try {
    const manifest = JSON.parse(readText(manifestPath));
    if (!isRecord(manifest)) return null;
    const binField = manifest.bin;
    let bin = null;
    if (typeof binField === "string") bin = binField;
    else if (isRecord(binField) && typeof binField.assay === "string") bin = binField.assay;
    const entry = path.resolve(packageDir, bin ?? path.join("dist", "assay.js"));
    if (!exists(entry)) return null;
    const version = typeof manifest.version === "string" ? manifest.version : null;
    return {
      source: "bundled",
      command: process.execPath,
      args: [entry],
      version,
      detail: `${cliPackageName}@${version ?? "unknown"} (${entry})`
    };
  } catch {
    return null;
  }
}
function resolveBundled(options) {
  const exists = options.exists ?? existsSync;
  const readText = options.readText ?? defaultReadText;
  const cliPackageName = options.cliPackageName ?? ASSAY_CLI_PACKAGE_NAME;
  const explicit = options.bundledCliPath?.trim();
  if (explicit) {
    const resolved = path.resolve(explicit);
    if (isJsEntry(resolved)) {
      if (!exists(resolved)) return null;
      return {
        source: "bundled",
        command: process.execPath,
        args: [resolved],
        version: null,
        detail: `bundled CLI (${resolved})`
      };
    }
    return bundledFromPackageDir(resolved, exists, readText, cliPackageName);
  }
  const adapterDir = options.adapterDir ?? path.dirname(fileURLToPath(import.meta.url));
  try {
    const requireFromAdapter = createRequire(path.join(path.resolve(adapterDir), "index.js"));
    const manifestPath = requireFromAdapter.resolve(`${cliPackageName}/package.json`);
    return bundledFromPackageDir(path.dirname(manifestPath), exists, readText, cliPackageName);
  } catch {
    return null;
  }
}
function parseWindowsShimEntry(shimPath, readText) {
  try {
    const content = readText(shimPath);
    const match = content.match(/"%~dp0\\([^"]+\.(?:js|mjs|cjs))"/i) ?? content.match(/%dp0%\\([^"\r\n]+\.(?:js|mjs|cjs))/i);
    if (!match || !match[1]) return null;
    return path.resolve(path.dirname(shimPath), match[1].replace(/\\/g, path.sep));
  } catch {
    return null;
  }
}
function resolveFromPath(options) {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const exists = options.exists ?? existsSync;
  const readText = options.readText ?? defaultReadText;
  const rawPath = env.PATH ?? env.Path ?? "";
  if (rawPath.length === 0) return null;
  const names = platform === "win32" ? ["assay.cmd", "assay.exe", "assay.bat", "assay"] : ["assay"];
  for (const dir of rawPath.split(path.delimiter)) {
    const trimmed = dir.trim().replace(/^"+|"+$/g, "");
    if (trimmed.length === 0) continue;
    for (const name2 of names) {
      const candidate = path.join(trimmed, name2);
      if (!exists(candidate)) continue;
      if (platform === "win32" && /\.(?:cmd|bat)$/i.test(candidate)) {
        const entry = parseWindowsShimEntry(candidate, readText);
        if (entry && exists(entry)) {
          return {
            source: "path",
            command: process.execPath,
            args: [entry],
            detail: `PATH shim ${candidate} -> ${entry}`
          };
        }
      } else if (isJsEntry(candidate)) {
        return {
          source: "path",
          command: process.execPath,
          args: [candidate],
          detail: `PATH ${candidate}`
        };
      }
      return { source: "path", command: candidate, args: [], detail: `PATH ${candidate}` };
    }
  }
  return null;
}
function resolveAssayCli(options = {}) {
  return resolveFromProjectConfig(readProjectCliConfig(options)) ?? resolveBundled(options) ?? resolveFromPath(options);
}
function quoteWindowsArg(value) {
  return /[\s"]/u.test(value) ? `"${value.replaceAll('"', '\\"')}"` : value;
}
function runAssayCli(cli, args, options = {}) {
  return new Promise((resolve) => {
    const spawnImpl = options.spawnImpl ?? spawn;
    const platform = options.platform ?? process.platform;
    const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 12e4;
    const maxOutputChars = options.maxOutputChars ?? 8e6;
    const [bin, ...prefixArgs] = [cli.command, ...cli.args];
    if (!bin) {
      resolve({ code: null, stdout: "", stderr: "", error: "empty Assay command" });
      return;
    }
    let child;
    try {
      const needsCmdShim = platform === "win32" && !/\.exe$/i.test(bin);
      if (needsCmdShim) {
        const line = [bin, ...prefixArgs, ...args].map(quoteWindowsArg).join(" ");
        child = spawnImpl((options.env ?? process.env).ComSpec ?? "cmd.exe", ["/d", "/s", "/c", line], {
          cwd: options.cwd,
          env: options.env,
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true
        });
      } else {
        child = spawnImpl(bin, [...prefixArgs, ...args], {
          cwd: options.cwd,
          env: options.env,
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true
        });
      }
    } catch (error) {
      resolve({ code: null, stdout: "", stderr: "", error: error instanceof Error ? error.message : String(error) });
      return;
    }
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timer;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer !== void 0) clearTimeout(timer);
      resolve(result);
    };
    const kill = () => {
      try {
        child.kill();
      } catch {
      }
    };
    timer = setTimeout(() => {
      kill();
      finish({ code: null, stdout, stderr, error: `timeout after ${timeoutMs}ms`, timedOut: true });
    }, timeoutMs);
    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
      if (stdout.length + stderr.length > maxOutputChars) {
        kill();
        finish({ code: null, stdout, stderr, error: "output limit exceeded" });
      }
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
      if (stdout.length + stderr.length > maxOutputChars) {
        kill();
        finish({ code: null, stdout, stderr, error: "output limit exceeded" });
      }
    });
    child.once("error", (error) => {
      finish({ code: null, stdout, stderr, error: error.message });
    });
    child.once("close", (code) => {
      finish({ code, stdout, stderr });
    });
    try {
      child.stdin?.end(options.inputText ?? void 0);
    } catch {
    }
  });
}
function parseLastJsonLine(stdout) {
  const lines = stdout.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    try {
      return JSON.parse(lines[index]);
    } catch {
    }
  }
  return null;
}
function protocolVersionOf(payload) {
  if (!isRecord(payload)) return null;
  return typeof payload.protocol_version === "string" && payload.protocol_version.length > 0 ? payload.protocol_version : null;
}
function isProtocolCompatible(payload, expectedMajor = HOST_PROTOCOL_MAJOR) {
  const version = protocolVersionOf(payload);
  return version !== null && version.split(".")[0] === expectedMajor;
}
function parseJudgeOutput(content) {
  const trimmed = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  let parsed = null;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        parsed = null;
      }
    }
  }
  if (!isRecord(parsed)) return { error: "\u8BC4\u5BA1\u8F93\u51FA\u4E0D\u662F\u6709\u6548 JSON" };
  const result = typeof parsed.result === "string" ? parsed.result.trim().toUpperCase() : "";
  if (result !== "PASS" && result !== "FAIL" && result !== "UNKNOWN") {
    return { error: `\u8BC4\u5BA1 result \u975E\u6CD5\uFF1A${String(parsed.result)}` };
  }
  const reason = typeof parsed.reason === "string" ? parsed.reason.trim() : "";
  if (reason.length === 0) return { error: "\u8BC4\u5BA1\u7F3A\u5C11 reason" };
  const evidenceRefs = Array.isArray(parsed.evidence_refs) ? parsed.evidence_refs.filter((ref) => typeof ref === "string").map((ref) => ref.trim()).filter((ref) => ref.length > 0) : [];
  return {
    verdict: {
      result: result === "FAIL" ? "FAILED" : result,
      reason,
      evidence_refs: evidenceRefs
    }
  };
}
async function runJudgeRoundTrip(options) {
  const request = options.request;
  if (!isRecord(request) || typeof request.system_prompt !== "string" || typeof request.user_prompt !== "string" || typeof request.evidence_digest !== "string") {
    throw new Error("Assay JUDGE_REQUIRED \u7F3A\u5C11\u6709\u6548\u7684 judge_request");
  }
  const maxAttempts = Number.isFinite(options.maxAttempts) && options.maxAttempts > 0 ? options.maxAttempts : 2;
  const maxTokens = options.maxTokens ?? 8192;
  let lastError = "\u672A\u77E5\u9519\u8BEF";
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const suffix = attempt === 0 ? "" : `

\u3010\u4E0A\u6B21\u8F93\u51FA\u672A\u901A\u8FC7\u683C\u5F0F\u6821\u9A8C\uFF1A${lastError}\u3011\u672C\u6B21\u5FC5\u987B\u53EA\u8F93\u51FA\u4E00\u4E2A\u5408\u6CD5 JSON \u5BF9\u8C61\uFF0C\u4E0D\u8981\u8F93\u51FA Markdown \u4EE3\u7801\u5757\u6216\u989D\u5916\u89E3\u91CA\u3002`;
    const content = await options.callModel({
      system: request.system_prompt,
      user: request.user_prompt,
      suffix,
      maxTokens
    });
    const parsed = parseJudgeOutput(content);
    if (parsed.verdict) {
      return {
        result: parsed.verdict.result,
        reason: parsed.verdict.reason,
        evidence_refs: parsed.verdict.evidence_refs,
        evidence_digest: request.evidence_digest,
        model: options.model
      };
    }
    lastError = parsed.error ?? "\u8F93\u51FA\u683C\u5F0F\u65E0\u6548";
  }
  throw new Error(
    `\u8BC4\u5BA1\u6A21\u578B${maxAttempts === 2 ? "\u4E24\u6B21" : `${maxAttempts}\u6B21`}\u8F93\u51FA\u5747\u672A\u901A\u8FC7\u683C\u5F0F\u6821\u9A8C\uFF1A${lastError}`
  );
}

// ../adapters/deepseek-harness/src/index.ts
var name = "assay-deepseek-harness";
var inject = [];
var HOST = "deepseek-harness";
var ADAPTER_VERSION = "0.1.0";
var ADAPTER_NAME = "@assay/adapter-deepseek-harness";
var DEFAULT_TIMEOUT_SECONDS = 120;
var DEFAULT_ANSWER_VERIFY_TIMEOUT_SECONDS = 60;
var ANSWER_GATE_SKIP_CACHE_TTL_MS = 5 * 60 * 1e3;
var DETERMINISTIC_ANSWER_SKIP_CODES = /* @__PURE__ */ new Set([
  "CONFIG_NOT_FOUND",
  "INVALID_CONFIG",
  "WORKSPACE_INVALID",
  "WORKSPACE_OUTSIDE_ROOTS"
]);
var MAX_FEEDBACK_CHARS = 6e3;
var WORKBENCH_ROUTE_PATH = "/api/assay-workbench/overview";
var ASSAY_SETTINGS_ROUTE_PATH = "/api/assay-settings";
var WORKBENCH_PROJECTS_FILE = "projects.json";
var JUDGE_SETTINGS_FILE = "judge-settings.json";
var JUDGE_PROBE_TIMEOUT_MS = 15e3;
var JUDGE_CALL_TIMEOUT_MS = 6e4;
var JUDGE_MAX_TOKENS = 8192;
var JUDGE_PROBE_MAX_TOKENS = 2048;
var WORKBENCH_MAX_PROJECTS = 100;
var WORKBENCH_QUESTION_PREVIEW_CHARS = 500;
var WORKBENCH_SUMMARY_CHARS = 500;
var WORKBENCH_CACHE_TTL_MS = 5e3;
var WORKBENCH_CACHE_MAX_ENTRIES = 200;
var WORKBENCH_MAX_CONCURRENCY = 4;
var WORKBENCH_QUERY_TIMEOUT_SECONDS = 20;
var WORKBENCH_CLI_LIMIT = 500;
var WORKBENCH_DEFAULT_LIMIT = 100;
var WORKBENCH_SEARCH_MAX_CHARS = 200;
var WORKBENCH_QUERY_RANGES = ["today", "7d", "30d", "all"];
var WORKBENCH_STATUSES = ["PASS", "FAILED", "UNKNOWN"];
var WORKBENCH_KINDS = ["pack", "answer", "gate_fault", "conflict", "refused"];
var READ_ONLY_TOOL_NAMES = /* @__PURE__ */ new Set([
  "read",
  "read_image",
  "glob",
  "grep",
  "skill",
  "web_search",
  "web_fetch",
  "list_mcp_resources",
  "list_mcp_resource_templates",
  "read_mcp_resource",
  "ask_user_question"
]);
function isRecord2(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}
function normalize(value) {
  if (Array.isArray(value)) return value.map(normalize);
  if (isRecord2(value)) {
    const entries = Object.entries(value).filter(([, item]) => item !== void 0).sort(([left], [right]) => left.localeCompare(right));
    return Object.fromEntries(entries.map(([key, item]) => [key, normalize(item)]));
  }
  return value;
}
function sha256(value) {
  const input = typeof value === "string" ? value : JSON.stringify(normalize(value));
  return `sha256:${createHash("sha256").update(input).digest("hex")}`;
}
function defaultLogger() {
  return {
    info: (message) => console.info(message),
    warn: (message) => console.warn(message)
  };
}
function versionTuple(value) {
  const match = value.match(/\b(\d+(?:\.\d+)*)\b/);
  if (!match?.[1]) return null;
  return match[1].split(".").map((part) => Number(part));
}
function isVersionSupported(version, range) {
  const current = versionTuple(version);
  const minimum = versionTuple(range.min);
  const maximum = versionTuple(range.max_exclusive);
  if (current === null || minimum === null || maximum === null) return false;
  const width = Math.max(current.length, minimum.length, maximum.length);
  const pad = (parts) => [...parts, ...new Array(width - parts.length).fill(0)];
  const cur = pad(current);
  const min = pad(minimum);
  const max = pad(maximum);
  const compare = (left, right) => {
    for (let index = 0; index < width; index += 1) {
      const l = left[index];
      const r = right[index];
      if (l !== r) return l - r;
    }
    return 0;
  };
  return compare(cur, min) >= 0 && compare(cur, max) < 0;
}
function resolveConfigPath(cwd, explicitPath) {
  const explicit = explicitPath?.trim();
  if (explicit) return path2.resolve(cwd, explicit);
  const candidate = path2.join(cwd, ".assay", "deepseek-harness.json");
  return existsSync2(candidate) ? candidate : null;
}
function loadDshConfig(cwd, explicitPath, logger = defaultLogger()) {
  const file = resolveConfigPath(cwd, explicitPath);
  if (file === null || !existsSync2(file)) return null;
  try {
    const raw = JSON.parse(readFileSync2(file, "utf8"));
    if (!isRecord2(raw)) throw new Error("config must be a JSON object");
    const rawCommand = raw.assay_command;
    let assayCommand = null;
    if (rawCommand !== void 0 && rawCommand !== null) {
      if (!Array.isArray(rawCommand) || rawCommand.length === 0 || !rawCommand.every((part) => typeof part === "string" && part.length > 0)) {
        throw new Error("assay_command must be a non-empty list of strings");
      }
      assayCommand = rawCommand.map(String);
    }
    const rawRange = raw.dsh_version_range;
    let versionRange = null;
    if (rawRange !== void 0 && rawRange !== null) {
      if (!isRecord2(rawRange)) throw new Error("dsh_version_range must be an object");
      if (typeof rawRange.min !== "string" || typeof rawRange.max_exclusive !== "string") {
        throw new Error("dsh_version_range requires string min and max_exclusive");
      }
      versionRange = { min: rawRange.min, max_exclusive: rawRange.max_exclusive };
    }
    const mode = String(raw.mode ?? "audit");
    if (mode !== "audit" && mode !== "enforce") throw new Error("mode must be audit or enforce");
    const assayCli = typeof raw.assay_cli === "string" ? raw.assay_cli : "";
    const timeout = Number(raw.timeout_seconds ?? DEFAULT_TIMEOUT_SECONDS);
    const answerTimeout = Number(raw.answer_verify_timeout_seconds ?? DEFAULT_ANSWER_VERIFY_TIMEOUT_SECONDS);
    const str = (value, fallback) => typeof value === "string" && value.length > 0 ? value : fallback;
    return {
      assay_cli: assayCli,
      assay_command: assayCommand,
      node: str(raw.node, "node"),
      project_root: str(raw.project_root, cwd),
      task_id: str(raw.task_id, "deepseek-harness-task"),
      pack: str(raw.pack, "pack.yaml"),
      workspace: str(raw.workspace, "."),
      mode,
      repo_id: str(raw.repo_id, "default"),
      timeout_seconds: Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_TIMEOUT_SECONDS,
      answer_verify: raw.answer_verify !== false,
      answer_verify_timeout_seconds: Number.isFinite(answerTimeout) && answerTimeout > 0 ? answerTimeout : DEFAULT_ANSWER_VERIFY_TIMEOUT_SECONDS,
      dsh_version: str(raw.dsh_version, "unknown"),
      dsh_version_range: versionRange
    };
  } catch (error) {
    logger.warn(`Assay: cannot load ${file}: ${describeError(error)}`);
    return null;
  }
}
function resolveWorkbenchDir(options = {}) {
  const explicit = options.workbenchDir?.trim();
  if (explicit) return path2.resolve(explicit);
  const env = options.env ?? process.env;
  const configuredHome = options.dshHome?.trim() || env.DSH_HOME?.trim();
  if (configuredHome) return path2.join(path2.resolve(configuredHome), "plugins", "assay");
  return path2.join(homedir(), ".dsh", "plugins", "assay");
}
function projectRootKey(root) {
  const resolved = path2.resolve(root);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}
function readWorkbenchProjectRegistry(workbenchDir) {
  const file = path2.join(path2.resolve(workbenchDir), WORKBENCH_PROJECTS_FILE);
  if (!existsSync2(file)) return [];
  try {
    const raw = JSON.parse(readFileSync2(file, "utf8"));
    if (!isRecord2(raw) || !Array.isArray(raw.projects)) return [];
    const seen = /* @__PURE__ */ new Set();
    const entries = [];
    for (const item of raw.projects) {
      if (!isRecord2(item)) continue;
      if (typeof item.project_root !== "string" || item.project_root.trim().length === 0) continue;
      const root = path2.resolve(item.project_root.trim());
      const key = projectRootKey(root);
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({
        project_root: root,
        config_path: typeof item.config_path === "string" && item.config_path.trim().length > 0 ? item.config_path.trim() : path2.join(root, ".assay", "deepseek-harness.json"),
        last_used_at: typeof item.last_used_at === "string" && Number.isFinite(Date.parse(item.last_used_at)) ? item.last_used_at : ""
      });
    }
    return entries;
  } catch {
    return [];
  }
}
function writeWorkbenchProjectRegistry(workbenchDir, entry) {
  const dir = path2.resolve(workbenchDir);
  const file = path2.join(dir, WORKBENCH_PROJECTS_FILE);
  const projectRoot = path2.resolve(entry.project_root);
  const key = projectRootKey(projectRoot);
  const existing = readWorkbenchProjectRegistry(dir);
  const merged = [
    {
      project_root: projectRoot,
      config_path: path2.resolve(entry.config_path),
      last_used_at: entry.last_used_at
    },
    ...existing.filter((item) => projectRootKey(item.project_root) !== key)
  ].sort((left, right) => right.last_used_at.localeCompare(left.last_used_at)).slice(0, WORKBENCH_MAX_PROJECTS);
  const document = { spec_version: "0.1.0", projects: merged };
  mkdirSync(dir, { recursive: true });
  const temp = path2.join(dir, `.projects.${process.pid}.${randomUUID()}.tmp`);
  writeFileSync(temp, `${JSON.stringify(document, null, 2)}
`, "utf8");
  try {
    renameSync(temp, file);
  } catch (error) {
    try {
      unlinkSync(temp);
    } catch {
    }
    throw error;
  }
  return merged;
}
var DEFAULT_EXTERNAL_JUDGE_SETTINGS = {
  useExternalJudge: false,
  selection: null
};
function judgeSettingsFilePath(workbenchDir) {
  return path2.join(path2.resolve(workbenchDir), JUDGE_SETTINGS_FILE);
}
function normalizeModelSelection(value) {
  if (!isRecord2(value)) return null;
  const provider = typeof value.provider === "string" ? value.provider.trim() : "";
  const model = typeof value.model === "string" ? value.model.trim() : "";
  if (provider.length === 0 || model.length === 0 || provider.length > 200 || model.length > 300) return null;
  const out = { provider, model };
  if (typeof value.reasoningEffort === "string" && value.reasoningEffort.trim().length > 0) {
    out.reasoningEffort = value.reasoningEffort.trim().slice(0, 100);
  }
  return out;
}
function safeInvoke(fn, fallback) {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
async function safeAsyncInvoke(fn) {
  try {
    return await fn();
  } catch {
    return null;
  }
}
function catalogModelInGroups(groups, sel) {
  if (sel === null) return null;
  for (const group of groups) {
    if (group.id !== sel.provider) continue;
    const found = group.models.find((item) => item.id === sel.model);
    if (found !== void 0) return found;
  }
  return null;
}
function normalizeReasoningMeta(reasoning) {
  if (!isRecord2(reasoning) || !Array.isArray(reasoning.efforts) || reasoning.efforts.length === 0) return null;
  const efforts = reasoning.efforts.filter((entry) => isRecord2(entry) && typeof entry.id === "string" && entry.id.length > 0).map((entry) => ({
    id: entry.id,
    name: typeof entry.name === "string" && entry.name.length > 0 ? entry.name : entry.id
  }));
  if (efforts.length === 0) return null;
  return {
    efforts,
    defaultEffort: typeof reasoning.defaultEffort === "string" ? reasoning.defaultEffort : ""
  };
}
async function buildJudgeModelCatalog(deps = {}) {
  const defaultFromAgent = typeof deps.getModelSelection === "function" ? normalizeModelSelection(safeInvoke(deps.getModelSelection, null)) : null;
  const modelController = typeof deps.getModelController === "function" ? safeInvoke(deps.getModelController, null) : null;
  let catalogErr = "";
  if (isRecord2(modelController) && typeof modelController.catalog === "function") {
    try {
      const rawCatalog = await modelController.catalog();
      if (isRecord2(rawCatalog) && Array.isArray(rawCatalog.groups)) {
        const groups = rawCatalog.groups.map((group) => {
          if (!isRecord2(group) || typeof group.id !== "string" || group.id.length === 0) return null;
          const models = (Array.isArray(group.models) ? group.models : []).map((model) => {
            if (!isRecord2(model) || typeof model.id !== "string" || model.id.length === 0) return null;
            return {
              id: model.id,
              name: typeof model.name === "string" && model.name.length > 0 ? model.name : model.id,
              description: typeof model.description === "string" ? model.description : "",
              reasoning: normalizeReasoningMeta(model.reasoning)
            };
          }).filter((model) => model !== null);
          if (models.length === 0) return null;
          return {
            id: group.id,
            name: typeof group.name === "string" && group.name.length > 0 ? group.name : group.id,
            models
          };
        }).filter((group) => group !== null);
        return {
          groups,
          defaultSelection: normalizeModelSelection(rawCatalog.default) ?? defaultFromAgent,
          failures: Array.isArray(rawCatalog.failures) ? rawCatalog.failures.filter(isRecord2).map((failure) => ({
            id: String(failure.id ?? ""),
            name: String(failure.name ?? failure.id ?? ""),
            message: String(failure.message ?? "")
          })) : [],
          catalogError: ""
        };
      }
    } catch (error) {
      catalogErr = describeError(error);
    }
  }
  const llm = typeof deps.getLlm === "function" ? safeInvoke(deps.getLlm, null) : null;
  if (isRecord2(llm) && typeof llm.listProviders === "function" && typeof llm.listModels === "function") {
    try {
      const rawProviders = await llm.listProviders();
      const groups = [];
      const failures = [];
      for (const provider of Array.isArray(rawProviders) ? rawProviders : []) {
        if (!isRecord2(provider) || typeof provider.id !== "string" || provider.id.length === 0) continue;
        const providerId = provider.id;
        const providerName = typeof provider.name === "string" && provider.name.length > 0 ? provider.name : providerId;
        try {
          const rawModels = await llm.listModels(providerId);
          if (Array.isArray(rawModels) && rawModels.length > 0) {
            const entries = [];
            for (const model of rawModels) {
              if (!isRecord2(model) || typeof model.id !== "string" || model.id.length === 0) continue;
              const modelId = model.id;
              let reasoning = null;
              if (typeof llm.resolveModelInfo === "function") {
                const resolved = await safeAsyncInvoke(
                  () => llm.resolveModelInfo(providerId, modelId)
                );
                if (isRecord2(resolved)) reasoning = normalizeReasoningMeta(resolved.reasoning);
              }
              entries.push({
                id: modelId,
                name: typeof model.name === "string" && model.name.length > 0 ? model.name : modelId,
                description: typeof model.description === "string" ? model.description : "",
                reasoning
              });
            }
            if (entries.length > 0) {
              groups.push({ id: providerId, name: providerName, models: entries });
            }
          }
        } catch (error) {
          failures.push({ id: providerId, name: providerName, message: describeError(error) });
        }
      }
      return { groups, defaultSelection: defaultFromAgent, failures, catalogError: "" };
    } catch (error) {
      catalogErr = catalogErr || describeError(error);
    }
  }
  return {
    groups: [],
    defaultSelection: defaultFromAgent,
    failures: [],
    catalogError: catalogErr || "DSH \u6A21\u578B\u76EE\u5F55\u670D\u52A1\u6682\u4E0D\u53EF\u7528"
  };
}
async function resolveEffectiveJudgeSelection(settings, deps = {}) {
  if (settings?.selection) return settings.selection;
  if (typeof deps.getModelSelection === "function") {
    const current = normalizeModelSelection(safeInvoke(deps.getModelSelection, null));
    if (current) return current;
  }
  const catalog = await buildJudgeModelCatalog(deps);
  return catalog.defaultSelection;
}
function publicExternalJudgeSettings(settings, catalog = {}) {
  const groups = Array.isArray(catalog.groups) ? catalog.groups : [];
  const defaultSelection = normalizeModelSelection(catalog.defaultSelection);
  return {
    useExternalJudge: settings.useExternalJudge === true,
    selection: settings.selection ?? null,
    defaultSelection,
    effectiveSelection: settings.selection ?? defaultSelection,
    groups,
    failures: Array.isArray(catalog.failures) ? catalog.failures : [],
    catalogError: typeof catalog.catalogError === "string" ? catalog.catalogError : ""
  };
}
function readExternalJudgeSettings(workbenchDir) {
  const file = judgeSettingsFilePath(workbenchDir);
  if (!existsSync2(file)) return { ...DEFAULT_EXTERNAL_JUDGE_SETTINGS };
  try {
    const raw = JSON.parse(readFileSync2(file, "utf8"));
    if (!isRecord2(raw)) return { ...DEFAULT_EXTERNAL_JUDGE_SETTINGS };
    return {
      useExternalJudge: raw.use_external_judge === true,
      selection: normalizeModelSelection(raw.model_selection)
    };
  } catch {
    return { ...DEFAULT_EXTERNAL_JUDGE_SETTINGS };
  }
}
function loadExternalJudgeSettings(workbenchDir) {
  const settings = readExternalJudgeSettings(workbenchDir);
  if (!settings.useExternalJudge) return null;
  return settings;
}
function writeExternalJudgeSettings(workbenchDir, settings, updatedAt) {
  const dir = path2.resolve(workbenchDir);
  mkdirSync(dir, { recursive: true });
  const file = judgeSettingsFilePath(dir);
  const temp = path2.join(dir, `.judge-settings.${process.pid}.${randomUUID()}.tmp`);
  const document = {
    spec_version: "0.1.0",
    use_external_judge: settings.useExternalJudge === true,
    model_selection: normalizeModelSelection(settings.selection),
    updated_at: updatedAt
  };
  writeFileSync(temp, `${JSON.stringify(document, null, 2)}
`, { encoding: "utf8", mode: 384 });
  try {
    renameSync(temp, file);
  } catch (error) {
    try {
      unlinkSync(temp);
    } catch {
    }
    throw error;
  }
}
async function callDshModelText(llm, selection, input, options = {}) {
  if (!llm || typeof llm.stream !== "function") {
    throw new Error("DSH \u6A21\u578B\u670D\u52A1\uFF08ctx.llm\uFF09\u4E0D\u53EF\u7528");
  }
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : JUDGE_CALL_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const runOnce = async (effort) => {
    let text = "";
    let finish = null;
    try {
      const stream = llm.stream({
        provider: selection.provider,
        model: selection.model,
        ...effort !== void 0 ? { reasoningEffort: effort } : {},
        ...input.system ? { system: input.system } : {},
        messages: [{ role: "user", content: [{ type: "text", text: `${input.user}${input.suffix ?? ""}` }] }],
        maxTokens: input.maxTokens,
        signal: controller.signal
      });
      for await (const chunk of stream) {
        if (!isRecord2(chunk)) continue;
        if (chunk.type === "text-delta" && typeof chunk.text === "string") text += chunk.text;
        else if (chunk.type === "finish") finish = isRecord2(chunk.reason) ? chunk.reason : null;
      }
    } catch (error) {
      if (timedOut || controller.signal.aborted) {
        throw Object.assign(new Error(`\u8BF7\u6C42\u8D85\u65F6\uFF08${timeoutMs}ms\uFF09`), { code: "JUDGE_TIMEOUT" });
      }
      throw error;
    }
    if (finish && (finish.kind === "error" || finish.kind === "aborted")) {
      const failure = isRecord2(finish.failure) ? finish.failure : {};
      const detail = typeof failure.message === "string" && failure.message.length > 0 ? failure.message : `\u6A21\u578B\u8C03\u7528\u4E2D\u65AD\uFF1A${String(finish.kind)}`;
      throw Object.assign(new Error(timedOut ? `\u8BF7\u6C42\u8D85\u65F6\uFF08${timeoutMs}ms\uFF09` : detail), {
        code: timedOut ? "JUDGE_TIMEOUT" : String(failure.code || "")
      });
    }
    if (controller.signal.aborted) {
      throw Object.assign(new Error(timedOut ? `\u8BF7\u6C42\u8D85\u65F6\uFF08${timeoutMs}ms\uFF09` : "\u6A21\u578B\u8BF7\u6C42\u5DF2\u53D6\u6D88"), {
        code: timedOut ? "JUDGE_TIMEOUT" : "ABORTED"
      });
    }
    return { text, finish };
  };
  try {
    const effort = typeof selection.reasoningEffort === "string" && selection.reasoningEffort.length > 0 ? selection.reasoningEffort : void 0;
    try {
      return await runOnce(effort);
    } catch (error) {
      const code = error?.code;
      if (effort !== void 0 && (code === "UNSUPPORTED_REASONING_EFFORT" || /does not support reasoning effort/i.test(describeError(error)))) {
        return await runOnce(void 0);
      }
      throw error;
    }
  } finally {
    clearTimeout(timer);
  }
}
async function probeExternalJudge(settings, options = {}) {
  const selection = normalizeModelSelection(
    isRecord2(settings) && "selection" in settings ? settings.selection : settings
  );
  if (!selection) return { ok: false, message: "\u672A\u6307\u5B9A\u6709\u6548\u7684 DSH \u6A21\u578B" };
  const llm = options.llm ?? (typeof options.getLlm === "function" ? safeInvoke(options.getLlm, null) : null);
  if (!isRecord2(llm) || typeof llm.stream !== "function") {
    return { ok: false, message: "DSH \u6A21\u578B\u670D\u52A1\uFF08ctx.llm\uFF09\u4E0D\u53EF\u7528" };
  }
  const timeoutMs = options.timeoutMs ?? JUDGE_PROBE_TIMEOUT_MS;
  try {
    const out = await callDshModelText(
      llm,
      selection,
      {
        system: "You are a connectivity probe. Reply with OK.",
        user: "ping",
        maxTokens: JUDGE_PROBE_MAX_TOKENS
      },
      { timeoutMs }
    );
    const reply = out.text.trim();
    if (reply.length === 0) {
      return { ok: false, message: "\u6A21\u578B\u672A\u8FD4\u56DE\u6709\u6548\u5185\u5BB9\uFF08\u53EF\u80FD\u8F93\u51FA\u88AB\u622A\u65AD\u6216\u4EC5\u5305\u542B\u63A8\u7406\u5185\u5BB9\uFF09" };
    }
    return {
      ok: true,
      status: 200,
      message: `${selection.provider}/${selection.model} \xB7 reply=${reply.slice(0, 60)}`,
      host: selection.provider
    };
  } catch (error) {
    return { ok: false, message: describeError(error) };
  }
}
async function runDshJudgeForRequest(llm, selection, judgeRequest, options = {}) {
  const timeoutMs = options.timeoutMs ?? JUDGE_CALL_TIMEOUT_MS;
  const judgment = await runJudgeRoundTrip({
    request: judgeRequest,
    model: `${selection.provider}/${selection.model}`,
    maxTokens: JUDGE_MAX_TOKENS,
    callModel: async ({ system, user, suffix, maxTokens }) => {
      const out = await callDshModelText(
        llm,
        selection,
        { system, user, suffix, maxTokens },
        { timeoutMs }
      );
      return out.text;
    }
  });
  return {
    result: judgment.result === "FAILED" ? "FAIL" : judgment.result,
    reason: judgment.reason,
    evidence_refs: judgment.evidence_refs,
    evidence_digest: judgment.evidence_digest,
    model: judgment.model
  };
}
async function parseJudgeSettingsSave(raw, existing, deps = {}) {
  if (!isRecord2(raw) || typeof raw.useExternalJudge !== "boolean") {
    return { ok: false, code: "invalid-request", message: "settings.useExternalJudge must be a boolean" };
  }
  if (!raw.useExternalJudge) {
    return {
      ok: true,
      value: { useExternalJudge: false, selection: existing.selection },
      effectiveSelection: null,
      catalog: null
    };
  }
  const rawSel = raw.selection !== void 0 ? raw.selection : raw.modelSelection;
  let selection = null;
  if (rawSel !== void 0 && rawSel !== null && rawSel !== "") {
    selection = normalizeModelSelection(rawSel);
    if (!selection) {
      return {
        ok: false,
        code: "invalid-request",
        message: "selection must be { provider, model, reasoningEffort? } or null"
      };
    }
  }
  const catalog = await buildJudgeModelCatalog(deps);
  if (selection) {
    if (catalog.groups.length === 0 && catalog.catalogError) {
      return {
        ok: false,
        status: 503,
        code: "catalog-unavailable",
        message: `\u6682\u65F6\u65E0\u6CD5\u8BFB\u53D6 DSH \u53EF\u9009\u6A21\u578B\u5217\u8868\uFF1A${catalog.catalogError}`
      };
    }
    const found = catalogModelInGroups(catalog.groups, selection);
    if (!found) {
      return {
        ok: false,
        code: "model-not-found",
        message: `\u6240\u9009\u6A21\u578B\u4E0D\u5728 DSH \u5F53\u524D\u53EF\u9009\u6A21\u578B\u5217\u8868\u4E2D\uFF1A${selection.provider}/${selection.model}`
      };
    }
    if (selection.reasoningEffort) {
      const efforts = found.reasoning !== null && Array.isArray(found.reasoning.efforts) ? found.reasoning.efforts : [];
      if (!efforts.some((item) => item.id === selection.reasoningEffort)) {
        return {
          ok: false,
          code: "invalid-request",
          message: `\u6240\u9009\u63A8\u7406\u5F3A\u5EA6\u4E0D\u9002\u7528\u4E8E\u8BE5\u6A21\u578B\uFF1A${selection.reasoningEffort}`
        };
      }
    }
  }
  const effectiveSelection = selection ?? catalog.defaultSelection;
  if (!effectiveSelection) {
    return {
      ok: false,
      code: "missing-model",
      message: "\u672A\u627E\u5230 DSH \u9ED8\u8BA4\u6A21\u578B\uFF0C\u8BF7\u5148\u663E\u5F0F\u9009\u62E9\u7B26\u9A8C\u6A21\u578B\u6216\u5728 DSH \u8BBE\u7F6E\u4E2D\u914D\u7F6E\u9ED8\u8BA4\u6A21\u578B"
    };
  }
  return { ok: true, value: { useExternalJudge: true, selection }, effectiveSelection, catalog };
}
function createAssaySettingsHandler(options = {}) {
  const workbenchDir = path2.resolve(
    options.workbenchDir ?? options.runtime?.workbenchDir ?? resolveWorkbenchDir()
  );
  const now = options.now ?? options.runtime?.now ?? (() => (/* @__PURE__ */ new Date()).toISOString());
  const deps = {
    getLlm: options.getLlm ?? options.runtime?.getLlm,
    getModelController: options.getModelController ?? options.runtime?.getModelController,
    getModelSelection: options.getModelSelection ?? options.runtime?.getModelSelection
  };
  const resolveLlm = () => typeof deps.getLlm === "function" ? safeInvoke(deps.getLlm, null) : null;
  return async (request) => {
    if (typeof request?.method === "string" && request.method.toUpperCase() !== "POST") {
      return workbenchErrorResponse(405, "method-not-allowed", "only POST is supported");
    }
    if (typeof request?.json !== "function") {
      return workbenchErrorResponse(400, "invalid-request", "request body is not readable");
    }
    let rawBody;
    try {
      rawBody = await request.json();
    } catch {
      return workbenchErrorResponse(400, "invalid-request", "body is not valid JSON");
    }
    if (!isRecord2(rawBody)) {
      return workbenchErrorResponse(400, "invalid-request", "request body must be a JSON object");
    }
    if (rawBody.action === "load") {
      const settings = readExternalJudgeSettings(workbenchDir);
      const catalog2 = await buildJudgeModelCatalog(deps);
      return workbenchJsonResponse(200, {
        ok: true,
        value: publicExternalJudgeSettings(settings, catalog2)
      });
    }
    if (rawBody.action !== "save") {
      return workbenchErrorResponse(400, "invalid-request", 'action must be "load" or "save"');
    }
    const parsed = await parseJudgeSettingsSave(rawBody.settings, readExternalJudgeSettings(workbenchDir), deps);
    if (!parsed.ok) return workbenchErrorResponse(parsed.status ?? 400, parsed.code, parsed.message);
    const next = parsed.value;
    let connectivity;
    if (next.useExternalJudge) {
      const probe = await probeExternalJudge(parsed.effectiveSelection, {
        llm: resolveLlm(),
        ...options.probeTimeoutMs === void 0 ? {} : { timeoutMs: options.probeTimeoutMs }
      });
      if (!probe.ok) return workbenchErrorResponse(400, "connectivity-failed", probe.message);
      connectivity = { ok: true, detail: probe.message };
    }
    try {
      writeExternalJudgeSettings(workbenchDir, next, now());
    } catch (error) {
      return workbenchErrorResponse(500, "save-failed", describeError(error));
    }
    const catalog = parsed.catalog ?? await buildJudgeModelCatalog(deps);
    return workbenchJsonResponse(200, {
      ok: true,
      value: publicExternalJudgeSettings(next, catalog),
      ...connectivity === void 0 ? {} : { connectivity }
    });
  };
}
function registerSessionProject(runtime, config, cwd) {
  if (!runtime.workbenchDir) return;
  try {
    const projectRoot = path2.resolve(cwd, config.project_root);
    const configFile = resolveConfigPath(cwd, runtime.explicitConfigPath) ?? path2.join(cwd, ".assay", "deepseek-harness.json");
    writeWorkbenchProjectRegistry(runtime.workbenchDir, {
      project_root: projectRoot,
      config_path: path2.resolve(configFile),
      last_used_at: runtime.now()
    });
  } catch (error) {
    runtime.logger.warn(`Assay: project registry update failed: ${describeError(error)}`);
  }
}
function resolveDshAssayCli(config, options = {}) {
  const override = config.assay_cli.length > 0 || config.assay_command !== null ? { assay_cli: config.assay_cli, assay_command: config.assay_command, node: config.node } : null;
  return resolveAssayCli({
    projectRoot: config.project_root,
    hostId: HOST,
    projectConfig: override ?? {},
    ...options.adapterDir === void 0 ? {} : { adapterDir: options.adapterDir },
    ...options.env === void 0 ? {} : { env: options.env }
  });
}
function createNodeRuntime(options = {}) {
  const logger = options.logger ?? defaultLogger();
  const workbenchDir = options.workbenchDir ?? resolveWorkbenchDir(options.dshHome === void 0 ? {} : { dshHome: options.dshHome });
  const explicitConfigPath = options.explicitConfigPath;
  return {
    now: options.now ?? (() => (/* @__PURE__ */ new Date()).toISOString()),
    loadConfig: options.loadConfig ?? ((cwd) => loadDshConfig(cwd, explicitConfigPath, logger)),
    runAssay: options.runAssay ?? (async (config, args, inputText, runOptions) => {
      const cli = resolveDshAssayCli(config, {
        ...options.adapterDir === void 0 ? {} : { adapterDir: options.adapterDir },
        ...options.env === void 0 ? {} : { env: options.env }
      });
      if (cli === null) {
        return {
          code: null,
          stdout: "",
          stderr: "",
          error: "Assay CLI not found: set assay_cli/assay_command in .assay/deepseek-harness.json, install the plugin dependency, or put assay on PATH"
        };
      }
      return runAssayCli(cli, args, {
        cwd: config.project_root,
        ...inputText === void 0 || inputText === null ? {} : { inputText },
        timeoutMs: runOptions?.timeoutMs ?? config.timeout_seconds * 1e3,
        ...options.env === void 0 ? {} : { env: options.env }
      });
    }),
    logger,
    workbenchDir,
    getLlm: options.getLlm ?? (() => void 0),
    getModelController: options.getModelController ?? (() => void 0),
    getModelSelection: options.getModelSelection ?? (() => null),
    ...options.judgeTimeoutMs === void 0 ? {} : { judgeTimeoutMs: options.judgeTimeoutMs },
    ...explicitConfigPath === void 0 ? {} : { explicitConfigPath }
  };
}
function extractText(content) {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  const parts = [];
  for (const block of content) {
    if (typeof block === "string") {
      parts.push(block);
    } else if (isRecord2(block) && block.type === "text" && typeof block.text === "string") {
      parts.push(block.text);
    }
  }
  return parts.join("\n").trim();
}
function extractTurnSnapshot(events, turn) {
  let question = "";
  let answer = "";
  let assistantCount = 0;
  let turnStartSeq = null;
  let questionSeq = null;
  const toolNames = [];
  for (const event of events) {
    if (!isRecord2(event)) continue;
    const data = isRecord2(event.data) ? event.data : {};
    const eventTurn = typeof data.turn === "number" && Number.isFinite(data.turn) ? data.turn : null;
    const inTurn = eventTurn === null || eventTurn === turn;
    const seq = typeof event.seq === "number" && Number.isInteger(event.seq) && event.seq >= 0 ? event.seq : null;
    if (event.type === "turn/start") {
      if (eventTurn === turn && seq !== null) turnStartSeq = seq;
    } else if (event.type === "user/message") {
      const source = isRecord2(data.source) ? data.source : {};
      if (source.kind === "user") {
        const text = extractText(data.content);
        if (text.length > 0) {
          question = text;
          questionSeq = seq;
        }
      }
    } else if (event.type === "assistant/message") {
      const message = isRecord2(data.message) ? data.message : {};
      const text = extractText(message.content);
      if (inTurn) {
        assistantCount += 1;
        if (text.length > 0) answer = text;
      }
    } else if (event.type === "tool/call") {
      if (inTurn && typeof data.name === "string") toolNames.push(data.name);
    }
  }
  return {
    question,
    answer,
    read_only: toolNames.every((toolName) => READ_ONLY_TOOL_NAMES.has(toolName)),
    assistant_count: assistantCount,
    tool_names: toolNames,
    turn_start_seq: turnStartSeq,
    question_seq: questionSeq
  };
}
async function readSessionEvents(session) {
  if (!session) return [];
  try {
    if (typeof session.readEvents === "function") {
      const events = await session.readEvents();
      if (Array.isArray(events)) return [...events];
    }
  } catch {
  }
  try {
    if (typeof session.ownEvents === "function") {
      const events = session.ownEvents();
      if (Array.isArray(events)) return [...events];
    }
  } catch {
  }
  try {
    if (typeof session.snapshotEvents === "function") {
      const events = session.snapshotEvents();
      if (Array.isArray(events)) return [...events];
    }
  } catch {
  }
  return Array.isArray(session.events) ? [...session.events] : [];
}
function sessionIdOf(agent) {
  if (typeof agent.id === "string" && agent.id.length > 0) return agent.id;
  const sessionId = agent.session?.id;
  return typeof sessionId === "string" && sessionId.length > 0 ? sessionId : "unknown";
}
function sessionCwd(agent) {
  const cwd = agent.session?.header?.cwd;
  return typeof cwd === "string" && cwd.trim().length > 0 ? cwd : null;
}
function completionRequestIdFor(sessionId, turn, snapshot) {
  const material = {
    host: HOST,
    session_id: sessionId,
    turn,
    assistant_count: snapshot.assistant_count,
    final_answer_digest: sha256(snapshot.answer)
  };
  return `dsh_${sha256(material).slice("sha256:".length, "sha256:".length + 32)}`;
}
function completionIdempotencyKey(config, completionRequestId) {
  return sha256({
    version: 1,
    task_id: config.task_id,
    goal_revision: 1,
    pack_id: null,
    pack_revision: null,
    pack_digest: null,
    completion_request_id: completionRequestId
  });
}
function buildEvent(config, kind, payload, sessionId, occurredAt, idempotencyKey) {
  const payloadDigest = sha256({ version: 1, payload });
  const eventId = `evt_${sha256({
    version: 1,
    host: HOST,
    session_id: sessionId,
    kind,
    payload_digest: payloadDigest
  }).slice("sha256:".length)}`;
  return {
    event_id: eventId,
    idempotency_key: idempotencyKey,
    host: HOST,
    host_version: config.dsh_version,
    adapter_version: ADAPTER_VERSION,
    kind,
    occurred_at: occurredAt,
    session_id: sessionId,
    task_id: config.task_id,
    goal_revision: 1,
    payload
  };
}
function createCompletionEvent(config, sessionId, turn, snapshot, occurredAt = (/* @__PURE__ */ new Date()).toISOString()) {
  const completionRequestId = completionRequestIdFor(sessionId, turn, snapshot);
  const payload = {
    completion_request_id: completionRequestId,
    turn,
    attempt: snapshot.assistant_count,
    read_only: snapshot.read_only,
    final_answer_digest: sha256(snapshot.answer),
    tool_names_digest: sha256(snapshot.tool_names),
    tool_call_count: snapshot.tool_names.length
  };
  return buildEvent(
    config,
    "agent.completion_requested",
    payload,
    sessionId,
    occurredAt,
    completionIdempotencyKey(config, completionRequestId)
  );
}
async function recordEvent(runtime, config, event, idempotencyKey = event.idempotency_key) {
  const outbound = { ...event, idempotency_key: idempotencyKey };
  let result;
  try {
    result = await runtime.runAssay(config, ["event", "record"], JSON.stringify(outbound));
  } catch (error) {
    runtime.logger.warn(`Assay: event record error: ${describeError(error)}`);
    return "error";
  }
  if (result.error) {
    runtime.logger.warn(`Assay: event record error: ${result.error}`);
    return "error";
  }
  if (result.code === 2) {
    runtime.logger.warn(
      `Assay: protocol event conflict for ${event.event_id}; the stored event is kept (\u672A\u9A8C\u8BC1)`
    );
    return "conflict";
  }
  if (result.code !== 0) {
    const detail = (result.stderr || result.stdout).trim().slice(0, 500);
    runtime.logger.warn(`Assay: event record failed (${String(result.code)}): ${detail}`);
    return "error";
  }
  const parsed = parseLastJsonLine(result.stdout);
  if (isRecord2(parsed)) {
    if (parsed.status === "conflict") return "conflict";
    if (parsed.status === "duplicate") return "duplicate";
  }
  return "accepted";
}
function formatFeedback(decision) {
  const feedback = isRecord2(decision.feedback) ? decision.feedback : {};
  const lines = [];
  const label = typeof feedback.display_label === "string" ? feedback.display_label : "";
  lines.push(`Assay \u5B8C\u6210\u95E8\u7981\uFF1A${label}`.trim());
  if (typeof feedback.summary === "string" && feedback.summary.length > 0) lines.push(feedback.summary);
  const missing = Array.isArray(feedback.missing_conditions) ? feedback.missing_conditions : [];
  if (missing.length > 0) {
    lines.push("\u7F3A\u5931\u6761\u4EF6\uFF1A");
    for (const item of missing.slice(0, 10)) {
      const condition = isRecord2(item) ? item : {};
      const refs = Array.isArray(condition.evidence_refs) ? condition.evidence_refs.map(String) : [];
      const evidence = refs.length > 0 ? `\uFF1B\u8BC1\u636E ${refs.slice(0, 5).join(", ")}` : "";
      lines.push(
        `- ${String(condition.check_id ?? "")}\uFF1A\u671F\u671B ${String(condition.expected ?? "")}\uFF0C\u5B9E\u9645 ${String(condition.actual ?? "")}/${String(condition.execution_status ?? "")}\uFF1B${String(condition.reason ?? "").slice(0, 500)}${evidence}`
      );
    }
  }
  const nextAction = typeof feedback.next_action === "string" ? feedback.next_action : "";
  lines.push(`\u4E0B\u4E00\u6B65\uFF1A${nextAction}`);
  return lines.join("\n").trim().slice(0, MAX_FEEDBACK_CHARS);
}
function emptyOutcome() {
  return {
    ran: false,
    refused: false,
    duplicate: false,
    conflict: false,
    fault: false,
    degraded: false,
    verdict: null,
    action: "allow",
    enforced: false,
    steered: false,
    read_only: true,
    completion_status: null,
    run_id: null,
    completion_request_id: null,
    feedback: null,
    message: "",
    answer: null
  };
}
async function runGate(runtime, config, completionRequestId) {
  const args = [
    "gate",
    "run",
    "--pack",
    config.pack,
    "--workspace",
    config.workspace,
    "--mode",
    config.mode,
    "--host",
    HOST,
    "--completion-request-id",
    completionRequestId,
    "--repo",
    config.repo_id,
    "--json"
  ];
  let result;
  try {
    result = await runtime.runAssay(config, args);
  } catch (error) {
    runtime.logger.warn(`Assay: gate invocation failed, \u672A\u5F3A\u5236/\u672A\u9A8C\u8BC1: ${describeError(error)}`);
    return null;
  }
  if (result.error) {
    runtime.logger.warn(`Assay: gate invocation failed, \u672A\u5F3A\u5236/\u672A\u9A8C\u8BC1: ${result.error}`);
    return null;
  }
  const parsed = parseLastJsonLine(result.stdout);
  if (parsed === null) {
    const detail = (result.stderr || result.stdout).trim().slice(0, 500);
    runtime.logger.warn(
      `Assay: gate produced no JSON (exit ${String(result.code)}), \u672A\u5F3A\u5236/\u672A\u9A8C\u8BC1: ${detail}`
    );
    return null;
  }
  if (!isRecord2(parsed)) {
    runtime.logger.warn("Assay: gate JSON is not an object, \u672A\u5F3A\u5236/\u672A\u9A8C\u8BC1");
    return null;
  }
  if (result.code !== 0 && result.code !== 1 && result.code !== 2) {
    runtime.logger.warn(`Assay: gate tool error (exit ${String(result.code)}), \u672A\u5F3A\u5236/\u672A\u9A8C\u8BC1`);
    return null;
  }
  if (!isProtocolCompatible(parsed)) {
    runtime.logger.warn(
      `Assay: gate response protocol ${String(parsed.protocol_version ?? "<none>")} is incompatible with host bridge ${HOST_PROTOCOL_VERSION}; \u672A\u5F3A\u5236/\u672A\u9A8C\u8BC1`
    );
    return null;
  }
  return parsed;
}
var answerGateSkipCache = /* @__PURE__ */ new Map();
function resetAnswerGateSkipCache() {
  answerGateSkipCache.clear();
}
function answerGateSkipKey(config) {
  const command = config.assay_command === null ? config.assay_cli : config.assay_command.join(" ");
  return `${projectRootKey(config.project_root)}::${config.workspace}::${command}`;
}
function answerSkippedRecord(code, reason) {
  return { status: "SKIPPED", code, reason };
}
function rememberAnswerSkip(config, code, reason) {
  answerGateSkipCache.set(answerGateSkipKey(config), {
    code,
    reason,
    expiresAt: Date.now() + ANSWER_GATE_SKIP_CACHE_TTL_MS
  });
}
async function invokeAnswerVerifyCli(runtime, config, payload, timeoutMs) {
  let result;
  try {
    result = await runtime.runAssay(
      config,
      ["answer", "verify", "--workspace", config.workspace, "--json", "--optional"],
      JSON.stringify(payload),
      { timeoutMs }
    );
  } catch (error) {
    return { ok: false, code: "CLI_UNAVAILABLE", reason: describeError(error), cachedSkip: false };
  }
  if (result.error) {
    const code = /timeout/i.test(result.error) ? "CLI_TIMEOUT" : "CLI_UNAVAILABLE";
    return { ok: false, code, reason: result.error, cachedSkip: false };
  }
  if (result.code !== 0 && result.code !== 1 && result.code !== 2) {
    const detail = (result.stderr || result.stdout).trim().slice(0, 300);
    const deterministic = /unknown command|not recognized|command not found|ENOENT|no such file/i.test(detail);
    return {
      ok: false,
      code: "CLI_UNAVAILABLE",
      reason: detail.length > 0 ? detail : `answer verification exited with code ${String(result.code)}`,
      cachedSkip: deterministic
    };
  }
  const parsed = parseLastJsonLine(result.stdout);
  if (!isRecord2(parsed)) {
    const detail = (result.stderr || result.stdout).trim().slice(0, 300);
    return {
      ok: false,
      code: "CLI_UNAVAILABLE",
      reason: detail.length > 0 ? detail : "answer verification produced no JSON",
      cachedSkip: false
    };
  }
  if (!isProtocolCompatible(parsed)) {
    return {
      ok: false,
      code: "PROTOCOL_INCOMPATIBLE",
      reason: `answer verify protocol ${String(parsed.protocol_version ?? "<none>")} is incompatible with host bridge ${HOST_PROTOCOL_VERSION}`,
      cachedSkip: false
    };
  }
  if (typeof parsed.status === "string" && parsed.status.toUpperCase() === "SKIPPED") {
    const code = typeof parsed.code === "string" && parsed.code.length > 0 ? parsed.code : "SKIPPED";
    const reason = typeof parsed.reason === "string" && parsed.reason.length > 0 ? parsed.reason : code;
    return { ok: false, code, reason, cachedSkip: DETERMINISTIC_ANSWER_SKIP_CODES.has(code) };
  }
  return { ok: true, parsed };
}
async function runAnswerGate(runtime, config, question, answer, completionRequestId) {
  if (!question.trim() || !answer.trim()) return null;
  const cacheKey = answerGateSkipKey(config);
  const cached = answerGateSkipCache.get(cacheKey);
  if (cached !== void 0) {
    if (cached.expiresAt > Date.now()) {
      runtime.logger.warn(`Assay: answer verification skipped (cached ${cached.code}): ${cached.reason}`);
      return answerSkippedRecord(cached.code, cached.reason);
    }
    answerGateSkipCache.delete(cacheKey);
  }
  const dshJudgeSettings = runtime.workbenchDir === void 0 ? null : loadExternalJudgeSettings(runtime.workbenchDir);
  const configuredTimeout = config.answer_verify_timeout_seconds;
  const timeoutMs = (Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : DEFAULT_ANSWER_VERIFY_TIMEOUT_SECONDS) * 1e3;
  const basePayload = {
    question,
    answer,
    completion_request_id: completionRequestId
  };
  const handleCliFailure = (failure) => {
    if (failure.cachedSkip) rememberAnswerSkip(config, failure.code, failure.reason);
    runtime.logger.warn(`Assay: answer verification skipped (${failure.code}), \u672A\u9A8C\u8BC1: ${failure.reason}`);
    return answerSkippedRecord(failure.code, failure.reason);
  };
  const first = await invokeAnswerVerifyCli(runtime, config, basePayload, timeoutMs);
  if (!first.ok) return handleCliFailure(first);
  let parsed = first.parsed;
  if (parsed.status === "JUDGE_REQUIRED" && dshJudgeSettings !== null) {
    const judgeDeps = {
      getLlm: () => typeof runtime.getLlm === "function" ? runtime.getLlm() : void 0,
      getModelController: () => typeof runtime.getModelController === "function" ? runtime.getModelController() : void 0,
      getModelSelection: () => typeof runtime.getModelSelection === "function" ? runtime.getModelSelection() : null
    };
    const llm = safeInvoke(judgeDeps.getLlm, null);
    const selection = await safeAsyncInvoke(() => resolveEffectiveJudgeSelection(dshJudgeSettings, judgeDeps));
    if (!llm || !selection) {
      const code = !llm ? "JUDGE_SERVICE_UNAVAILABLE" : "JUDGE_MODEL_MISSING";
      const reason = !llm ? "DSH \u6A21\u578B\u670D\u52A1\uFF08ctx.llm\uFF09\u4E0D\u53EF\u7528" : "\u672A\u627E\u5230\u53EF\u7528\u7684 DSH \u7B26\u9A8C\u6A21\u578B\u6216\u9ED8\u8BA4\u6A21\u578B";
      runtime.logger.warn(`Assay: DSH judge unavailable (${code}), \u672A\u9A8C\u8BC1: ${reason}`);
      return answerSkippedRecord(code, reason);
    }
    let judgment;
    try {
      judgment = await runDshJudgeForRequest(
        llm,
        selection,
        parsed.judge_request,
        { ...runtime.judgeTimeoutMs === void 0 ? {} : { timeoutMs: runtime.judgeTimeoutMs } }
      );
    } catch (error) {
      const reason = describeError(error);
      runtime.logger.warn(
        `Assay: DSH judge model call failed (${selection.provider}/${selection.model}), \u672A\u9A8C\u8BC1: ${reason}`
      );
      return answerSkippedRecord("JUDGE_CALL_FAILED", reason);
    }
    const second = await invokeAnswerVerifyCli(
      runtime,
      config,
      { ...basePayload, judgment },
      timeoutMs
    );
    if (!second.ok) return handleCliFailure(second);
    parsed = second.parsed;
  }
  answerGateSkipCache.delete(cacheKey);
  if (parsed.status === "JUDGE_REQUIRED") {
    runtime.logger.info(
      "Assay: answer verification needs a fresh-conversation host judge (JUDGE_REQUIRED); not auto-judged"
    );
    return parsed;
  }
  if (parsed.verdict === "PASS") {
    runtime.logger.info(`Assay: answer verified (run ${String(parsed.run_id ?? "")})`);
  } else {
    runtime.logger.warn(
      `Assay: answer verification ${String(parsed.verdict ?? "UNKNOWN")} (run ${String(parsed.run_id ?? "")}); this reply is not verified`
    );
  }
  return parsed;
}
function normalizeWorkbenchVerdict(value) {
  return value === "PASS" || value === "FAILED" || value === "UNKNOWN" ? value : null;
}
function summarizeAnswerForWorkbench(answer) {
  if (answer === null) {
    return {
      mainVerdict: "UNKNOWN",
      answerVerdict: null,
      answerStatus: null,
      answerRunId: null,
      summary: null,
      missingConditions: []
    };
  }
  const rawStatus = typeof answer.status === "string" && answer.status.trim().length > 0 ? answer.status.trim() : null;
  const judgeRequired = rawStatus?.toUpperCase() === "JUDGE_REQUIRED";
  const skipped = rawStatus?.toUpperCase() === "SKIPPED";
  const verdict = normalizeWorkbenchVerdict(answer.verdict);
  const answerVerdict = judgeRequired || skipped ? null : verdict;
  const decision = isRecord2(answer.decision) ? answer.decision : null;
  const feedback = decision !== null && isRecord2(decision.feedback) ? decision.feedback : null;
  const rawSummary = feedback !== null && typeof feedback.summary === "string" && feedback.summary.trim().length > 0 ? feedback.summary.trim() : skipped && typeof answer.reason === "string" && answer.reason.trim().length > 0 ? answer.reason.trim() : null;
  const missingConditions = feedback !== null && Array.isArray(feedback.missing_conditions) ? feedback.missing_conditions.filter(isRecord2).slice(0, 20) : [];
  return {
    mainVerdict: judgeRequired || skipped ? "UNKNOWN" : answerVerdict ?? "UNKNOWN",
    answerVerdict,
    answerStatus: judgeRequired ? "JUDGE_REQUIRED" : rawStatus ?? (verdict === null ? null : "FINAL"),
    answerRunId: typeof answer.run_id === "string" && answer.run_id.trim().length > 0 ? answer.run_id.trim() : null,
    summary: rawSummary,
    missingConditions
  };
}
function sanitizeWorkbenchMissingConditions(raw) {
  const result = [];
  for (const item of raw.slice(0, 20)) {
    if (!isRecord2(item)) continue;
    const entry = {};
    const fields = [
      ["check_id", 200],
      ["criterion_id", 200],
      ["expected", 100],
      ["actual", 100],
      ["execution_status", 100],
      ["reason", 500]
    ];
    for (const [field, maxLength] of fields) {
      const value = item[field];
      if (typeof value !== "string") continue;
      const trimmed = value.trim();
      if (trimmed.length > 0) entry[field] = trimmed.slice(0, maxLength);
    }
    if (Array.isArray(item.evidence_refs)) {
      const refs = item.evidence_refs.filter((ref) => typeof ref === "string").map((ref) => ref.trim().slice(0, 300)).filter((ref) => ref.length > 0).slice(0, 10);
      if (refs.length > 0) entry.evidence_refs = refs;
    }
    result.push(entry);
  }
  return result;
}
async function recordWorkbenchTurn(runtime, config, record) {
  let result;
  try {
    result = await runtime.runAssay(config, ["workbench", "record"], JSON.stringify(record));
  } catch (error) {
    runtime.logger.warn(`Assay: workbench record failed (${record.session_id}#${record.turn}): ${describeError(error)}`);
    return;
  }
  if (result.error) {
    runtime.logger.warn(`Assay: workbench record failed (${record.session_id}#${record.turn}): ${result.error}`);
    return;
  }
  if (result.code !== 0) {
    const detail = (result.stderr || result.stdout).trim().slice(0, 500);
    runtime.logger.warn(
      `Assay: workbench record failed (${record.session_id}#${record.turn}, exit ${String(result.code)}): ${detail}`
    );
  }
}
function createSteerMessage(text) {
  return {
    id: randomUUID(),
    role: "user",
    content: [{ type: "text", text }],
    source: { kind: "assay" }
  };
}
async function handleSessionCreated(payload, runtime) {
  const agent = payload?.agent;
  if (!agent) return;
  const cwd = sessionCwd(agent);
  if (cwd === null) return;
  const config = runtime.loadConfig(cwd);
  if (config === null) return;
  registerSessionProject(runtime, config, cwd);
  const sessionId = sessionIdOf(agent);
  const event = buildEvent(
    config,
    "task.started",
    { source: typeof payload.source === "string" ? payload.source : "unknown" },
    sessionId,
    runtime.now(),
    ""
  );
  await recordEvent(runtime, config, event, event.event_id);
}
async function handleSessionDisposed(payload, runtime) {
  const agent = payload?.agent;
  if (!agent) return;
  const cwd = sessionCwd(agent);
  if (cwd === null) return;
  const config = runtime.loadConfig(cwd);
  if (config === null) return;
  const sessionId = sessionIdOf(agent);
  const event = buildEvent(
    config,
    "session.ended",
    { reason: "disposed" },
    sessionId,
    runtime.now(),
    ""
  );
  await recordEvent(runtime, config, event, event.event_id);
}
async function handleTurnStopping(payload, runtime) {
  const startedAt = Date.now();
  const outcome = emptyOutcome();
  const agent = payload?.agent;
  if (!agent || typeof agent !== "object") return outcome;
  const cwd = sessionCwd(agent);
  if (cwd === null) return outcome;
  const config = runtime.loadConfig(cwd);
  if (config === null) return outcome;
  registerSessionProject(runtime, config, cwd);
  const sessionId = sessionIdOf(agent);
  const turn = typeof payload.turn === "number" && Number.isFinite(payload.turn) ? payload.turn : 0;
  const events = await readSessionEvents(agent.session);
  const snapshot = extractTurnSnapshot(events, turn);
  const completionRequestId = completionRequestIdFor(sessionId, turn, snapshot);
  const questionPreview = snapshot.question.trim().length > 0 ? snapshot.question.trim().slice(0, WORKBENCH_QUESTION_PREVIEW_CHARS) : null;
  const persist = async (final2, details) => {
    const answerInfo = summarizeAnswerForWorkbench(details.answer);
    await recordWorkbenchTurn(runtime, config, {
      host: HOST,
      project_root: config.project_root,
      workspace: config.workspace,
      session_id: sessionId,
      turn,
      attempt: snapshot.assistant_count,
      turn_start_seq: snapshot.turn_start_seq,
      question: questionPreview,
      kind: details.kind,
      read_only: details.read_only,
      mode: config.mode,
      completion_request_id: completionRequestId,
      run_id: final2.run_id,
      verdict: details.verdict,
      action: details.action,
      enforced: details.enforced,
      completion_status: final2.completion_status,
      answer_verdict: answerInfo.answerVerdict,
      answer_status: answerInfo.answerStatus,
      answer_run_id: answerInfo.answerRunId,
      summary: details.summary === null ? null : details.summary.slice(0, WORKBENCH_SUMMARY_CHARS),
      missing_conditions: sanitizeWorkbenchMissingConditions(details.missing_conditions),
      duration_ms: Math.max(0, Date.now() - startedAt),
      occurred_at: runtime.now()
    });
    return final2;
  };
  if (config.dsh_version_range !== null && !isVersionSupported(config.dsh_version, config.dsh_version_range)) {
    const message = `Assay: DeepSeek Harness \u7248\u672C ${config.dsh_version} \u8D85\u51FA\u58F0\u660E\u8303\u56F4 >=${config.dsh_version_range.min} <${config.dsh_version_range.max_exclusive}\uFF0C\u9002\u914D\u5668\u62D2\u7EDD\u52A0\u8F7D\uFF08\u672A\u9A8C\u8BC1\uFF09`;
    runtime.logger.warn(message);
    return await persist(
      { ...outcome, refused: true, action: "refused", message },
      {
        kind: "refused",
        verdict: "UNKNOWN",
        read_only: snapshot.read_only,
        action: "refused",
        enforced: false,
        summary: message,
        missing_conditions: [],
        answer: null
      }
    );
  }
  const event = createCompletionEvent(config, sessionId, turn, snapshot, runtime.now());
  const ingest = await recordEvent(runtime, config, event);
  if (ingest === "conflict") {
    const message = "\u534F\u8BAE\u51B2\u7A81\uFF1A\u540C\u4E00\u4E8B\u4EF6\u952E\u7684\u8D1F\u8F7D\u6458\u8981\u4E0D\u4E00\u81F4\uFF0C\u62D2\u7EDD\u5904\u7406\uFF08\u672A\u9A8C\u8BC1\uFF09";
    runtime.logger.warn(`Assay: ${message}`);
    return await persist(
      {
        ...outcome,
        conflict: true,
        verdict: "UNKNOWN",
        action: "allow",
        read_only: snapshot.read_only,
        completion_request_id: completionRequestId,
        message
      },
      {
        kind: "conflict",
        verdict: "UNKNOWN",
        read_only: snapshot.read_only,
        action: "allow",
        enforced: false,
        summary: message,
        missing_conditions: [],
        answer: null
      }
    );
  }
  const duplicate = ingest === "duplicate";
  let answer = null;
  if (config.answer_verify && snapshot.question.length > 0 && snapshot.answer.length > 0) {
    answer = await runAnswerGate(runtime, config, snapshot.question, snapshot.answer, completionRequestId);
  }
  if (snapshot.read_only) {
    const answerInfo = summarizeAnswerForWorkbench(answer);
    const answerSkipped = answer !== null && typeof answer.status === "string" && answer.status.toUpperCase() === "SKIPPED";
    const final2 = {
      ...outcome,
      duplicate,
      action: "allow",
      read_only: true,
      completion_request_id: completionRequestId,
      answer,
      message: answerSkipped ? "\u53EA\u8BFB\u8F6E\u6B21\uFF1AAssay \u56DE\u590D\u9A8C\u8BC1\u4E0D\u53EF\u7528\uFF0C\u5DF2\u8DF3\u8FC7\uFF08\u672A\u9A8C\u8BC1\uFF09" : answer && answer.verdict === "PASS" ? "\u56DE\u590D\u9A8C\u8BC1 PASS\uFF08\u53EA\u8BFB\u8F6E\u6B21\uFF0C\u672A\u8FD0\u884C\u9879\u76EE Pack \u95E8\u7981\uFF09" : "\u53EA\u8BFB\u8F6E\u6B21\uFF1A\u672A\u8FD0\u884C\u9879\u76EE Pack \u95E8\u7981\uFF08\u672A\u9A8C\u8BC1\uFF09"
    };
    return await persist(final2, {
      kind: "answer",
      verdict: answerInfo.mainVerdict,
      read_only: true,
      action: "allow",
      enforced: false,
      summary: answerInfo.summary ?? final2.message,
      missing_conditions: answerInfo.missingConditions,
      answer
    });
  }
  const gate = await runGate(runtime, config, completionRequestId);
  if (gate === null) {
    const message = "\u95E8\u7981\u6545\u969C\uFF0C\u672A\u5F3A\u5236/\u672A\u9A8C\u8BC1";
    runtime.logger.warn(`Assay: ${message}`);
    const final2 = {
      ...outcome,
      ran: true,
      duplicate,
      fault: true,
      verdict: "UNKNOWN",
      action: "allow",
      read_only: false,
      completion_request_id: completionRequestId,
      answer,
      message
    };
    return await persist(final2, {
      kind: "gate_fault",
      verdict: "UNKNOWN",
      read_only: false,
      action: "allow",
      enforced: false,
      summary: message,
      missing_conditions: [],
      answer
    });
  }
  const decision = isRecord2(gate.decision) ? gate.decision : {};
  const rawVerdict = typeof decision.verdict === "string" ? decision.verdict : gate.verdict;
  const verdict = rawVerdict === "PASS" || rawVerdict === "FAILED" || rawVerdict === "UNKNOWN" ? rawVerdict : null;
  const feedback = isRecord2(decision.feedback) ? {
    summary: typeof decision.feedback.summary === "string" ? decision.feedback.summary : "",
    missing_conditions: Array.isArray(decision.feedback.missing_conditions) ? decision.feedback.missing_conditions : []
  } : null;
  const base = {
    ...outcome,
    ran: true,
    duplicate: duplicate || gate.reused === true,
    verdict,
    enforced: decision.enforced === true,
    read_only: false,
    completion_status: typeof decision.completion_status === "string" ? decision.completion_status : null,
    run_id: typeof gate.run_id === "string" ? gate.run_id : null,
    completion_request_id: completionRequestId,
    feedback,
    answer
  };
  const action = typeof decision.action === "string" ? decision.action : "";
  const ledgerAction = action.length > 0 ? action : null;
  let final;
  if (action === "deny_continue") {
    const reason = formatFeedback(decision);
    if (typeof agent.steer !== "function") {
      const message = `\u672A\u5F3A\u5236/\u672A\u9A8C\u8BC1\uFF1A\u5BBF\u4E3B\u672A\u63D0\u4F9B agent.steer\uFF0C\u65E0\u6CD5\u56DE\u5230\u540C\u4E00\u4E0A\u4E0B\u6587\u4FEE\u590D\u3002${feedback?.summary ?? ""}`;
      runtime.logger.warn(`Assay: ${message}`);
      final = { ...base, action: "allow", enforced: false, degraded: true, message };
    } else {
      try {
        agent.steer(createSteerMessage(reason));
        runtime.logger.info("Assay: \u9A8C\u8BC1\u5931\u8D25\uFF0C\u5DF2\u901A\u8FC7 agent.steer() \u56DE\u5230\u540C\u4E00\u4E0A\u4E0B\u6587\u7EE7\u7EED\u4FEE\u590D");
        final = { ...base, action: "block", steered: true, message: reason };
      } catch (error) {
        const message = `Assay: steer \u8C03\u7528\u5931\u8D25\uFF0C\u672A\u5F3A\u5236/\u672A\u9A8C\u8BC1\uFF1A${describeError(error)}`;
        runtime.logger.warn(message);
        final = { ...base, action: "allow", enforced: false, degraded: true, fault: true, message };
      }
    }
  } else if (action === "request_review") {
    const message = "\u672A\u9A8C\u8BC1\uFF0C\u9700\u4EBA\u5DE5\u786E\u8BA4\uFF08\u8F6E\u6B21\u653E\u884C\uFF0C\u4F46\u5B8C\u6210\u672A\u9A8C\u8BC1\uFF09";
    runtime.logger.warn(`Assay: ${message}`);
    final = { ...base, action: "request_review", message };
  } else if (action === "allow") {
    const verified = decision.verdict === "PASS" && base.completion_status === "verified";
    const label = typeof decision.feedback?.display_label === "string" ? decision.feedback.display_label : "";
    const message = verified ? label || "\u5DF2\u9A8C\u8BC1\uFF08PASS\uFF09" : `${label || "\u672A\u5F3A\u5236/\u672A\u9A8C\u8BC1"}\uFF1B\u5B8C\u6210\u672A\u9A8C\u8BC1`;
    if (verified) runtime.logger.info(`Assay: ${message}`);
    else runtime.logger.warn(`Assay: ${message}`);
    final = { ...base, action: "allow", message };
  } else {
    const message = `Assay: \u672A\u77E5\u95E8\u7981\u52A8\u4F5C ${action || "<empty>"}\uFF0C\u672A\u5F3A\u5236/\u672A\u9A8C\u8BC1`;
    runtime.logger.warn(message);
    final = { ...base, action: "unverified", enforced: false, message };
  }
  const feedbackSummary = feedback !== null && feedback.summary.trim().length > 0 ? feedback.summary.trim() : final.message;
  return await persist(final, {
    kind: "pack",
    verdict: base.verdict ?? "UNKNOWN",
    read_only: false,
    action: ledgerAction ?? final.action,
    enforced: final.enforced,
    summary: feedbackSummary,
    missing_conditions: feedback?.missing_conditions ?? [],
    answer
  });
}
function isRootAgent(ctx, agent) {
  try {
    const subagents = ctx.get?.("subagents");
    if (subagents && typeof subagents.rootOf === "function") {
      return subagents.rootOf(agent) === agent;
    }
    const agents = ctx.get?.("agents");
    if (agents && typeof agents.rootOf === "function") {
      return agents.rootOf(agent) === agent;
    }
  } catch {
  }
  return true;
}
function parseWorkbenchOverviewRequest(raw) {
  if (!isRecord2(raw)) return { ok: false, message: "request body must be a JSON object" };
  const allowedKeys = /* @__PURE__ */ new Set(["range", "status", "project", "search", "limit"]);
  for (const key of Object.keys(raw)) {
    if (!allowedKeys.has(key)) return { ok: false, message: `unknown field: ${key}` };
  }
  let range = "all";
  if (raw.range !== void 0 && raw.range !== null) {
    if (typeof raw.range !== "string" || !WORKBENCH_QUERY_RANGES.includes(raw.range.trim())) {
      return { ok: false, message: `range must be one of ${WORKBENCH_QUERY_RANGES.join(", ")}` };
    }
    range = raw.range.trim();
  }
  let status = null;
  if (raw.status !== void 0 && raw.status !== null) {
    if (typeof raw.status !== "string") return { ok: false, message: "status must be a string" };
    const normalized = raw.status.trim().toUpperCase();
    if (!WORKBENCH_STATUSES.includes(normalized)) {
      return { ok: false, message: `status must be one of ${WORKBENCH_STATUSES.join(", ")}` };
    }
    status = normalized;
  }
  let project = null;
  if (raw.project !== void 0 && raw.project !== null) {
    if (typeof raw.project !== "string" || raw.project.trim().length === 0) {
      return { ok: false, message: "project must be a non-empty string" };
    }
    project = raw.project.trim();
    if (project.length > 1e3) return { ok: false, message: "project must be at most 1000 characters" };
  }
  let search = null;
  if (raw.search !== void 0 && raw.search !== null) {
    if (typeof raw.search !== "string") return { ok: false, message: "search must be a string" };
    const trimmed = raw.search.trim();
    if (trimmed.length > WORKBENCH_SEARCH_MAX_CHARS) {
      return { ok: false, message: `search must be at most ${WORKBENCH_SEARCH_MAX_CHARS} characters` };
    }
    search = trimmed.length > 0 ? trimmed : null;
  }
  let limit = WORKBENCH_DEFAULT_LIMIT;
  if (raw.limit !== void 0 && raw.limit !== null) {
    if (typeof raw.limit !== "number" || !Number.isInteger(raw.limit) || raw.limit < 1 || raw.limit > WORKBENCH_CLI_LIMIT) {
      return { ok: false, message: `limit must be an integer between 1 and ${WORKBENCH_CLI_LIMIT}` };
    }
    limit = raw.limit;
  }
  return { ok: true, value: { range, status, project, search, limit } };
}
function workbenchJsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}
function workbenchErrorResponse(status, code, message) {
  return workbenchJsonResponse(status, { ok: false, error: { code, message } });
}
function isAssayProjectRoot(root) {
  try {
    if (!statSync2(root).isDirectory()) return false;
  } catch {
    return false;
  }
  return existsSync2(path2.join(root, ".assay", "assay.db")) || existsSync2(path2.join(root, "assay.config.json"));
}
function workspacePathFrom(item) {
  if (typeof item === "string") return item.trim().length > 0 ? item : null;
  if (!isRecord2(item)) return null;
  for (const key of ["path", "project_root", "projectRoot", "root", "cwd", "workspacePath", "workspace"]) {
    const value = item[key];
    if (typeof value === "string" && value.trim().length > 0) return value;
  }
  return null;
}
async function discoverWorkbenchProjects(options) {
  const candidates = [];
  if (typeof options.projectRoot === "string" && options.projectRoot.trim().length > 0) {
    candidates.push(options.projectRoot.trim());
  }
  const workbenchDir = options.workbenchDir ?? options.runtime.workbenchDir;
  if (workbenchDir) {
    for (const entry of readWorkbenchProjectRegistry(workbenchDir)) candidates.push(entry.project_root);
  }
  if (typeof options.workspaceRegistry === "function") {
    try {
      const list = await options.workspaceRegistry();
      const items = Array.isArray(list) ? list : isRecord2(list) && Array.isArray(list.workspaces) ? list.workspaces : isRecord2(list) && Array.isArray(list.items) ? list.items : [];
      for (const item of items) {
        const workspacePath = workspacePathFrom(item);
        if (workspacePath !== null) candidates.push(workspacePath);
      }
    } catch (error) {
      options.runtime.logger.warn(`Assay: workspaceRegistry discovery failed: ${describeError(error)}`);
    }
  }
  const seen = /* @__PURE__ */ new Set();
  const discovered = [];
  for (const candidate of candidates) {
    if (discovered.length >= WORKBENCH_MAX_PROJECTS) break;
    const trimmed = candidate.trim();
    if (trimmed.length === 0) continue;
    const root = path2.resolve(trimmed);
    const key = projectRootKey(root);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!isAssayProjectRoot(root)) continue;
    discovered.push({ root, name: path2.basename(root) || root });
  }
  return discovered;
}
function selectWorkbenchProjects(projects, project) {
  if (project === null) return [...projects];
  const key = projectRootKey(project);
  return projects.filter((item) => projectRootKey(item.root) === key || item.name === project);
}
function projectFingerprint(root) {
  const files = [
    ".assay/assay.db",
    ".assay/assay.db-wal",
    ".assay/assay.db-shm",
    ".assay/deepseek-harness.json",
    "assay.config.json"
  ];
  return files.map((rel) => {
    try {
      const stat = statSync2(path2.join(root, ...rel.split("/")));
      return `${rel}:${stat.mtimeMs}:${stat.size}`;
    } catch {
      return `${rel}:-`;
    }
  }).join("|");
}
function resolveProjectQueryConfig(projectRoot, options) {
  const configFile = path2.join(projectRoot, ".assay", "deepseek-harness.json");
  let config = null;
  if (existsSync2(configFile)) {
    config = loadDshConfig(projectRoot, configFile, options.runtime.logger);
    if (config === null) throw new Error("invalid .assay/deepseek-harness.json");
  } else if (options.fallbackConfig) {
    config = options.fallbackConfig;
  } else {
    throw new Error("missing .assay/deepseek-harness.json");
  }
  const timeoutLimit = options.queryTimeoutSeconds ?? WORKBENCH_QUERY_TIMEOUT_SECONDS;
  return {
    ...config,
    project_root: projectRoot,
    timeout_seconds: Math.max(1, Math.min(config.timeout_seconds, timeoutLimit))
  };
}
function parseCliWorkbenchPayload(raw) {
  if (!isRecord2(raw) || !isRecord2(raw.overview) || !Array.isArray(raw.records)) return null;
  return raw;
}
async function queryWorkbenchProject(project, query, options, cache) {
  const queryArgs = [
    "workbench",
    "query",
    "--json",
    "--range",
    query.range,
    "--limit",
    String(WORKBENCH_CLI_LIMIT),
    ...query.status === null ? [] : ["--status", query.status],
    ...query.search === null ? [] : ["--search", query.search]
  ];
  const cacheKey = `${projectRootKey(project.root)}\0${query.range}\0${query.status ?? ""}\0${query.search ?? ""}`;
  const fingerprint = projectFingerprint(project.root);
  const nowMs = options.nowMs ? options.nowMs() : Date.now();
  const cacheTtlMs = options.cacheTtlMs ?? WORKBENCH_CACHE_TTL_MS;
  const cached = cache.get(cacheKey);
  if (cached && cached.fingerprint === fingerprint && nowMs - cached.cachedAt < cacheTtlMs) {
    return { root: project.root, name: project.name, ok: true, error: null, data: cached.data };
  }
  let config;
  try {
    config = resolveProjectQueryConfig(project.root, options);
  } catch (error) {
    return {
      root: project.root,
      name: project.name,
      ok: false,
      error: { code: "PROJECT_CONFIG_UNAVAILABLE", message: describeError(error) },
      data: null
    };
  }
  let result;
  try {
    result = await options.runtime.runAssay(config, queryArgs);
  } catch (error) {
    return {
      root: project.root,
      name: project.name,
      ok: false,
      error: { code: "PROJECT_QUERY_FAILED", message: describeError(error) },
      data: null
    };
  }
  if (result.error) {
    return {
      root: project.root,
      name: project.name,
      ok: false,
      error: { code: "PROJECT_QUERY_FAILED", message: result.error },
      data: null
    };
  }
  if (result.code !== 0) {
    const detail = (result.stderr || result.stdout).trim().slice(0, 500);
    return {
      root: project.root,
      name: project.name,
      ok: false,
      error: {
        code: "PROJECT_QUERY_FAILED",
        message: `workbench query failed (exit ${String(result.code)})${detail.length > 0 ? `: ${detail}` : ""}`
      },
      data: null
    };
  }
  const parsedPayload = parseLastJsonLine(result.stdout);
  if (isRecord2(parsedPayload) && !isProtocolCompatible(parsedPayload)) {
    return {
      root: project.root,
      name: project.name,
      ok: false,
      error: {
        code: "PROTOCOL_INCOMPATIBLE",
        message: `workbench query protocol ${String(parsedPayload.protocol_version ?? "<none>")} is incompatible with host bridge ${HOST_PROTOCOL_VERSION}`
      },
      data: null
    };
  }
  const payload = parseCliWorkbenchPayload(parsedPayload);
  if (payload === null) {
    return {
      root: project.root,
      name: project.name,
      ok: false,
      error: { code: "PROJECT_QUERY_INVALID", message: "workbench query returned no valid JSON payload" },
      data: null
    };
  }
  cache.set(cacheKey, { fingerprint, cachedAt: nowMs, data: payload });
  if (cache.size > WORKBENCH_CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (typeof oldest === "string") cache.delete(oldest);
  }
  return { root: project.root, name: project.name, ok: true, error: null, data: payload };
}
async function mapWithConcurrency(items, limit, worker) {
  if (items.length === 0) return [];
  const width = Math.max(1, Math.min(Math.floor(limit), items.length));
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: width }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}
function safeCount(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}
function passRateValue(pass, total) {
  return total === 0 ? null : Math.round(pass / total * 1e4) / 1e4;
}
function utcDateFromTimestamp(value) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : value.slice(0, 10);
}
function addUtcDaysValue(date, delta) {
  const parsed = /* @__PURE__ */ new Date(`${date}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + delta);
  return parsed.toISOString().slice(0, 10);
}
function mergeWorkbenchPayloads(outcomes, query, generatedAt) {
  let total = 0;
  let pass = 0;
  let failed = 0;
  let unknown = 0;
  const byStatus = { PASS: 0, FAILED: 0, UNKNOWN: 0 };
  const byKind = Object.fromEntries(
    WORKBENCH_KINDS.map((kind) => [kind, { total: 0, pass: 0, failed: 0, unknown: 0 }])
  );
  const dailyMap = /* @__PURE__ */ new Map();
  const projectMap = /* @__PURE__ */ new Map();
  const reasonCounts = /* @__PURE__ */ new Map();
  let sessions = 0;
  let durationWeighted = 0;
  let durationSamples = 0;
  const records = [];
  for (const outcome of outcomes) {
    if (!outcome.ok || outcome.data === null) continue;
    const overview = outcome.data.overview;
    const itemTotal = safeCount(overview.total);
    const itemPass = safeCount(overview.pass);
    const itemFailed = safeCount(overview.failed);
    const itemUnknown = safeCount(overview.unknown);
    total += itemTotal;
    pass += itemPass;
    failed += itemFailed;
    unknown += itemUnknown;
    byStatus.PASS += itemPass;
    byStatus.FAILED += itemFailed;
    byStatus.UNKNOWN += itemUnknown;
    sessions += safeCount(overview.sessions);
    if (isRecord2(overview.by_kind)) {
      for (const kind of WORKBENCH_KINDS) {
        const stats = overview.by_kind[kind];
        if (!isRecord2(stats)) continue;
        byKind[kind].total += safeCount(stats.total);
        byKind[kind].pass += safeCount(stats.pass);
        byKind[kind].failed += safeCount(stats.failed);
        byKind[kind].unknown += safeCount(stats.unknown);
      }
    }
    if (Array.isArray(overview.daily)) {
      for (const bucket of overview.daily) {
        if (!isRecord2(bucket) || typeof bucket.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(bucket.date)) {
          continue;
        }
        const current = dailyMap.get(bucket.date) ?? { date: bucket.date, total: 0, pass: 0, failed: 0, unknown: 0 };
        current.total += safeCount(bucket.total);
        current.pass += safeCount(bucket.pass);
        current.failed += safeCount(bucket.failed);
        current.unknown += safeCount(bucket.unknown);
        dailyMap.set(bucket.date, current);
      }
    }
    let projectEntries = [];
    if (Array.isArray(overview.by_project)) projectEntries = overview.by_project;
    if (projectEntries.length === 0) {
      projectEntries = [
        {
          project_root: outcome.root,
          name: outcome.name,
          total: itemTotal,
          pass: itemPass,
          failed: itemFailed,
          unknown: itemUnknown
        }
      ];
    }
    for (const entry of projectEntries) {
      if (!isRecord2(entry)) continue;
      const rawRoot = typeof entry.project_root === "string" && entry.project_root.trim().length > 0 ? entry.project_root.trim() : outcome.root;
      const root = path2.resolve(rawRoot);
      const key = projectRootKey(root);
      const name2 = typeof entry.name === "string" && entry.name.trim().length > 0 ? entry.name.trim() : path2.basename(root) || root;
      const current = projectMap.get(key) ?? { project_root: root, name: name2, total: 0, pass: 0, failed: 0, unknown: 0, pass_rate: null };
      current.total += safeCount(entry.total);
      current.pass += safeCount(entry.pass);
      current.failed += safeCount(entry.failed);
      current.unknown += safeCount(entry.unknown);
      current.pass_rate = passRateValue(current.pass, current.total);
      projectMap.set(key, current);
    }
    if (Array.isArray(overview.failure_reasons)) {
      for (const reason of overview.failure_reasons) {
        if (!isRecord2(reason) || typeof reason.key !== "string" || reason.key.length === 0) continue;
        const count = safeCount(reason.count);
        if (count === 0) continue;
        reasonCounts.set(reason.key, (reasonCounts.get(reason.key) ?? 0) + count);
      }
    }
    if (typeof overview.average_duration_ms === "number" && Number.isFinite(overview.average_duration_ms) && overview.average_duration_ms >= 0) {
      const samples = safeCount(overview.duration_samples);
      if (samples > 0) {
        durationWeighted += overview.average_duration_ms * samples;
        durationSamples += samples;
      }
    }
    for (const record of outcome.data.records) {
      if (isRecord2(record)) records.push(record);
    }
  }
  const dates = [...dailyMap.keys()].sort();
  const today = utcDateFromTimestamp(generatedAt);
  let dailyStart = null;
  let dailyEnd = null;
  if (query.range === "today") {
    dailyStart = today;
    dailyEnd = today;
  } else if (query.range === "7d") {
    dailyStart = addUtcDaysValue(today, -6);
    dailyEnd = today;
  } else if (query.range === "30d") {
    dailyStart = addUtcDaysValue(today, -29);
    dailyEnd = today;
  } else if (dates.length > 0) {
    dailyStart = dates[0] ?? null;
    dailyEnd = dates[dates.length - 1] ?? null;
  }
  const daily = [];
  if (dailyStart !== null && dailyEnd !== null) {
    let cursor = dailyStart;
    let guard = 0;
    while (cursor <= dailyEnd && guard < 3660) {
      daily.push(dailyMap.get(cursor) ?? { date: cursor, total: 0, pass: 0, failed: 0, unknown: 0 });
      cursor = addUtcDaysValue(cursor, 1);
      guard += 1;
    }
  }
  const byProject = [...projectMap.values()].sort(
    (left, right) => right.total - left.total || left.name.localeCompare(right.name)
  );
  const failureReasons = [...reasonCounts.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])).slice(0, 10).map(([key, count]) => ({ key, count }));
  const sortedRecords = records.slice().sort((left, right) => {
    const leftCreated = typeof left.created_at === "string" ? left.created_at : "";
    const rightCreated = typeof right.created_at === "string" ? right.created_at : "";
    const leftTime = Date.parse(leftCreated);
    const rightTime = Date.parse(rightCreated);
    if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
      return rightTime - leftTime;
    }
    const lexical = rightCreated.localeCompare(leftCreated);
    if (lexical !== 0) return lexical;
    const leftId = typeof left.record_id === "string" ? left.record_id : "";
    const rightId = typeof right.record_id === "string" ? right.record_id : "";
    return rightId.localeCompare(leftId);
  });
  return {
    overview: {
      total,
      pass,
      failed,
      unknown,
      pass_rate: passRateValue(pass, total),
      by_status: byStatus,
      by_kind: byKind,
      daily,
      by_project: byProject,
      failure_reasons: failureReasons,
      average_duration_ms: durationSamples === 0 ? null : Math.round(durationWeighted / durationSamples),
      duration_samples: durationSamples,
      sessions
    },
    records: sortedRecords.slice(0, query.limit)
  };
}
function createWorkbenchOverviewHandler(options) {
  const cache = /* @__PURE__ */ new Map();
  const maxConcurrency = options.maxConcurrency ?? WORKBENCH_MAX_CONCURRENCY;
  return async (request) => {
    if (typeof request?.method === "string" && request.method.toUpperCase() !== "POST") {
      return workbenchErrorResponse(405, "assay-workbench/method-not-allowed", "only POST is supported");
    }
    if (typeof request?.json !== "function") {
      return workbenchErrorResponse(400, "assay-workbench/bad-request", "request body is not readable");
    }
    let rawBody;
    try {
      rawBody = await request.json();
    } catch {
      return workbenchErrorResponse(400, "assay-workbench/bad-request", "body is not valid JSON");
    }
    const parsed = parseWorkbenchOverviewRequest(rawBody);
    if (!parsed.ok) {
      return workbenchErrorResponse(400, "assay-workbench/bad-request", parsed.message);
    }
    const query = parsed.value;
    const discovered = await discoverWorkbenchProjects(options);
    const selected = selectWorkbenchProjects(discovered, query.project);
    if (query.project !== null && selected.length === 0) {
      return workbenchErrorResponse(
        400,
        "assay-workbench/invalid-project",
        `project is not in the discovered project list: ${query.project}`
      );
    }
    const outcomes = await mapWithConcurrency(
      selected,
      maxConcurrency,
      (project) => queryWorkbenchProject(project, query, options, cache)
    );
    const generatedAt = options.now ? options.now() : options.runtime.now();
    const merged = mergeWorkbenchPayloads(outcomes, query, generatedAt);
    const projects = outcomes.map((outcome) => {
      if (!outcome.ok || outcome.data === null) {
        return {
          id: outcome.root,
          root: outcome.root,
          name: outcome.name,
          ok: false,
          error: outcome.error,
          summary: null
        };
      }
      const overview = outcome.data.overview;
      const itemTotal = safeCount(overview.total);
      const itemPass = safeCount(overview.pass);
      return {
        id: outcome.root,
        root: outcome.root,
        name: outcome.name,
        ok: true,
        error: null,
        summary: {
          total: itemTotal,
          pass: itemPass,
          failed: safeCount(overview.failed),
          unknown: safeCount(overview.unknown),
          pass_rate: passRateValue(itemPass, itemTotal)
        }
      };
    });
    return workbenchJsonResponse(200, {
      ok: true,
      value: {
        spec_version: "0.1.0",
        generated_at: generatedAt,
        range: query.range,
        filters: {
          status: query.status,
          project: query.project,
          search: query.search,
          limit: query.limit
        },
        projects,
        overview: merged.overview,
        records: merged.records
      }
    });
  };
}
function registerHostPostRoute(ctx, routePath, handler, runtime, label) {
  if (typeof ctx.inject !== "function" || typeof ctx.effect !== "function") return false;
  try {
    ctx.inject(["connection"], (scoped) => {
      try {
        const connection = scoped.get?.("connection");
        if (!isRecord2(connection) || !isRecord2(connection.fetch)) return;
        const fetchService = connection.fetch;
        if (typeof fetchService.register !== "function") return;
        if (typeof scoped.effect !== "function") return;
        const register = fetchService.register.bind(fetchService);
        scoped.effect(
          () => register({
            path: routePath,
            methods: ["POST"],
            requestBody: "buffered",
            fetch: handler
          }),
          label
        );
      } catch (error) {
        runtime?.logger.warn(`${label} registration failed: ${describeError(error)}`);
      }
    });
    return true;
  } catch (error) {
    runtime?.logger.warn(`${label} registration failed: ${describeError(error)}`);
    return false;
  }
}
function registerWorkbenchHostRoute(ctx, handler, runtime) {
  return registerHostPostRoute(ctx, WORKBENCH_ROUTE_PATH, handler, runtime, "assay: workbench overview route");
}
function registerAssaySettingsHostRoute(ctx, handler, runtime) {
  return registerHostPostRoute(ctx, ASSAY_SETTINGS_ROUTE_PATH, handler, runtime, "assay: settings route");
}
function resolveApplyFallbackConfig(explicitConfigPath, runtime) {
  if (!explicitConfigPath) return null;
  const absolute = path2.resolve(explicitConfigPath);
  const parent = path2.dirname(absolute);
  const cwd = path2.basename(parent) === ".assay" ? path2.dirname(parent) : parent;
  return loadDshConfig(cwd, absolute, runtime.logger);
}
function apply(ctx, config = {}) {
  if (!ctx || typeof ctx.on !== "function") return;
  const explicitConfigPath = config.config_path ?? config.configPath;
  const workbenchDir = resolveWorkbenchDir({
    ...config.workbench_dir === void 0 ? {} : { workbenchDir: config.workbench_dir },
    ...config.dsh_home === void 0 ? {} : { dshHome: config.dsh_home }
  });
  const getHostService = (serviceName) => {
    try {
      if (typeof ctx.get === "function") {
        const service = ctx.get(serviceName);
        if (service !== void 0 && service !== null) return service;
      }
      return ctx[serviceName];
    } catch {
      return safeInvoke(() => ctx[serviceName], void 0);
    }
  };
  const runtime = createNodeRuntime({
    ...explicitConfigPath === void 0 ? {} : { explicitConfigPath },
    workbenchDir,
    getLlm: () => getHostService("llm"),
    getModelController: () => getHostService("modelController"),
    getModelSelection: () => {
      const service = getHostService("agentDefaultModel");
      return isRecord2(service) && typeof service.currentSelection === "function" ? service.currentSelection() : null;
    },
    ...config.judge_timeout_ms === void 0 ? {} : { judgeTimeoutMs: config.judge_timeout_ms }
  });
  const fallbackConfig = resolveApplyFallbackConfig(explicitConfigPath, runtime);
  const projectRoot = config.project_root ?? fallbackConfig?.project_root ?? null;
  const workbenchHandler = createWorkbenchOverviewHandler({
    runtime,
    workbenchDir,
    ...projectRoot === null ? {} : { projectRoot },
    ...fallbackConfig === null ? {} : { fallbackConfig },
    workspaceRegistry: () => {
      try {
        const registry = ctx.get?.("workspaceRegistry");
        if (isRecord2(registry) && typeof registry.list === "function") {
          return registry.list.call(registry);
        }
      } catch (error) {
        runtime.logger.warn(`Assay: workspaceRegistry lookup failed: ${describeError(error)}`);
      }
      return [];
    }
  });
  registerWorkbenchHostRoute(ctx, workbenchHandler, runtime);
  const settingsHandler = createAssaySettingsHandler({ runtime, workbenchDir });
  registerAssaySettingsHostRoute(ctx, settingsHandler, runtime);
  ctx.on("agent/created", async (payload) => {
    try {
      if (!payload?.agent || !isRootAgent(ctx, payload.agent)) return;
      await handleSessionCreated(payload, runtime);
    } catch (error) {
      runtime.logger.warn(`Assay: session start hook error: ${describeError(error)}`);
    }
  });
  ctx.on("agent/turn-stopping", async (payload) => {
    try {
      if (!payload?.agent || !isRootAgent(ctx, payload.agent)) return;
      await handleTurnStopping(payload, runtime);
    } catch (error) {
      runtime.logger.warn(`Assay: turn-stopping hook error (\u672A\u9A8C\u8BC1): ${describeError(error)}`);
    }
  });
  ctx.on("agent/disposed", (payload) => {
    try {
      if (!payload?.agent || !isRootAgent(ctx, payload.agent)) return;
      void handleSessionDisposed(payload, runtime).catch((error) => {
        runtime.logger.warn(`Assay: session end hook error: ${describeError(error)}`);
      });
    } catch (error) {
      runtime.logger.warn(`Assay: session end hook error: ${describeError(error)}`);
    }
  });
  runtime.logger.info(`Assay: DeepSeek Harness adapter registered (${ADAPTER_VERSION})`);
}
export {
  ADAPTER_NAME,
  ADAPTER_VERSION,
  HOST,
  apply,
  buildJudgeModelCatalog,
  completionRequestIdFor,
  createAssaySettingsHandler,
  createCompletionEvent,
  createNodeRuntime,
  createWorkbenchOverviewHandler,
  extractTurnSnapshot,
  formatFeedback,
  handleSessionCreated,
  handleSessionDisposed,
  handleTurnStopping,
  inject,
  isRootAgent,
  isVersionSupported,
  loadDshConfig,
  loadExternalJudgeSettings,
  name,
  normalizeModelSelection,
  parseWorkbenchOverviewRequest,
  probeExternalJudge,
  readExternalJudgeSettings,
  readWorkbenchProjectRegistry,
  registerAssaySettingsHostRoute,
  registerWorkbenchHostRoute,
  resetAnswerGateSkipCache,
  resolveConfigPath,
  resolveDshAssayCli,
  resolveWorkbenchDir,
  runAnswerGate,
  runDshJudgeForRequest,
  writeExternalJudgeSettings,
  writeWorkbenchProjectRegistry
};
