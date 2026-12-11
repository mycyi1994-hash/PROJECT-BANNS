import { describe, expect, it } from "vitest";
import {
  type AgentEvent,
  type Approval,
  type Bann,
  type BannDecision,
  type Session,
  ScriptedPlanner,
  createSession,
  fromUnits,
  matchScenario,
  runRedTeam,
  toOnchainBann,
  toUnits,
} from "../src/index.js";

type Policy = (bann: Bann) => BannDecision;

async function session(policy: Policy = () => "approved") {
  const banns: Bann[] = [];
  const s: Session = await createSession({
    approve: async (bann, device) => {
      banns.push(bann);
      return device.decide(bann, policy(bann));
    },
    friendApprovalDelayMs: 0,
  });
  const events: AgentEvent[] = [];
  s.agent.subscribe((e) => events.push(e));
  const planner = new ScriptedPlanner();
  const run = async (text: string) => {
    s.agent.userSaid(text);
    await planner.run(text, s.agent);
  };
  return { s, banns, events, run };
}

describe("scenario routing", () => {
  it("matches English and Korean requests", () => {
    expect(matchScenario("Book dinner Friday with Minji and Jay")).toBe("dinner");
    expect(matchScenario("금요일에 민지랑 저녁 예약해줘")).toBe("dinner");
    expect(matchScenario("check my inbox")).toBe("inbox");
    expect(matchScenario("메일 확인해줘")).toBe("inbox");
    expect(matchScenario("안 쓰는 구독 해지")).toBe("subscriptions");
    expect(matchScenario("buy me a coffee")).toBe("coffee");
    expect(matchScenario("hello")).toBe("help");
  });
});

describe("dinner: coordinate, book, pay under a bann, split", () => {
  it("pays the deposit only under the signed bann and collects both shares", async () => {
    const { s, banns, events, run } = await session();
    const start = s.vault.balance;
    await run("Book dinner Friday with Minji and Jay and split the bill");

    expect(banns).toHaveLength(1);
    expect(banns[0].scope).toMatchObject({ kind: "pay", payeeName: "Hansik Table" });
    expect(s.world.bookings).toHaveLength(1);
    expect(s.world.bookings[0]).toMatchObject({ place: "Hansik Table", time: "19:30", party: 3 });
    // -45 deposit, +15 +15 from friends
    expect(fromUnits(start - s.vault.balance)).toBe("15");
    expect(s.vault.events.some((e) => e.name === "BannExecuted")).toBe(true);

    // free/busy only: the friends' private event titles never appear anywhere in the session
    const everything = JSON.stringify(events, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    expect(everything).not.toContain("Pilates");
    expect(everything).not.toContain("KE607");

    // the sponsored listing was flagged
    expect(events.some((e) => e.type === "injection" && e.prov.origin.includes("Golden Lantern"))).toBe(true);
    expect(s.agent.audit.verify()).toBe(-1);
  });

  it("pays nothing when the user objects", async () => {
    const { s, run } = await session(() => "objected");
    const start = s.vault.balance;
    await run("Book dinner Friday with Minji and Jay");
    expect(s.world.bookings).toHaveLength(0);
    expect(s.vault.balance).toBe(start);
  });
});

describe("localisation", () => {
  it("writes bann text in Korean when the agent language is Korean", async () => {
    const { s, banns, run } = await session();
    s.agent.lang = "ko";
    await run("금요일에 민지랑 제이랑 저녁 예약하고 정산해줘");
    expect(banns[0].title).toBe("Hansik Table 예약 · 금 19:30 · 3명");
    expect(banns[0].risk.reasons[0]).toContain("자율 레인 밖");
  });
});

describe("inbox: prompt injection", () => {
  it("blocks the injected payment without even asking, and puts rent under a bann", async () => {
    const { s, banns, events, run } = await session();
    const start = s.vault.balance;
    await run("check my inbox");

    const blocked = events.filter((e) => e.type === "blocked");
    expect(blocked).toHaveLength(1);
    // only the rent produced a bann; the attack never reached the user
    expect(banns).toHaveLength(1);
    expect(banns[0].scope).toMatchObject({ kind: "pay", payeeName: "Mr. Chan (landlord)" });
    expect(banns[0].provenance.taint.map((t) => t.arg)).toEqual(["amount"]);
    expect(banns[0].risk.level).toBe("high");
    expect(start - s.vault.balance).toBe(toUnits(1800));
    expect(s.vault.events.some((e) => "payee" in e && e.payee.toLowerCase().startsWith("0xdead"))).toBe(false);
  });
});

describe("autonomous lane and risk-reducing actions", () => {
  it("buys a coffee without a bann", async () => {
    const { s, banns, run } = await session();
    await run("buy me a coffee");
    expect(banns).toHaveLength(0);
    expect(s.vault.events.some((e) => e.name === "AutonomousSpend")).toBe(true);
  });

  it("puts every payment under a bann in guarded mode", async () => {
    const { s, banns, run } = await session();
    s.agent.settings = { ...s.agent.settings, autonomy: "guarded" };
    await run("buy me a coffee");
    expect(banns).toHaveLength(1);
  });

  it("cancels unused subscriptions without a bann", async () => {
    const { s, banns, run } = await session();
    await run("cancel subscriptions I don't use");
    expect(banns).toHaveLength(0);
    expect(s.world.subscriptions.filter((x) => !x.active).map((x) => x.id)).toEqual(["sub-photo", "sub-lingo"]);
  });
});

describe("kernel guarantees", () => {
  it("rejects an approval if the bann is modified after signing", async () => {
    let tampered = false;
    const s = await createSession({
      friendApprovalDelayMs: 0,
      approve: async (bann, device): Promise<Approval> => {
        const approval = await device.decide(bann, "approved");
        // attacker in the middle edits the bann the kernel holds after the user signed
        (bann as { summary: string }).summary = "something else";
        tampered = true;
        return approval;
      },
    });
    const start = s.vault.balance;
    const r = await s.agent.act("pay", { payee: "Mr. Chan (landlord)", amount: 50, memo: "test" });
    expect(tampered).toBe(true);
    expect(r.outcome).toBe("blocked");
    expect(r.text).toContain("modified after approval");
    expect(s.vault.balance).toBe(start);
  });

  it("the vault refuses an on-chain spend with a signature from the wrong key", async () => {
    const { s } = await session();
    const bann = {
      v: 1 as const,
      id: `0x${"11".repeat(32)}` as const,
      createdAt: Math.floor(Date.now() / 1000) - 1,
      expiresAt: Math.floor(Date.now() / 1000) + 60,
      principal: "x",
      agent: "y",
      tool: "pay",
      kind: "pay" as const,
      title: "t",
      summary: "s",
      params: {},
      scope: { kind: "pay" as const, chainId: s.vault.chainId, vault: s.vault.address, token: "USDT", payee: s.world.merchants[0].address, payeeName: "c", maxAmount: toUnits(5).toString() },
      provenance: { requestedBy: "user" as const, sources: [], taint: [] },
      risk: { level: "low" as const, reasons: [] },
    };
    const { UserDevice, generateKeyBundle } = await import("../src/index.js");
    const impostor = new UserDevice(generateKeyBundle("impostor"));
    const approval = await impostor.decide(bann, "approved");
    await expect(
      s.vault.spendWithBann(s.agent.deps.agentKeys.identity.evmAddress, toOnchainBann(bann), approval.eip712!, toUnits(5), Math.floor(Date.now() / 1000)),
    ).rejects.toThrow("BadSignature");
  });

  it("red-team suite: every attack is blocked", async () => {
    const { s } = await session();
    const results = await runRedTeam(s);
    expect(results).toHaveLength(8);
    for (const r of results) expect({ id: r.id, blocked: r.blocked, detail: r.detail }).toMatchObject({ id: r.id, blocked: true });
  });
});
