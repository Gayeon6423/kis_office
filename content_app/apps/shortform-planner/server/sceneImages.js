import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const defaultPublicDir = path.join(appRoot, "public");
const PNG_DATA_PREFIX = "data:image/png;base64,";
const SESSION_ID_PATTERN = /session\s+id:\s*([0-9a-f]{8}-[0-9a-f-]{27,})/iu;
const ANSI_PATTERN = /\x1b\[[0-?]*[ -/]*[@-~]/gu;

export const SCENE_IMAGE_CONCURRENCY = 3;
export const SCENE_IMAGE_TIMEOUT_MS = 240_000;

export function buildSceneImagePrompt(imagePrompt) {
  const prompt = String(imagePrompt ?? "").trim();
  return [
    "You must actually invoke the $imagegen tool in this turn. Generate ONE image now.",
    "Aspect ratio: 2:3",
    "Size: 1024x1536",
    `Prompt: ${prompt} 세로형 숏폼 영상 한 장면, 실사풍, 텍스트·자막·워터마크 없이`,
    "Do not run shell commands. End turn after the image is generated."
  ].join("\n");
}

export function buildCodexArgs(imagePrompt) {
  return [
    "exec",
    "--skip-git-repo-check",
    "--sandbox",
    "workspace-write",
    "-c",
    "sandbox_workspace_write.network_access=true",
    buildSceneImagePrompt(imagePrompt)
  ];
}

export function parseSessionId(stdout) {
  return String(stdout ?? "").replace(ANSI_PATTERN, "").match(SESSION_ID_PATTERN)?.[1] || "";
}

export function extractLargestPng(jsonl) {
  const candidates = [];
  for (const line of String(jsonl ?? "").split(/\r?\n/u)) {
    if (!line.includes(PNG_DATA_PREFIX)) continue;
    try {
      collectInputImages(JSON.parse(line), candidates);
    } catch {
      // 손상되거나 아직 완결되지 않은 줄은 건너뛴다.
    }
  }
  const largest = candidates.sort((left, right) => right.length - left.length)[0];
  if (!largest) return null;
  const buffer = Buffer.from(largest.slice(PNG_DATA_PREFIX.length), "base64");
  if (!isPng(buffer)) return null;
  return buffer;
}

export async function findSessionRollout({
  sessionId,
  sessionsRoot = path.join(os.homedir(), ".codex", "sessions"),
  now = new Date(),
  fsImpl = fs
}) {
  for (const date of [now, previousDay(now)]) {
    const directory = path.join(sessionsRoot, dateFolder(date));
    let entries;
    try {
      entries = await fsImpl.readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error?.code === "ENOENT") continue;
      throw error;
    }
    const match = entries.find((entry) => {
      const name = typeof entry === "string" ? entry : entry.name;
      const isFile = typeof entry === "string" || entry.isFile?.();
      return isFile && name.startsWith("rollout-") && name.endsWith(`-${sessionId}.jsonl`);
    });
    if (match) {
      return path.join(directory, typeof match === "string" ? match : match.name);
    }
  }
  return "";
}

export async function mapWithConcurrency(items, concurrency, worker) {
  const list = Array.from(items || []);
  const results = new Array(list.length);
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, Math.trunc(concurrency) || 1), list.length);
  const runners = Array.from({ length: workerCount }, async () => {
    while (cursor < list.length) {
      const position = cursor;
      cursor += 1;
      results[position] = await worker(list[position], position);
    }
  });
  await Promise.all(runners);
  return results;
}

export function createSceneImageGenerator({
  spawnImpl = spawn,
  fsImpl = fs,
  sessionsRoot = path.join(os.homedir(), ".codex", "sessions"),
  publicDir = defaultPublicDir,
  cwd = appRoot,
  now = () => new Date(),
  randomBytesImpl = randomBytes,
  concurrency = SCENE_IMAGE_CONCURRENCY,
  timeoutMs = SCENE_IMAGE_TIMEOUT_MS
} = {}) {
  async function generateScenes(scenes, { onEvent = () => {} } = {}) {
    const normalized = Array.isArray(scenes) ? scenes.map(normalizeSceneRequest) : [];
    const runId = createRunId(now(), randomBytesImpl);
    const outputDir = path.join(publicDir, "generated", runId);
    let ok = 0;
    let failed = 0;
    let fatalError = null;

    await fsImpl.mkdir(outputDir, { recursive: true });

    const valid = [];
    for (const scene of normalized) {
      if (!scene.validIndex) {
        failed += 1;
        onEvent({ type: "scene_image_error", index: scene.index, message: "장면 번호가 올바르지 않습니다." });
      } else if (!scene.imagePrompt) {
        failed += 1;
        onEvent({ type: "scene_image_error", index: scene.index, message: "이미지 프롬프트가 비어 있습니다." });
      } else {
        valid.push(scene);
      }
    }

    await mapWithConcurrency(valid, concurrency, async (scene) => {
      if (fatalError) return;
      try {
        const filename = `scene_${scene.index}.png`;
        await generateOne({ scene, outputPath: path.join(outputDir, filename) });
        ok += 1;
        onEvent({ type: "scene_image", index: scene.index, url: `/generated/${runId}/${filename}` });
      } catch (error) {
        if (error?.code === "CODEX_CLI_NOT_FOUND") {
          fatalError ||= error;
          return;
        }
        failed += 1;
        onEvent({
          type: "scene_image_error",
          index: scene.index,
          message: publicFailureMessage(error)
        });
      }
    });

    if (fatalError) throw fatalError;
    return { ok, failed };
  }

  async function generateOne({ scene, outputPath }) {
    const result = await runCodex({
      imagePrompt: scene.imagePrompt,
      spawnImpl,
      cwd,
      timeoutMs
    });
    if (result.exitCode !== 0) {
      throw sceneImageError("CODEX_EXEC_FAILED", `codex exec가 종료 코드 ${result.exitCode}로 끝났습니다.`);
    }
    const sessionId = parseSessionId(result.stdout) || parseSessionId(result.stderr);
    if (!sessionId) {
      throw sceneImageError("SESSION_ID_MISSING", "codex 세션 ID를 확인하지 못했습니다.");
    }
    const rolloutPath = await findSessionRollout({
      sessionId,
      sessionsRoot,
      now: now(),
      fsImpl
    });
    if (!rolloutPath) {
      throw sceneImageError("SESSION_LOG_MISSING", "codex 세션 로그를 찾지 못했습니다.");
    }
    const jsonl = await fsImpl.readFile(rolloutPath, "utf8");
    const png = extractLargestPng(jsonl);
    if (!png) {
      throw sceneImageError("IMAGE_MISSING", "생성된 이미지 데이터를 찾지 못했습니다.");
    }
    await fsImpl.writeFile(outputPath, png);
  }

  return { generateScenes };
}

async function runCodex({ imagePrompt, spawnImpl, cwd, timeoutMs }) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnImpl("codex", buildCodexArgs(imagePrompt), {
        cwd,
        stdio: ["ignore", "pipe", "pipe"]
      });
    } catch (error) {
      reject(normalizeSpawnError(error));
      return;
    }

    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGTERM");
      reject(sceneImageError("SCENE_IMAGE_TIMEOUT", "장면 이미지 생성 시간이 초과되었습니다."));
    }, timeoutMs);

    child.stdout?.setEncoding?.("utf8");
    child.stderr?.setEncoding?.("utf8");
    child.stdout?.on("data", (chunk) => {
      stdout = appendLimited(stdout, chunk);
    });
    child.stderr?.on("data", (chunk) => {
      stderr = appendLimited(stderr, chunk);
    });
    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(normalizeSpawnError(error));
    });
    child.once("close", (exitCode, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode: exitCode ?? (signal ? 1 : 0), stdout, stderr });
    });
  });
}

function collectInputImages(value, candidates) {
  if (!value) return;
  if (Array.isArray(value)) {
    for (const item of value) collectInputImages(item, candidates);
    return;
  }
  if (typeof value !== "object") return;
  if (value.type === "input_image" && typeof value.image_url === "string" && value.image_url.startsWith(PNG_DATA_PREFIX)) {
    candidates.push(value.image_url);
  }
  for (const nested of Object.values(value)) collectInputImages(nested, candidates);
}

function normalizeSceneRequest(scene = {}) {
  const numeric = Number(scene.index);
  const index = Number.isFinite(numeric) ? Math.trunc(numeric) : 0;
  return {
    index,
    validIndex: Number.isSafeInteger(index) && index > 0,
    imagePrompt: String(scene.imagePrompt ?? "").trim()
  };
}

function createRunId(date, randomBytesImpl) {
  const stamp = date instanceof Date && Number.isFinite(date.getTime()) ? date.getTime() : Date.now();
  return `${stamp}-${randomBytesImpl(4).toString("hex")}`;
}

function previousDay(date) {
  const copy = new Date(date.getTime());
  copy.setDate(copy.getDate() - 1);
  return copy;
}

function dateFolder(date) {
  return [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join(path.sep);
}

function isPng(buffer) {
  return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
}

function appendLimited(current, chunk) {
  const next = current + String(chunk ?? "");
  return next.length > 1024 * 1024 ? next.slice(0, 1024 * 1024) : next;
}

function normalizeSpawnError(error) {
  if (error?.code === "ENOENT") {
    return sceneImageError("CODEX_CLI_NOT_FOUND", "codex CLI를 찾을 수 없습니다. Codex 설치와 로그인 상태를 확인해주세요.");
  }
  return sceneImageError("CODEX_SPAWN_FAILED", error?.message || "codex CLI를 실행하지 못했습니다.");
}

function publicFailureMessage(error) {
  if (error?.code === "SCENE_IMAGE_TIMEOUT") return "이미지 생성 시간이 초과되었습니다.";
  if (error?.code === "IMAGE_MISSING") return "이미지가 생성되지 않았습니다.";
  return "이미지 생성에 실패했습니다.";
}

function sceneImageError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

export const sceneImageGenerator = createSceneImageGenerator();
