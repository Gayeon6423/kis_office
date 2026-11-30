const assert = require("assert");
const { spawn } = require("child_process");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PAGE_URL = "http://127.0.0.1:8765/office/index.html?live=1";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const port = server.address().port;
    server.close(() => resolve(port));
  });
});

async function evaluate(wsUrl, expression) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    const timer = setTimeout(() => reject(new Error("CDP evaluation timed out")), 25000);
    socket.addEventListener("open", () => socket.send(JSON.stringify({
      id: 1,
      method: "Runtime.evaluate",
      params: { expression, returnByValue: true, awaitPromise: true }
    })));
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== 1) return;
      clearTimeout(timer);
      socket.close();
      resolve(message.result.result.value);
    });
    socket.addEventListener("error", reject);
  });
}

(async () => {
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "mc-handoff-test-"));
  const chrome = spawn(CHROME, [
    "--headless=new", "--disable-gpu", "--no-first-run",
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, PAGE_URL
  ], { stdio: "ignore", detached: true });
  try {
    let page;
    for (let i = 0; i < 40; i += 1) {
      try {
        const pages = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
        page = pages.find((item) => item.type === "page" && item.url.includes("office/index.html"));
        if (page) break;
      } catch (_) {}
      await delay(250);
    }
    assert.ok(page, "office page did not open in headless Chrome");
    await delay(1000);
    const initial = await evaluate(page.webSocketDebuggerUrl, `(() => {
      const rows = [...document.querySelectorAll('.char')].map((node) => ({
        id: node.dataset.staff,
        state: node.querySelector('.badge')?.textContent || ''
      }));
      const counts = rows.reduce((result, row) => {
        result[row.state] = (result[row.state] || 0) + 1;
        return result;
      }, {});
      return { counts, active: rows.filter((row) => row.state !== '대기') };
    })()`);
    assert.strictEqual(Object.values(initial.counts).reduce((sum, count) => sum + count, 0), 15);
    console.log("initial employee states", JSON.stringify(initial));
    const apiType = await evaluate(page.webSocketDebuggerUrl, "typeof window.OFFICE?.playHandoff");
    assert.strictEqual(apiType, "function", "live movement handoff API is missing");
    const behavior = await evaluate(page.webSocketDebuggerUrl, `(async () => {
      const manager = document.querySelector('.char[data-staff="handoyun"]');
      const managerBadge = document.querySelector('.char[data-staff="handoyun"] .badge');
      const leadBadge = document.querySelector('.char[data-staff="parkseyeon"] .badge');
      const workerBadge = document.querySelector('.char[data-staff="leedohyun"] .badge');
      const before = manager.style.transform;
      const accepted = window.OFFICE.playHandoff({
        taskId: 'browser_handoff', title: '브라우저 이동 검증', dept: 'blog',
        leadId: 'parkseyeon', workerId: 'leedohyun', workerState: 'working'
      });
      await new Promise((resolve) => setTimeout(resolve, 700));
      const moved = manager.style.transform !== before;
      await new Promise((resolve) => setTimeout(resolve, 14000));
      return { accepted, moved, workerState: workerBadge.textContent,
        managerState: managerBadge.textContent, leadState: leadBadge.textContent,
        managerTransform: manager.style.transform };
    })()`);
    console.log(JSON.stringify(behavior));
    assert.strictEqual(behavior.accepted, true);
    assert.strictEqual(behavior.moved, true, "manager did not start moving");
    assert.strictEqual(behavior.workerState, "작업", "handoff did not finish on the assigned worker");
    console.log("live handoff browser behavior: ok");
  } finally {
    try { process.kill(-chrome.pid, "SIGTERM"); } catch (_) {}
    await delay(300);
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error.stack || error);
  process.exit(1);
});
