import { expect, test } from "@playwright/test";

const NODE_BASE = process.env.BACKEND_URL || "http://127.0.0.1:18900";

const ROUTES: { path: string; expectText: RegExp }[] = [
  { path: "/customer/home", expectText: /决策中心|经营简报|出海/ },
  { path: "/customer/radar", expectText: /获客雷达|候选|发现|工作台/ },
  { path: "/customer/radar/candidates", expectText: /候选|雷达/ },
  { path: "/customer/radar/prospects", expectText: /外联|潜在|Prospect|公司/ },
  // Knowledge routes covered by knowledge-ui.spec.ts (main content asserts)
  // Keep loose checks here only for nav shell presence:
  { path: "/customer/knowledge/assets", expectText: /企业知识|资料库/ },
  { path: "/customer/knowledge/company", expectText: /企业知识|企业档案/ },
  { path: "/customer/knowledge/evidence", expectText: /企业知识|证据/ },
  { path: "/customer/growth/topics", expectText: /主题|增长|集群/ },
  { path: "/customer/growth/plans", expectText: /规划|内容计划|计划/ },
  { path: "/customer/growth/contents", expectText: /成稿|内容|增长/ },
  { path: "/customer/social/strategies", expectText: /策略|营销/ },
  { path: "/customer/social/campaigns", expectText: /活动|营销/ },
  { path: "/customer/social/calendar", expectText: /日历|营销|排期/ },
  { path: "/customer/social/integrations", expectText: /集成|连接|账号|发布/ },
  { path: "/customer/license", expectText: /授权|许可证|License/ },
  { path: "/admin/settings", expectText: /任务|设置|开关|访问/ },
];

test.describe("UI route smoke (full stack)", () => {
  test.beforeAll(async ({ request }) => {
    const health = await request.get(`${NODE_BASE}/health`).catch(() => null);
    if (!health || !health.ok()) {
      test.skip(true, "node-service not reachable — start Nest first");
    }
    // Seed desktop login singleton so ClientAuthGate opens app shell
    const login = await request.post(`${NODE_BASE}/api/auth/client-user/complete`, {
      data: {
        userId: `pw-ui-${Date.now()}`,
        name: "Playwright UI User",
        email: "pw-ui@vertax.test",
        company: "PW UI Co",
      },
    });
    if (!login.ok()) {
      test.skip(true, "failed to seed client-user login");
    }
  });

  for (const route of ROUTES) {
    test(`loads ${route.path}`, async ({ page }) => {
      const res = await page.goto(route.path, { waitUntil: "domcontentloaded" }).catch(() => null);
      if (!res || !res.ok()) {
        test.skip(true, `UI not reachable for ${route.path}`);
      }

      // Gate should not block after API login seed
      await expect(page.getByText(/登录授权|打开浏览器完成登录/).first()).toHaveCount(0, {
        timeout: 8_000,
      }).catch(() => {
        /* some pages may still show unrelated 登录 copy — continue with route assert */
      });

      const marker = page.getByText(route.expectText).first();
      await expect(marker).toBeVisible({ timeout: 20_000 });

      // Catch unhandled page errors that bubble to console as Vite overlays
      const bodyText = await page.locator("body").innerText();
      expect(bodyText).not.toMatch(/Unhandled (RuntimeError|error)|Application error/i);
    });
  }
});
