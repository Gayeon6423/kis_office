import { spawn } from "node:child_process";

// 로그인된 로컬 codex CLI(ChatGPT 구독)로 텍스트를 생성한다. API 키 불필요.
// codex exec는 최종 답변만 stdout에 쓰고 진행 로그는 stderr로 보낸다(실측 2026-09-03).
export const CODEX_CLI_TIMEOUT_MS = 240_000;

export function buildCodexCliArgs(prompt) {
  return [
    "exec", "--skip-git-repo-check", "--sandbox", "read-only",
    "-m", "gpt-5.6-terra", "-c", "model_reasoning_effort=medium",
    `${prompt}\n\n출력 규칙: 요청한 본문만 출력한다. 머리말·맺음말·코드펜스 설명 금지.`
  ];
}

export async function streamCodexCli({ prompt, onToken, spawnImpl = spawn, timeoutMs = CODEX_CLI_TIMEOUT_MS }) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnImpl("codex", buildCodexCliArgs(prompt), { stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) { reject(error); return; }
    let stderr = ""; let settled = false;
    const finish = (cb) => { if (settled) return; settled = true; clearTimeout(timer); cb(); };
    const timer = setTimeout(() => finish(() => { child.kill("SIGTERM"); reject(new Error("codex CLI 응답 시간이 초과되었습니다.")); }), timeoutMs);
    child.stdout?.setEncoding?.("utf8");
    child.stderr?.setEncoding?.("utf8");
    child.stdout?.on("data", (chunk) => onToken(String(chunk ?? "")));
    child.stderr?.on("data", (chunk) => { stderr = (stderr + String(chunk ?? "")).slice(-4000); });
    child.once("error", (error) => finish(() => {
      if (error.code === "ENOENT") { const e = new Error("codex CLI를 찾을 수 없습니다. Codex 설치와 로그인 상태를 확인해주세요."); e.code = "CODEX_CLI_NOT_FOUND"; reject(e); return; }
      reject(error);
    }));
    child.once("close", (exitCode, signal) => finish(() => {
      if (exitCode !== 0 || signal) {
        const e = new Error(/login|auth|unauthorized/iu.test(stderr) ? "Codex 로그인이 필요합니다. 터미널에서 codex login을 실행해주세요." : "codex CLI 생성이 비정상 종료되었습니다.");
        e.stderr = stderr; reject(e); return;
      }
      resolve({ provider: "codex-cli", model: "gpt-5.6-terra" });
    }));
  });
}
