import { config } from "../config.js";

export async function streamClaude({ prompt, apiKey, modelId = config.claudeModelId, onToken }) {
  const key = apiKey || config.anthropicApiKey;
  if (!key) throw new Error("API 키가 없습니다. Claude API 키를 설정해주세요.");

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model: modelId,
      max_tokens: 8000,
      stream: true,
      messages: [{ role: "user", content: prompt }]
    })
  });

  if (!response.ok || !response.body) {
    throw new Error(`Claude API 요청에 실패했습니다. (${response.status})`);
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let usage = {};
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    // SSE 이벤트 구분은 서버에 따라 \n\n 또는 \r\n\r\n — 둘 다 처리
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() || "";
    for (const part of parts) {
      const dataLine = part.split(/\r?\n/).find((line) => line.startsWith("data: "));
      if (!dataLine) continue;
      const raw = dataLine.slice(6);
      if (raw === "[DONE]") continue;
      const event = JSON.parse(raw);
      if (event.type === "content_block_delta" && event.delta?.text) onToken(event.delta.text);
      if (event.type === "message_delta" && event.usage) usage = { ...usage, ...event.usage };
      if (event.type === "message_start" && event.message?.usage) usage = { ...usage, ...event.message.usage };
    }
  }
  return usage;
}
