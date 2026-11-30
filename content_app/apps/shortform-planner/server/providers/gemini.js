import { config } from "../config.js";

export async function streamGemini({ prompt, apiKey, modelId = config.geminiModelId, onToken }) {
  const key = apiKey || config.geminiApiKey;
  if (!key) throw new Error("API 키가 없습니다. Gemini API 키를 설정해주세요.");

  const url = new URL(`https://generativelanguage.googleapis.com/v1beta/models/${modelId}:streamGenerateContent`);
  url.searchParams.set("alt", "sse");
  url.searchParams.set("key", key);

  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }]
    })
  });

  if (!response.ok || !response.body) {
    throw new Error(`Gemini API 요청에 실패했습니다. (${response.status})`);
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
      const event = JSON.parse(dataLine.slice(6));
      const text = event.candidates?.[0]?.content?.parts?.map((item) => item.text || "").join("") || "";
      if (text) onToken(text);
      if (event.usageMetadata) {
        usage = {
          input_tokens: event.usageMetadata.promptTokenCount,
          output_tokens: event.usageMetadata.candidatesTokenCount
        };
      }
    }
  }
  return usage;
}
