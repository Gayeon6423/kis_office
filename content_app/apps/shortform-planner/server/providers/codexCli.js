import { spawn } from "node:child_process";

export const CODEX_CLI_TIMEOUT_MS = 240_000;

export function buildCodexCliArgs(prompt) {
  return [
    "exec",
    "--skip-git-repo-check",
    "--sandbox",
    "read-only",
    "-m",
    "gpt-5.6-terra",
    "-c",
    "model_reasoning_effort=medium",
    `${prompt}\n\n출력 규칙: JSONL 본문만 출력한다. 코드펜스·설명·머리말 금지.`
  ];
}

export async function streamCodexCli({
  prompt,
  onToken,
  spawnImpl = spawn,
  timeoutMs = CODEX_CLI_TIMEOUT_MS
}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnImpl("codex", buildCodexCliArgs(prompt), {
        stdio: ["ignore", "pipe", "pipe"]
      });
    } catch (error) {
      reject(error);
      return;
    }

    let stdoutBuffer = "";
    let stderr = "";
    let validJsonLines = 0;
    let settled = false;
    const finish = (callback) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback();
    };
    const timer = setTimeout(() => {
      finish(() => {
        child.kill("SIGTERM");
        reject(new Error("codex CLI 응답 시간이 초과되었습니다."));
      });
    }, timeoutMs);

    child.stdout?.setEncoding?.("utf8");
    child.stderr?.setEncoding?.("utf8");
    child.stdout?.on("data", (chunk) => {
      stdoutBuffer += String(chunk ?? "");
      stdoutBuffer = consumeCompleteLines(stdoutBuffer, (line) => {
        if (!isJsonLine(line)) return;
        validJsonLines += 1;
        onToken(`${line}\n`);
      });
    });
    child.stderr?.on("data", (chunk) => {
      stderr = appendLimited(stderr, chunk);
    });
    child.once("error", (error) => {
      finish(() => reject(error));
    });
    child.once("close", (exitCode, signal) => {
      finish(() => {
        if (stdoutBuffer && isJsonLine(stdoutBuffer)) {
          validJsonLines += 1;
          onToken(`${stdoutBuffer}\n`);
        }
        if (exitCode !== 0 || signal) {
          const error = new Error("codex CLI 생성이 비정상 종료되었습니다.");
          error.stderr = stderr;
          reject(error);
          return;
        }
        if (validJsonLines === 0) {
          reject(new Error("codex 응답에서 JSON을 찾지 못했습니다"));
          return;
        }
        resolve({});
      });
    });
  });
}

function consumeCompleteLines(buffer, consumeLine) {
  let start = 0;
  while (true) {
    const newline = buffer.indexOf("\n", start);
    if (newline === -1) return buffer.slice(start);
    consumeLine(buffer.slice(start, newline));
    start = newline + 1;
  }
}

function isJsonLine(line) {
  if (!line.startsWith("{")) return false;
  try {
    JSON.parse(line);
    return true;
  } catch {
    return false;
  }
}

function appendLimited(current, chunk) {
  const next = current + String(chunk ?? "");
  return next.length > 1024 * 1024 ? next.slice(0, 1024 * 1024) : next;
}
