// 메이크패밀리 콘텐츠 앱 허브 — 앱 세 개를 한 번에 켜고 한 주소(탭)로 본다.
//   node hub/server.js   →  http://localhost:8790
// 각 앱은 원래 포트(8787 블로그 · 8788 카드뉴스 · 8789 숏폼)로 자식 프로세스로 뜨고,
// 허브 페이지의 탭이 그 화면을 안에 띄운다. 앱 코드는 바꾸지 않는다.
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HUB_PORT = Number(process.env.HUB_PORT || 8790);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APPS = [
  { id: "blog", name: "블로그", dir: "blog-writer", port: 8787, desc: "키워드 → 조사 → 글 초안 → 네이버 서식 복사" },
  { id: "cardnews", name: "카드뉴스", dir: "cardnews-writer", port: 8788, desc: "주제 → 7장 구성·문구 → 검수 → PNG 7장" },
  { id: "shortform", name: "숏폼", dir: "shortform-planner", port: 8789, desc: "주제·훅 → 장면 카드 보드 → 스토리보드 내보내기" }
];

const children = new Map();
function isPortOpen(port) {
  return new Promise((resolve) => {
    const s = net.createConnection({ host: "127.0.0.1", port });
    s.once("connect", () => { s.end(); resolve(true); });
    s.once("error", () => resolve(false));
  });
}
async function startApp(app) {
  if (await isPortOpen(app.port)) { console.log(`[hub] ${app.name}: 이미 실행 중 (:${app.port})`); return; }
  const child = spawn(process.execPath, ["server.js"], { cwd: path.join(root, app.dir), stdio: ["ignore", "inherit", "inherit"] });
  children.set(app.id, child);
  child.once("exit", (code) => { console.log(`[hub] ${app.name} 종료 (code ${code})`); children.delete(app.id); });
}
function shutdown() { for (const c of children.values()) c.kill("SIGTERM"); process.exit(0); }
process.on("SIGINT", shutdown); process.on("SIGTERM", shutdown);

function page() {
  const tabs = APPS.map((a, i) => `<button class="tab${i === 0 ? " on" : ""}" data-id="${a.id}" data-port="${a.port}"><span class="dot" id="dot-${a.id}"></span>${a.name}<small>${a.desc}</small></button>`).join("");
  const frames = APPS.map((a, i) => `<iframe id="frame-${a.id}" title="${a.name}" src="${i === 0 ? `http://localhost:${a.port}/` : "about:blank"}" data-src="http://localhost:${a.port}/" allow="clipboard-write; clipboard-read"${i === 0 ? "" : " hidden"}></iframe>`).join("");
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>콘텐츠 앱 허브 — 블로그 · 카드뉴스 · 숏폼</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css">
<style>
:root{--bg:#0f1115;--bar:#161a22;--fg:#e8ecf3;--mut:#8a93a6;--acc:#3d6eff;--line:#262c39}
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%;background:var(--bg);color:var(--fg);font-family:Pretendard,-apple-system,"Apple SD Gothic Neo",sans-serif}
header{display:flex;align-items:stretch;gap:6px;padding:8px 10px 0;background:var(--bar);border-bottom:1px solid var(--line)}
.brand{display:flex;flex-direction:column;justify-content:center;padding:0 14px 8px 4px;color:var(--mut);font-size:12px;white-space:nowrap}
.brand b{color:var(--fg);font-size:14px}
.tab{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:8px 14px 10px;border:1px solid transparent;border-bottom:none;border-radius:10px 10px 0 0;background:transparent;color:var(--mut);cursor:pointer;font:inherit;font-size:14px;font-weight:600;position:relative}
.tab small{font-weight:400;font-size:11px;color:var(--mut)}
.tab.on{background:var(--bg);color:var(--fg);border-color:var(--line)}
.tab.on::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:1px;background:var(--bg)}
.tab:hover:not(.on){background:#ffffff08}
.dot{position:absolute;top:10px;right:10px;width:8px;height:8px;border-radius:50%;background:#555}
.dot.up{background:#22c55e}.dot.down{background:#ef4444}
.spacer{flex:1}
.help{display:flex;align-items:center;gap:10px;padding:0 6px 8px;font-size:12px;color:var(--mut)}
.help a{color:var(--acc);text-decoration:none}
main{height:calc(100% - 62px)}
iframe{width:100%;height:100%;border:0;background:#fff}
.note{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);background:var(--bar);border:1px solid var(--line);border-radius:12px;padding:20px 24px;max-width:520px;line-height:1.6;font-size:14px;display:none}
.note.show{display:block}
.note code{background:#ffffff14;padding:1px 6px;border-radius:4px}
</style></head><body>
<header>
  <div class="brand"><b>콘텐츠 앱 허브</b>메이크패밀리 부가혜택 · 앱 3종</div>
  ${tabs}
  <div class="spacer"></div>
  <div class="help">GPT 구독으로 쓰려면 각 앱 설정에서 모델을 <b>GPT (ChatGPT 구독)</b>으로 · <a href="https://developers.openai.com/codex/cli" target="_blank" rel="noopener">Codex 설치·로그인 ↗</a></div>
</header>
<main>${frames}</main>
<div class="note" id="note"></div>
<script>
const tabs=[...document.querySelectorAll('.tab')];
function show(id){tabs.forEach(t=>t.classList.toggle('on',t.dataset.id===id));document.querySelectorAll('iframe').forEach(f=>{const on=f.id==='frame-'+id;if(on&&f.src==='about:blank')f.src=f.dataset.src;f.hidden=!on;});location.hash=id;}
tabs.forEach(t=>t.addEventListener('click',()=>show(t.dataset.id)));
if(location.hash&&tabs.some(t=>t.dataset.id===location.hash.slice(1)))show(location.hash.slice(1));
async function health(){const r=await fetch('/api/health').then(r=>r.json()).catch(()=>({}));const note=document.getElementById('note');let down=[];for(const t of tabs){const up=r[t.dataset.id];document.getElementById('dot-'+t.dataset.id).className='dot '+(up?'up':'down');if(!up)down.push(t.textContent.trim().split('\\n')[0]);}
if(down.length){note.innerHTML='아직 켜지지 않은 앱: <b>'+down.join(', ')+'</b><br>몇 초 뒤 자동으로 다시 확인합니다. 계속 빨간 점이면 터미널의 오류를 확인하세요.';note.classList.add('show');}else note.classList.remove('show');}
health();setInterval(health,3000);
</script></body></html>`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${HUB_PORT}`);
  if (url.pathname === "/api/health") {
    const out = {};
    for (const a of APPS) out[a.id] = await isPortOpen(a.port);
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(out)); return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(page());
});

(async () => {
  if (await isPortOpen(HUB_PORT)) {
    console.error(`[hub] ${HUB_PORT} 포트를 이미 다른 허브가 쓰고 있습니다. 이미 실행한 앱 창을 사용하거나, 그 앱을 켠 터미널에서 Ctrl+C로 종료한 뒤 다시 시작하세요.`);
    process.exit(1);
  }
  for (const a of APPS) await startApp(a);
  server.once("error", (e) => { console.error(`[hub] 시작 실패: ${e.message}`); shutdown(); });
  server.listen(HUB_PORT, "127.0.0.1", () => {
    console.log("");
    console.log("========================================");
    console.log(`  콘텐츠 앱 허브:  http://localhost:${HUB_PORT}`);
    console.log("  탭: 블로그(8787) · 카드뉴스(8788) · 숏폼(8789)");
    console.log("  끄기: Ctrl + C (앱 세 개도 같이 꺼집니다)");
    console.log("========================================");
  });
})();
