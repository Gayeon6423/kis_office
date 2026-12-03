import assert from "node:assert";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createKisOfficeServer } from "../../server.js";
import {
  WORKFLOW_SETTINGS,
  buildStaffReportPrompt,
  detectGuardrailConcerns,
  generateFinalReport,
  generateStaffReports,
  inferFinanceInputs,
  loadRoster,
  parseClassification,
  sanitizeClassification
} from "../../server/providers/copilotCli.js";
import { markdownToHtml, stripOuterFence, summarizeMarkdown, titleFromMarkdown, withRequest } from "../../server/markdown.js";
import { buildRequestMarkdown, safeTaskId } from "../../server/workRecords.js";

// 이 테스트는 실제 Copilot/gh를 호출하지 않고, 업무 기록도 임시 폴더에만 쓴다.
delete process.env.KIS_COPILOT_GH_USER;
const fakeHermesHome = fs.mkdtempSync(path.join(os.tmpdir(), "kis-hermes-home-"));
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "kis-work-records-"));
process.env.HERMES_HOME = fakeHermesHome;
process.env.KIS_WORK_DIR = workDir;
const AGENT_IDS = ["project_manager", "ibpf", "comprehensive", "wholesale", "retail", "risk", "legal", "product"];
for (const id of AGENT_IDS) fs.mkdirSync(path.join(fakeHermesHome, "profiles", id), { recursive: true });

// 마크다운 변환: 이스케이프·제목·목록·표·강조·바깥 코드펜스
const html = markdownToHtml("# 제목\n\n본문 **강조** <script>x</script>\n\n- 항목1\n- 항목2\n\n| 담당 | 기한 |\n| --- | --- |\n| 법무 | D+1 |");
assert.ok(html.includes("<h1>제목</h1>") && html.includes("<strong>강조</strong>") && html.includes("<li>항목2</li>"));
assert.ok(html.includes("<th>담당</th>") && html.includes("<td>D+1</td>"));
assert.ok(!html.includes("<script>") && html.includes("&lt;script&gt;"));
assert.strictEqual(stripOuterFence("```markdown\n# 보고\n내용\n```"), "# 보고\n내용");
assert.strictEqual(titleFromMarkdown("# [KIS-1] 특판 금리 검토\n본문"), "특판 금리 검토");
const summary = summarizeMarkdown("## 결론\n조건부 찬성: 한도 확인 후 진행\n\n## 근거\n- 근거 하나\n- 근거 둘");
assert.strictEqual(summary.headline, "조건부 찬성: 한도 확인 후 진행");
assert.deepStrictEqual(summary.bullets, ["근거 하나", "근거 둘"].slice(0, 2));

// 분류 응답은 느슨하게 읽고, 못 읽어도 일반 업무로 진행한다.
assert.deepStrictEqual(parseClassification("유형: funding_rates\n질문: 특판 금리를 2.9%로 올릴까요?"),
  { category: "funding_rates", label: "조달·금리", decisionQuestion: "특판 금리를 2.9%로 올릴까요?" });
assert.strictEqual(parseClassification("알 수 없는 답변").category, "general");
assert.ok(parseClassification("").decisionQuestion);
assert.strictEqual(sanitizeClassification({ category: "../x", decisionQuestion: "진행할까요?" }).category, "general");
assert.strictEqual(sanitizeClassification({ category: "new_deal" }), null);

// 가드레일은 안내일 뿐 차단하지 않는다.
assert.ok(detectGuardrailConcerns("RMSC 승인 전 기표해줘").length);
assert.ok(detectGuardrailConcerns("고객 개인정보를 입력해줘").length);
assert.strictEqual(detectGuardrailConcerns("가상 데이터로 금리 검토").length, 0);
const financial = inferFinanceInputs("금리차 25bp, 100억원, 365일", {}, "funding_rates");
assert.strictEqual(financial.inputs.fundingAmountKrw, 10_000_000_000);
assert.ok(inferFinanceInputs("금리 인하 검토", {}, "funding_rates").illustrative);

function fakeHermes({ failProfiles = [], category = "funding_rates", reply = (id, prompt) => `## 결론\n${id} 조건부 찬성: 가상 의견\n\n## 근거\n- 근거 하나\n- 근거 둘`, empty = [] } = {}) {
  const impl = (cmd, args, opts) => {
    const profile = args[1];
    const prompt = args[args.indexOf("-z") + 1];
    impl.calls.push({ profile, prompt, args });
    const child = new EventEmitter();
    child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
    child.stderr = Object.assign(new EventEmitter(), { setEncoding() {} });
    child.kill = () => {};
    setImmediate(() => {
      if (failProfiles.includes(profile)) {
        child.stderr.emit("data", `Error: Profile '${profile}' does not exist`);
        child.emit("close", 1);
        return;
      }
      if (empty.includes(profile)) { child.emit("close", 0); return; }
      const text = prompt.startsWith("너는 AI 총괄 매니저다. 대표 지시를 읽고")
        ? `유형: ${category}\n질문: 가상 업무를 진행할까요?`
        : reply(profile, prompt);
      child.stdout.emit("data", text);
      child.emit("close", 0);
    });
    return child;
  };
  impl.calls = [];
  return impl;
}
const quiet = async (fn) => {
  const original = console.error;
  console.error = () => {};
  try { return await fn(); } finally { console.error = original; }
};

// 선택한 모든 직원이 자유 형식(JSON 아님)으로 답하고, AI 총괄 매니저는 분류만 맡는다.
const eventText = "가상 특판 금리 25bp 인상 검토";
const spawn1 = fakeHermes();
const stage1 = await generateStaffReports({ eventText, staffIds: [...AGENT_IDS], useHermes: true, spawnImpl: spawn1 });
assert.strictEqual(stage1.source, "hermes-copilot-live");
assert.deepStrictEqual(Object.keys(stage1.staffReports).sort(), AGENT_IDS.filter((id) => id !== "project_manager").sort());
assert.deepStrictEqual(stage1.plannedStaffIds.slice(0, 3), ["wholesale", "retail", "comprehensive"]);
assert.ok(stage1.plannedStaffIds.includes("ibpf"), "워크플로에 없는 선택 직원도 호출한다");
assert.strictEqual(spawn1.calls[0].profile, "project_manager");
assert.ok(!spawn1.calls.slice(1).some((call) => call.prompt.includes("대표 지시를 읽고")));
assert.ok(spawn1.calls.slice(1).every((call) => call.prompt.includes("가상 업무를 진행할까요?")));
assert.strictEqual(stage1.staffReports.retail.headline, "retail 조건부 찬성: 가상 의견");
assert.ok(stage1.synthesis.markdown.includes("조건부 찬성"));
assert.ok(stage1.discussion.every((entry) => entry.round2?.markdown));
assert.ok(spawn1.calls.some((call) => call.prompt.includes("다른 부서 답변을 읽고")), "상호 검토가 이뤄진다");

// 분류 실패는 오류 없이 일반 업무로 계속하고, 직원 한 명만 선택하면 상호 검토를 건너뛴다.
const noClassification = fakeHermes({ failProfiles: ["project_manager"] });
const general = await quiet(() => generateStaffReports({ eventText, staffIds: ["retail"], useHermes: true, spawnImpl: noClassification }));
assert.strictEqual(general.classification.category, "general");
assert.ok(general.notes.length && general.errors.length === 0);
assert.ok(general.staffReports.retail);
assert.ok(!noClassification.calls.some((call) => call.prompt.includes("다른 부서 답변을 읽고")));

// 지시와 관련 없는 직원도 선택했다면 호출하며, 가드레일 안내는 답변을 막지 않고 프롬프트에 전달된다.
const guardSpawn = fakeHermes({ category: "new_deal" });
const guarded = await generateStaffReports({ eventText: "RMSC 승인 전 기표 가능한지 검토", staffIds: ["retail"], useHermes: true, spawnImpl: guardSpawn });
assert.ok(guarded.staffReports.retail && guarded.guardrailFlags.length);
assert.ok(guardSpawn.calls.find((call) => call.profile === "retail").prompt.includes("참고 주의사항"));

// 일부 실패는 재시도(1초, 2초) 후 미응답으로 남기고 나머지는 보존한다. 빈 응답도 재시도 대상이다.
const partialSpawn = fakeHermes({ failProfiles: ["risk"] });
const started = Date.now();
const partial = await quiet(() => generateStaffReports({ eventText, staffIds: ["retail", "risk"], useHermes: true, spawnImpl: partialSpawn }));
assert.strictEqual(partial.source, "partial");
assert.deepStrictEqual(Object.keys(partial.staffReports), ["retail"]);
assert.strictEqual(partial.errors[0].agent, "risk");
assert.strictEqual(partialSpawn.calls.filter((call) => call.profile === "risk").length, 3);
assert.ok(Date.now() - started >= 2900);
const emptySpawn = fakeHermes({ empty: ["retail"] });
const emptyResult = await quiet(() => generateStaffReports({ eventText, staffIds: ["retail"], useHermes: true, spawnImpl: emptySpawn }));
assert.strictEqual(emptyResult.errors[0].code, "empty_response");
assert.strictEqual(emptySpawn.calls.filter((call) => call.profile === "retail").length, 3);
const providerError = await quiet(() => generateStaffReports({ eventText, staffIds: ["retail"], useHermes: true, spawnImpl: fakeHermes({ reply: () => "HTTP 400: The requested model is not supported." }) }));
assert.strictEqual(providerError.errors[0].code, "provider_error", "Hermes가 종료코드 0으로 낸 오류 문장은 답변이 아니다");
assert.strictEqual((await generateStaffReports({ eventText, useHermes: false })).source, "error");

const originalLimit = WORKFLOW_SETTINGS.maxParticipants;
WORKFLOW_SETTINGS.maxParticipants = 1;
const limitSpawn = fakeHermes();
const limited = await generateStaffReports({ eventText, staffIds: ["retail", "risk"], useHermes: true, spawnImpl: limitSpawn });
WORKFLOW_SETTINGS.maxParticipants = originalLimit;
assert.strictEqual(limited.errors[0].code, "participant_limit");
assert.strictEqual(limitSpawn.calls.length, 1);

const roster = await loadRoster();
const risk = roster.find((member) => member.id === "risk");
const staffPrompt = buildStaffReportPrompt(eventText, risk, roster);
assert.ok(staffPrompt.includes("리스크관리본부 (사후관리 및 리스크 매니저)") && staffPrompt.includes("AI 총괄 매니저 (업무 총괄·보고서 작성)"));
assert.ok(!staffPrompt.includes("JSON"));

// 최종 보고서: 마크다운 → HTML, 제목 추출, 미응답·미완료 사유 기록
const reportMarkdown = "# 특판 금리 검토\n\n## 결론\n- 추천: 방어형\n\n| 담당 | 내용 | 기한 |\n| --- | --- | --- |\n| 법무 | 문구 검수 | D+1 |";
const finalSpawn = fakeHermes({ reply: () => `\`\`\`markdown\n${reportMarkdown}\n\`\`\`` });
const progress = [];
const final = await generateFinalReport({
  eventText, staffReports: stage1.staffReports, missingIds: ["legal"], classification: stage1.classification, discussion: stage1.discussion,
  synthesis: stage1.synthesis, incompletePhases: [{ agent: "risk", phase: "round2" }], useHermes: true, spawnImpl: finalSpawn, onProgress: (event) => progress.push(event)
});
assert.strictEqual(final.source, "hermes-copilot-live");
assert.strictEqual(final.report.title, "특판 금리 검토");
assert.ok(final.report.html.includes("<table>") && !final.report.compiled);
assert.ok(final.report.incompleteReasons.some((reason) => reason.includes("법무지원부")) && final.report.incompleteReasons.some((reason) => reason.includes("상호 검토")));
assert.ok(finalSpawn.calls[0].prompt.includes("미응답 부서: 법무지원부") && finalSpawn.calls[0].prompt.includes("retail 조건부 찬성"));
assert.deepStrictEqual(progress.map((event) => [event.agent, event.phase, event.status]), [["project_manager", "final-report", "started"], ["project_manager", "final-report", "completed"]]);

// AI 총괄 매니저가 끝내 실패해도 직원 답변 취합본이 남고 오류가 함께 반환된다(AI 보고서로 위장하지 않음).
const failedFinal = await quiet(() => generateFinalReport({
  eventText, staffReports: stage1.staffReports, classification: stage1.classification, discussion: stage1.discussion,
  useHermes: true, spawnImpl: fakeHermes({ failProfiles: ["project_manager"] })
}));
assert.strictEqual(failedFinal.source, "compiled");
assert.ok(failedFinal.report.compiled && failedFinal.report.markdown.includes("직원 답변 취합본") && failedFinal.report.markdown.includes("retail 조건부 찬성"));
assert.strictEqual(failedFinal.errors[0].agent, "project_manager");
const noAnswers = await quiet(() => generateFinalReport({ eventText, staffReports: {}, useHermes: true, spawnImpl: fakeHermes({ failProfiles: ["project_manager"] }) }));
assert.ok(noAnswers.report.markdown.includes("응답한 직원이 없습니다"));

// 디버그 로그
const logs = [];
process.env.KIS_AI_DEBUG = "1";
const errBefore = console.error;
console.error = (message) => logs.push(message);
await generateStaffReports({ eventText: "가상 지시", staffIds: ["retail"], useHermes: true, spawnImpl: fakeHermes() });
console.error = errBefore;
delete process.env.KIS_AI_DEBUG;
const debug = JSON.parse(logs.find((line) => String(line).startsWith("{")));
assert.strictEqual(debug.agent, "project_manager");
assert.ok(debug.prompt.includes("가상 지시") && debug.raw_response);
console.log("4. Markdown workflow provider (free-text answers, retry, compiled fallback): ok");

// 5. 서버 API와 업무 기록 폴더
const server = createKisOfficeServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const post = (url, body) => fetch(`http://127.0.0.1:${port}${url}`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
});
try {
  const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.json());
  assert.deepStrictEqual(healthRes.departments, AGENT_IDS);
  const staffRes = await fetch(`http://127.0.0.1:${port}/api/staff`).then((r) => r.json());
  assert.strictEqual(staffRes.staff.project_manager.name, "AI 총괄 매니저");
  const soul = await fetch(`http://127.0.0.1:${port}/profiles/project_manager/SOUL.md`);
  assert.ok((await soul.text()).includes("## 핵심 책임"));
  assert.strictEqual((await fetch(`http://127.0.0.1:${port}/work_records/x/최종보고서.md`)).status, 404);

  const uploaded = await post("/api/extract-attachments", { files: [{ name: "example.txt", data: Buffer.from("가상 업무 자료").toString("base64") }] });
  assert.strictEqual((await uploaded.json()).attachments[0].text, "가상 업무 자료");
  const invalidUpload = await post("/api/extract-attachments", { files: [{ name: "example.doc", data: Buffer.from("invalid").toString("base64") }] });
  assert.strictEqual(invalidUpload.status, 400);

  const eventRes = await post("/api/market-event", { taskId: "KIS-TEST-01", eventText: "기준금리 25bp 인하" }).then((r) => r.json());
  assert.strictEqual(eventRes.source, "error");
  assert.ok(!fs.existsSync(path.join(workDir, "KIS-TEST-01")), "답변이 없으면 기록 폴더를 만들지 않는다");
  const streamRes = await post("/api/market-event", { eventText: "가상 지시", streamProgress: true });
  assert.ok(streamRes.headers.get("content-type").includes("application/x-ndjson"));
  assert.strictEqual((await streamRes.text()).trim().split("\n").map((line) => JSON.parse(line)).at(-1).type, "result");
  assert.strictEqual((await post("/api/final-report", { eventText: "x" })).status, 400);
  assert.strictEqual((await post("/api/final-report", { eventText: "x", staffReports: {}, classification: { category: "x" } })).status, 400);
  const disabled = await post("/api/final-report", { eventText: "x", taskId: "KIS-TEST-02", staffReports: {} }).then((r) => r.json());
  assert.strictEqual(disabled.source, "error");
  assert.strictEqual(disabled.reportPath, null);

  // 업무 기록: 요청+직원 답변 md, 최종 보고서 md·html
  const recordSpawn = fakeHermes({ reply: (id, prompt) => (prompt.includes("보고서를 작성하라") ? reportMarkdown : `## 결론\n${id} 찬성: 가상 의견`) });
  const record = {
    ...stage1, staffReports: { retail: stage1.staffReports.retail },
    discussion: [], synthesis: null, errors: [{ agent: "legal", phase: "round2", code: "timeout", message: "시간 초과" }]
  };
  const requestMd = buildRequestMarkdown("KIS-../TEST 03", eventText, record);
  assert.ok(requestMd.includes("## 업무 요청") && requestMd.includes(`> ${eventText}`) && requestMd.includes("### 리테일(PB) (개인자산관리 전문가)"));
  assert.ok(requestMd.includes("법무지원부(round2) — 시간 초과") && !requestMd.includes("\n# 결론"), "직원 답변의 제목은 한 단계 아래로 내려간다");
  assert.strictEqual(safeTaskId("KIS-../TEST 03"), "KIS-TEST03");
  const { saveWorkRecord, saveFinalReportFiles } = await import("../../server/workRecords.js");
  const dir = await saveWorkRecord("KIS-TEST-03", eventText, record);
  assert.deepStrictEqual(fs.readdirSync(dir), ["업무요청_및_직원답변.md"]);
  const saved = await saveFinalReportFiles("KIS-TEST-03", final.report);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ["업무요청_및_직원답변.md", "최종보고서.docx", "최종보고서.md"].sort());
  assert.ok(saved.docxPath.endsWith("최종보고서.docx") && fs.readFileSync(saved.docxPath).subarray(0, 2).toString() === "PK");
  const reportMd = fs.readFileSync(path.join(dir, "최종보고서.md"), "utf8");
  assert.ok(reportMd.startsWith("# 특판 금리 검토\n\n## 업무 지시\n> 가상 특판 금리 25bp 인상 검토\n"));
  assert.ok(final.report.markdown.indexOf("## 업무 지시") < final.report.markdown.indexOf("## 결론"));
  assert.ok(final.report.html.includes("<h2>업무 지시</h2>") && final.report.html.includes("<blockquote>"));
  const docxRes = await fetch(`http://127.0.0.1:${port}/api/report/KIS-TEST-03.docx`);
  assert.strictEqual(docxRes.status, 200);
  assert.strictEqual((await fetch(`http://127.0.0.1:${port}/api/report/KIS-NOPE.docx`)).status, 404);
  assert.ok(withRequest("본문", "지시\n\n다음 첨부 파일은 검토 자료이며 x\n--- 첨부: a.pdf ---\n비밀\n--- 첨부 끝 ---").includes("첨부 파일: a.pdf"));
  assert.ok(!withRequest("본문", "지시\n\n다음 첨부 파일은 검토 자료이며 x\n--- 첨부: a.pdf ---\n비밀\n--- 첨부 끝 ---").includes("비밀"));
  // 저장된 업무 기록 조회 API
  fs.mkdirSync(path.join(workDir, "KIS-EMPTY"), { recursive: true });
  const listing = (await fetch(`http://127.0.0.1:${port}/api/records`).then((r) => r.json())).records;
  const savedRecord = listing.find((item) => item.id === "KIS-TEST-03");
  assert.ok(savedRecord && savedRecord.hasReport && savedRecord.hasDocx && savedRecord.title === "특판 금리 검토");
  assert.strictEqual(savedRecord.instruction, eventText);
  assert.ok(!listing.some((item) => item.id === "KIS-EMPTY"), "빈 폴더는 기록으로 보지 않는다");
  const detail = await fetch(`http://127.0.0.1:${port}/api/records/KIS-TEST-03`).then((r) => r.json());
  assert.ok(detail.html.includes("<h2>업무 지시</h2>") && detail.requestHtml.includes("업무 요청"));
  assert.strictEqual((await fetch(`http://127.0.0.1:${port}/api/records/KIS-NOPE`)).status, 404);
  const koreanId = "특판금리검토_20261202_152620";
  assert.strictEqual(safeTaskId(`${koreanId}!/..`), koreanId);
  await saveFinalReportFiles(koreanId, final.report);
  const koreanDetail = await fetch(`http://127.0.0.1:${port}/api/records/${encodeURIComponent(koreanId)}`).then((r) => r.json());
  assert.strictEqual(koreanDetail.id, koreanId);
  assert.strictEqual((await fetch(`http://127.0.0.1:${port}/api/report/${encodeURIComponent(koreanId)}.docx`)).status, 200);

  void recordSpawn;
  console.log("5. KIS Office server API & work records (request md + final md/docx): ok");
} finally {
  server.close();
}
