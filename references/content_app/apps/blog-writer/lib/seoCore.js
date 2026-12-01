export function parseSearchCount(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const text = String(value).replaceAll(",", "").trim();
  if (/^<\s*10$/u.test(text)) return 0;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

export function normalizeCompIdx(value) {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).trim().toLowerCase();
  if (["낮음", "low", "l"].includes(text)) return "낮음";
  if (["중간", "medium", "mid", "m"].includes(text)) return "중간";
  if (["높음", "high", "h"].includes(text)) return "높음";
  return String(value).trim();
}

export function buildKeywordReport({ keyword, searchAdData = null, blogDocCount = null, sources = {} }) {
  const sourceStatuses = {
    searchAd: sources.searchAd || (searchAdData ? "ok" : "unavailable"),
    openApi: sources.openApi || (blogDocCount !== null && blogDocCount !== undefined ? "ok" : "unavailable")
  };

  const rows = Array.isArray(searchAdData?.keywordList) ? searchAdData.keywordList : [];
  const mainRow = findMainKeywordRow(rows, keyword);
  const mainMetrics = mainRow ? keywordMetrics(mainRow) : emptyMetrics();
  const totalMonthly =
    mainMetrics.monthlyPcQc !== null && mainMetrics.monthlyMobileQc !== null
      ? mainMetrics.monthlyPcQc + mainMetrics.monthlyMobileQc
      : null;
  const normalizedBlogDocCount = typeof blogDocCount === "number" && Number.isFinite(blogDocCount) ? blogDocCount : null;

  const relatedKeywords = rows
    .filter((row) => normalizeKeyword(row.relKeyword || row.keyword) !== normalizeKeyword(keyword))
    .map((row) => {
      const metrics = keywordMetrics(row);
      const relatedTotal =
        metrics.monthlyPcQc !== null && metrics.monthlyMobileQc !== null
          ? metrics.monthlyPcQc + metrics.monthlyMobileQc
          : null;
      return {
        keyword: row.relKeyword || row.keyword || "",
        totalMonthly: relatedTotal,
        compIdx: metrics.compIdx
      };
    })
    .filter((row) => row.keyword)
    .slice(0, 10);

  return {
    keyword,
    monthlyPcQc: mainMetrics.monthlyPcQc,
    monthlyMobileQc: mainMetrics.monthlyMobileQc,
    totalMonthly,
    compIdx: mainMetrics.compIdx,
    blogDocCount: normalizedBlogDocCount,
    relatedKeywords,
    sources: sourceStatuses,
    opportunity: scoreOpportunity({
      totalMonthly,
      blogDocCount: normalizedBlogDocCount,
      compIdx: mainMetrics.compIdx
    })
  };
}

export function scoreOpportunity({ totalMonthly, blogDocCount, compIdx }) {
  if (totalMonthly === null || blogDocCount === null || compIdx === null) {
    return {
      score: null,
      label: "데이터 소스 미연결",
      reason: "검색량, 경쟁 문서수, 경쟁도 중 일부 데이터가 없어 기회점수를 계산하지 않았습니다."
    };
  }

  const demandScore = clamp((Math.log10(totalMonthly + 1) / 5) * 100, 0, 100);
  const supplyRatio = blogDocCount / Math.max(totalMonthly, 1);
  const supplyScore = clamp(100 - Math.log10(supplyRatio + 1) * 32, 0, 100);
  const compScore = compIdx === "낮음" ? 100 : compIdx === "중간" ? 65 : compIdx === "높음" ? 35 : 50;
  const score = Math.round(demandScore * 0.38 + supplyScore * 0.42 + compScore * 0.2);
  const label = score >= 70 ? "공략 추천" : score >= 45 ? "보통" : "경쟁 심함";
  const reason = `월 검색량 ${totalMonthly.toLocaleString("ko-KR")}회, 블로그 문서수 ${blogDocCount.toLocaleString("ko-KR")}건, 경쟁도 ${compIdx}을 함께 반영했습니다.`;
  return { score, label, reason };
}

export function reviewMarkdown({ markdown = "", keyword = "" }) {
  const text = String(markdown);
  const lines = text.split("\n");
  const titleLine = lines.find((line) => line.trim().startsWith("# ") && !line.trim().startsWith("## ")) || "";
  const title = titleLine.trim().replace(/^#\s+/u, "");
  const body = lines.filter((line) => line !== titleLine).join("\n");
  const keywordCount = countOccurrences(text, keyword);
  const listMarkerLines = lines.filter((line) => /^[\s]*[-*]\s+/u.test(line)).length;
  const paragraphs = text
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.split("\n").filter((line) => line.trim()).length)
    .filter((count) => count > 0);
  const averageParagraphLines = paragraphs.length
    ? paragraphs.reduce((sum, count) => sum + count, 0) / paragraphs.length
    : 0;
  const hasImagePrompt = lines.some((line) => line.trim().startsWith("[이미지]"));
  const lastText = text.trim();
  const completeLastSentence = /[.!?。！？]$/u.test(lastText);

  return [
    {
      id: "title-keyword",
      label: "제목 키워드 포함",
      pass: keyword ? title.includes(keyword) : false,
      comment: keyword ? `제목에서 "${keyword}" 포함 여부를 확인했습니다.` : "검수할 키워드가 없습니다."
    },
    {
      id: "keyword-frequency",
      label: "본문 키워드 빈도 4~10회",
      pass: keywordCount >= 4 && keywordCount <= 10,
      comment: `현재 키워드 등장 횟수는 ${keywordCount}회입니다.`
    },
    {
      id: "no-list-markers",
      label: "리스트 마커 0건",
      pass: listMarkerLines === 0,
      comment: listMarkerLines === 0 ? "불릿으로 자동 변환될 줄이 없습니다." : `${listMarkerLines}개 줄이 - 또는 * 로 시작합니다.`
    },
    {
      id: "paragraph-length",
      label: "문단 평균 4줄 이하",
      pass: averageParagraphLines <= 4,
      comment: `문단 평균은 ${averageParagraphLines.toFixed(1)}줄입니다.`
    },
    {
      id: "image-prompts",
      label: "이미지 프롬프트 존재",
      pass: hasImagePrompt,
      comment: hasImagePrompt ? "[이미지] 프롬프트가 포함되어 있습니다." : "[이미지] 프롬프트가 없습니다."
    },
    {
      id: "complete-ending",
      label: "마지막 문장 완결",
      pass: completeLastSentence,
      comment: completeLastSentence ? "마지막 문장이 문장부호로 닫혔습니다." : "마지막 문장이 마침표/물음표/느낌표로 끝나지 않습니다."
    }
  ];
}

function keywordMetrics(row) {
  const monthlyPcQc = parseSearchCount(row.monthlyPcQcCnt ?? row.monthlyPcQc);
  const monthlyMobileQc = parseSearchCount(row.monthlyMobileQcCnt ?? row.monthlyMobileQc);
  return {
    monthlyPcQc,
    monthlyMobileQc,
    compIdx: normalizeCompIdx(row.compIdx)
  };
}

function emptyMetrics() {
  return { monthlyPcQc: null, monthlyMobileQc: null, compIdx: null };
}

function findMainKeywordRow(rows, keyword) {
  const normalizedKeyword = normalizeKeyword(keyword);
  return rows.find((row) => normalizeKeyword(row.relKeyword || row.keyword) === normalizedKeyword) || rows[0] || null;
}

function normalizeKeyword(value) {
  return String(value || "").replace(/\s+/gu, "").toLowerCase();
}

function countOccurrences(text, keyword) {
  const target = String(keyword || "").trim();
  if (!target) return 0;
  return String(text).split(target).length - 1;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
