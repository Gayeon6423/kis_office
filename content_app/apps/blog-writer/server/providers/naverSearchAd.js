import crypto from "node:crypto";
import { config } from "../config.js";

export async function fetchSearchAdKeyword(keyword, credentials = {}) {
  const apiKey = credentials.apiKey || config.naverSearchAdApiKey;
  const secret = credentials.secret || config.naverSearchAdSecret;
  const customerId = credentials.customerId || config.naverSearchAdCustomerId;
  if (!apiKey || !secret || !customerId) {
    return { status: "unavailable", data: null };
  }

  const timestamp = Date.now().toString();
  const method = "GET";
  const path = "/keywordstool";
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${method}.${path}`)
    .digest("base64");
  const url = new URL(`https://api.searchad.naver.com${path}`);
  url.searchParams.set("hintKeywords", keyword);
  url.searchParams.set("showDetail", "1");

  try {
    const response = await fetch(url, {
      headers: {
        "X-Timestamp": timestamp,
        "X-API-KEY": apiKey,
        "X-Customer": customerId,
        "X-Signature": signature
      }
    });
    if (!response.ok) return { status: "error", data: null };
    return { status: "ok", data: await response.json() };
  } catch {
    return { status: "error", data: null };
  }
}
