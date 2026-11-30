import { config } from "../config.js";

export async function fetchBlogDocCount(keyword, credentials = {}) {
  const clientId = credentials.clientId || config.naverClientId;
  const clientSecret = credentials.clientSecret || config.naverClientSecret;
  if (!clientId || !clientSecret) {
    return { status: "unavailable", total: null };
  }

  const url = new URL("https://openapi.naver.com/v1/search/blog.json");
  url.searchParams.set("query", keyword);
  url.searchParams.set("display", "1");

  try {
    const response = await fetch(url, {
      headers: {
        "X-Naver-Client-Id": clientId,
        "X-Naver-Client-Secret": clientSecret
      }
    });
    if (!response.ok) return { status: "error", total: null };
    const json = await response.json();
    return { status: "ok", total: typeof json.total === "number" ? json.total : null };
  } catch {
    return { status: "error", total: null };
  }
}
