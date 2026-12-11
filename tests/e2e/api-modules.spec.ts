import { expect, test } from "@playwright/test";
import { assertListThenDetail } from "./list-detail-helpers";

const NODE_BASE = process.env.BACKEND_URL || "http://127.0.0.1:18900";

async function requireNest(request: import("@playwright/test").APIRequestContext) {
  const health = await request.get(`${NODE_BASE}/health`).catch(() => null);
  if (!health || !health.ok()) {
    test.skip(true, "node-service not reachable on :18900");
  }
  return health!;
}

test.describe("Nest module API surface (live) — list → detail", () => {
  test.beforeEach(async ({ request }) => {
    await requireNest(request);
  });

  test("health + paths", async ({ request }) => {
    const health = await request.get(`${NODE_BASE}/health`);
    expect(health.ok()).toBeTruthy();
    const body = await health.json();
    expect(body.ok).toBe(true);

    const paths = await request.get(`${NODE_BASE}/paths`);
    expect(paths.ok()).toBeTruthy();
  });

  test("auth + license + decision-center", async ({ request }) => {
    const complete = await request.post(`${NODE_BASE}/api/auth/client-user/complete`, {
      data: {
        userId: `pw-mod-${Date.now()}`,
        name: "PW Module User",
        email: "pw-mod@vertax.test",
      },
    });
    expect(complete.ok()).toBeTruthy();

    const license = await request.get(`${NODE_BASE}/api/check-license`);
    expect(license.ok()).toBeTruthy();
    expect((await license.json()).status).toBeTruthy();

    const core = await request.get(`${NODE_BASE}/api/decision-center/core`);
    expect(core.ok()).toBeTruthy();
    expect(Array.isArray((await core.json()).metrics)).toBe(true);

    expect((await request.get(`${NODE_BASE}/api/decision-center/briefing`)).ok()).toBeTruthy();
  });

  test("assistant sessions list → messages detail", async ({ request }) => {
    const created = await request.post(`${NODE_BASE}/api/assistant/sessions`, {
      data: { relatedType: "decision_center" },
    });
    expect(created.ok()).toBeTruthy();
    const session = await created.json();
    expect(session.id).toBeTruthy();

    const list = await request.get(`${NODE_BASE}/api/assistant/sessions`);
    expect(list.ok()).toBeTruthy();
    const listBody = await list.json();
    const sessions = Array.isArray(listBody) ? listBody : listBody.items || [];
    expect(sessions.some((s: { id: string }) => s.id === session.id)).toBeTruthy();

    const msgId = `pw-msg-${Date.now()}`;
    expect(
      (
        await request.post(`${NODE_BASE}/api/assistant/sessions/${session.id}/messages`, {
          data: { id: msgId, role: "user", content: "playwright assistant ping" },
        })
      ).ok(),
    ).toBeTruthy();

    const msgs = await request.get(`${NODE_BASE}/api/assistant/sessions/${session.id}/messages`);
    expect(msgs.ok()).toBeTruthy();
    const rows = await msgs.json();
    const items = Array.isArray(rows) ? rows : rows.items;
    expect(items.some((m: { id: string }) => m.id === msgId)).toBeTruthy();
  });

  test("radar candidates list → detail + enrich-status", async ({ request }) => {
    expect((await request.get(`${NODE_BASE}/api/radar/workspace`)).ok()).toBeTruthy();
    await assertListThenDetail(request, {
      listUrl: `${NODE_BASE}/api/radar/candidates?limit=5`,
      listKeys: ["candidates"],
      detailUrl: (id) => `${NODE_BASE}/api/radar/candidates/${encodeURIComponent(id)}`,
      extraDetailUrls: (id) => [
        `${NODE_BASE}/api/radar/candidates/${encodeURIComponent(id)}/enrich-status`,
      ],
    });
  });

  test("outreach prospect-companies list → detail", async ({ request }) => {
    await assertListThenDetail(request, {
      listUrl: `${NODE_BASE}/api/outreach/prospect-companies?limit=5`,
      listKeys: ["companies"],
      detailUrl: (id) => `${NODE_BASE}/api/outreach/prospect-companies/${encodeURIComponent(id)}`,
      extraDetailUrls: (id) => [
        `${NODE_BASE}/api/outreach/prospect-companies/${encodeURIComponent(id)}/contacts`,
        `${NODE_BASE}/api/outreach/prospect-companies/${encodeURIComponent(id)}/enrich-status`,
        `${NODE_BASE}/api/outreach/prospect-companies/${encodeURIComponent(id)}/dossier/status`,
      ],
    });
    expect((await request.get(`${NODE_BASE}/api/outreach/records`)).ok()).toBeTruthy();
  });

  test("kb documents/groups/evidence list → detail", async ({ request }) => {
    expect((await request.get(`${NODE_BASE}/api/kb/health`)).ok()).toBeTruthy();

    await assertListThenDetail(request, {
      listUrl: `${NODE_BASE}/api/kb/documents`,
      detailUrl: (id) => `${NODE_BASE}/api/kb/documents/detail?id=${encodeURIComponent(id)}`,
      extraDetailUrls: (id) => [
        `${NODE_BASE}/api/kb/documents/summary?id=${encodeURIComponent(id)}`,
        `${NODE_BASE}/api/kb/documents/chunks?id=${encodeURIComponent(id)}`,
      ],
    });

    await assertListThenDetail(request, {
      listUrl: `${NODE_BASE}/api/kb/groups`,
      detailUrl: (id) => `${NODE_BASE}/api/kb/groups/detail?id=${encodeURIComponent(id)}`,
    });

    await assertListThenDetail(request, {
      listUrl: `${NODE_BASE}/api/kb/evidence/list?limit=5`,
      listKeys: ["items"],
      detailUrl: (id) => `${NODE_BASE}/api/kb/evidence/${encodeURIComponent(id)}`,
    });

    expect((await request.get(`${NODE_BASE}/api/company-profile/current`)).ok()).toBeTruthy();
    expect((await request.get(`${NODE_BASE}/api/company-profile/bootstrap`)).ok()).toBeTruthy();
  });

  test("growth plans/contents list → detail", async ({ request }) => {
    // topics is a singleton detail (not a collection of clickable rows)
    expect((await request.get(`${NODE_BASE}/api/growth/topics`)).ok()).toBeTruthy();
    expect((await request.get(`${NODE_BASE}/api/growth/topics/sync-status`)).ok()).toBeTruthy();
    expect((await request.get(`${NODE_BASE}/api/growth/contents/stats`)).ok()).toBeTruthy();

    await assertListThenDetail(request, {
      listUrl: `${NODE_BASE}/api/growth/plans?limit=5`,
      listKeys: ["items"],
      detailUrl: (id) => `${NODE_BASE}/api/growth/plans/${encodeURIComponent(id)}`,
    });

    await assertListThenDetail(request, {
      listUrl: `${NODE_BASE}/api/growth/contents?limit=5`,
      listKeys: ["items"],
      detailUrl: (id) => `${NODE_BASE}/api/growth/contents/${encodeURIComponent(id)}`,
    });
  });

  test("social strategies/campaigns list → detail", async ({ request }) => {
    await assertListThenDetail(request, {
      listUrl: `${NODE_BASE}/api/social/strategies`,
      detailUrl: (id) => `${NODE_BASE}/api/social/strategies/${encodeURIComponent(id)}`,
    });

    await assertListThenDetail(request, {
      listUrl: `${NODE_BASE}/api/social/campaigns`,
      detailUrl: (id) => `${NODE_BASE}/api/social/campaigns/${encodeURIComponent(id)}`,
    });

    const cal = await request.get(
      `${NODE_BASE}/api/social/calendar?start=2026-10-01T00:00:00.000Z&end=2026-10-31T23:59:59.999Z`,
    );
    expect(cal.ok()).toBeTruthy();
    const body = await cal.json();
    expect(Array.isArray(body.campaigns)).toBeTruthy();
    expect(Array.isArray(body.generatedContents)).toBeTruthy();
  });

  test("app-settings list → one key", async ({ request }) => {
    const list = await request.get(`${NODE_BASE}/api/app-settings`);
    expect(list.ok()).toBeTruthy();
    const map = await list.json();
    const keys = map && typeof map === "object" ? Object.keys(map) : [];
    if (keys.length > 0) {
      const one = await request.get(`${NODE_BASE}/api/app-settings/${encodeURIComponent(keys[0])}`);
      expect(one.ok(), `app-settings/${keys[0]} → ${one.status()}`).toBeTruthy();
    }
  });

  test("agent models endpoint", async ({ request }) => {
    expect((await request.get(`${NODE_BASE}/api/chat/openai/v1/models`)).ok()).toBeTruthy();
  });
});
