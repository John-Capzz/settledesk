import { chromium } from "playwright";
const B = "https://settledesk-five.vercel.app";
const b = await chromium.launch(); const p = await b.newPage();
await p.goto(B + "/", { waitUntil: "networkidle" });
await p.click('button:has-text("Try the demo, no sign-up")');
await p.waitForURL(/dashboard/, { timeout: 60000 }).catch(() => console.log("no redirect"));
const c = (await p.context().cookies()).find((x) => x.name === "sd_session");
console.log("COOKIE", c ? c.value : "none");
await b.close();
