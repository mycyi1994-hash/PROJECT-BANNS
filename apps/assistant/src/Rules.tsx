import { useEffect, useRef, useState } from "react";
import { NightLink } from "./NightLink";
import { watchPrompt } from "@banns/watch/voice";
import { copyAnd } from "./clipboard";
import { parseRule, ruleTemplates, type RuleDraft } from "./api";
import { useApp } from "./app-context";
import { IconArrowUp, IconBolt, IconCheck, IconChevronRight, IconClock, IconCopy, IconLock, IconMoon, IconShield, IconSnow, IconTrend, IconUser, IconWallet } from "./icons";
import { mmss, num, wait, t, tx } from "./i18n";
import { short, type Rule } from "./model";
import { cooldownLeft, useStore, vaultStatus } from "./store";
import { Gem, HoldButton, Meter, Sheet, SheetHead } from "./ui";
import { wanted, type Sync } from "./vaultsync";
import { useMyVault, walletMessage } from "./wallet";

const ruleIcon = (kind: Rule["kind"], size = 19) =>
  kind === "daily-limit" ? (
    <IconWallet size={size} />
  ) : kind === "withdraw-lock" ? (
    <IconLock size={size} />
  ) : kind === "new-address" ? (
    <IconUser size={size} />
  ) : kind === "cooldown" ? (
    <IconClock size={size} />
  ) : kind === "night" ? (
    <IconMoon size={size} />
  ) : kind === "leverage" ? (
    <IconTrend size={size} />
  ) : (
    <IconShield size={size} />
  );

export function Rules() {
  const s = useStore();
  const { go, toast, ask } = useApp();
  const [draftText, setDraftText] = useState("");
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const [miss, setMiss] = useState(false);
  const [open, setOpen] = useState<Rule | null>(null);
  const [freeze, setFreeze] = useState(false);
  const mine = useMyVault();
  const [chainPaused, setChainPaused] = useState<boolean>();
  const [pending, setPending] = useState(false);
  const paused = mine ? chainPaused : s.vault.paused;
  useEffect(() => {
    let live = true;
    setChainPaused(undefined);
    if (mine && !pending) void import("./onchain")
      .then(m => m.readPaused(mine.vault))
      .then(value => { if (live) setChainPaused(value); })
      .catch(() => { if (live) toast(t("체인 상태를 확인하지 못했어요.", "Could not read vault status.")); });
    return () => { live = false; };
  }, [mine?.vault, pending]);
  async function toggleFreeze() {
    if (pending || paused === undefined) return;
    setFreeze(false);
    setPending(true);
    try {
      if (mine) {
        const hash = await (await import("./onchain")).setVaultPaused(mine.vault, !paused);
        s.log({ kind: "freeze", title: paused ? ["테스트넷 정지 해제", "Testnet resumed"] : ["테스트넷 금고 정지", "Testnet paused"], hash });
      } else s.setPaused(!paused);
      toast((mine ? t("테스트넷 · ", "Testnet · ") : t("모의 · ", "Simulation · ")) + (paused ? t("정지 해제 확인", "Resume confirmed") : t("금고 정지 확인", "Pause confirmed")));
    } catch (err) {
      toast(t("변경을 확인하지 못했어요. ", "Change unconfirmed. ") + walletMessage(err));
    } finally { setPending(false); }
  }
  const [pack, setPack] = useState<Pack | null>(null);
  const left = cooldownLeft(s);
  const used = s.vault.usedToday / s.vault.dailyLimit;

  const submit = (text: string) => {
    if (watchPrompt(text)) return ask(text);
    const d = parseRule(text);
    if (d) {
      setDraft(d);
      setMiss(false);
    } else setMiss(true);
  };

  return (
    <div className="page">
      <section className={`vault-card${paused ? " is-frozen" : ""}`}>
        <div className="vault-card-top">
          <span className="vault-badge">
            <Gem size={20} />
          </span>
          <b>{mine ? t("테스트넷 금고 · USDT", "Testnet vault · USDT") : t("모의 금고", "Demo vault")}</b>
          <span className={`status ${paused ? "is-down" : left ? "is-warn" : "is-up"}`}>
            <i /> {pending ? t("서명·반영 확인 중", "Awaiting confirmation") : mine
              ? paused === undefined ? t("상태 미확인", "Unconfirmed") : paused ? t("체인 정지", "Paused on chain") : t("체인 활성", "Active on chain")
              : vaultStatus(s).label}
          </span>
        </div>
        <small>{t("아래 금액은 모의 사용량 · 바이낸스 주문에 영향 없음", "Sample usage below · no effect on Binance orders")}</small>
        <Meter value={used} tone={used > 0.9 ? "down" : "gold"} label={t("오늘 보낸 금액", "Sent today")} />
        <div className="vault-used">
          <b>{num(s.vault.usedToday)}</b> / {num(s.vault.dailyLimit)} USDC
        </div>
        <button className={`freeze-btn${paused ? " is-on" : ""}`} disabled={pending || paused === undefined} onClick={() => setFreeze(true)}>
          <IconSnow size={17} />
          <span>{paused ? t("정지 해제", "Lift the freeze") : t("긴급 정지", "Emergency freeze")}</span>
        </button>
      </section>
      <NightLink />
      {freeze && paused !== undefined && <FreezeSheet key={mine?.vault} on={paused} confirm={() => void toggleFreeze()} linked={!!mine} onClose={() => setFreeze(false)} />}

      {left > 0 && (
        <div className="banner is-warn">
          <IconClock size={18} />
          <div>
            <b>{t(`새 주문 ${mmss(left)} 뒤 가능`, `Orders reopen in ${mmss(left)}`)}</b>
          </div>
        </div>
      )}

      <section className="section">
        <h2 className="section-title">{t("새 규칙", "New rule")}</h2>
        <form
          className="rule-input"
          onSubmit={(e) => {
            e.preventDefault();
            if (draftText.trim()) submit(draftText);
          }}
        >
          <input
            value={draftText}
            onChange={(e) => {
              setDraftText(e.target.value);
              setMiss(false);
            }}
            placeholder={t("예: 새벽 1시 이후에는 주문 막아줘", "e.g. Block orders after 1 AM")}
            aria-label={t("새 규칙", "New rule")}
          />
          <button className="send-btn" aria-label={t("규칙 만들기", "Create rule")} disabled={!draftText.trim()}>
            <IconArrowUp size={18} />
          </button>
        </form>
        {miss && <p className="hint is-error">{t("규칙으로 바꾸지 못했어요", "Could not turn that into a rule")}</p>}
        <div className="templates">
          {ruleTemplates().map((x) => (
            <button key={x.prompt} onClick={() => submit(x.prompt)}>
              <b>{x.label}</b>
            </button>
          ))}
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">{t("추천 묶음", "Rule packs")}</h2>
        <div className="packs">
          {rulePacks().map((p) => (
            <button key={p.id} onClick={() => setPack(p)}>
              <b>{p.name}</b>
            </button>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-row">
          <span className="section-lead">
            <h2 className="section-title">{t("적용 중", "In force")}</h2>
            <ChainChip />
          </span>
          <button className="link" onClick={() => go("checkup")}>
            {t("보안 점검", "Security checkup")}
          </button>
        </div>
        <ul className="rule-list">
          {s.rules.map((r) => (
            <li key={r.id}>
              <button className={`rule${r.status === "unlocking" ? " is-unlocking" : ""}`} onClick={() => setOpen(r)}>
                <span className="rule-icon">{ruleIcon(r.kind)}</span>
                <span className="rule-text">
                  <b>
                    {tx(r.title)}
                    {r.kind === "daily-limit" && r.value ? ` ${num(r.value)} USDC` : ""}
                  </b>
                </span>
                {r.kind === "daily-limit" && s.vault.pendingLimit ? (
                  <span className="rule-wait">{wait(s.vault.pendingLimit.at - s.now)}</span>
                ) : r.status === "unlocking" && r.unlockAt ? (
                  <span className="rule-wait">{wait(r.unlockAt - s.now)}</span>
                ) : null}
                {r.builtin ? <IconLock size={16} className="muted" /> : <IconChevronRight size={17} className="muted" />}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="section">
        <button className="lab-card" onClick={() => go("lab")}>
          <span className="lab-card-icon">
            <IconBolt size={22} />
          </span>
          <b>{t("방어 테스트", "Attack lab")}</b>
          <IconChevronRight size={18} />
        </button>
      </section>

      {draft && (
        <NewRuleSheet
          draft={draft}
          onClose={() => setDraft(null)}
          onDone={() => {
            setDraft(null);
            setDraftText("");
            toast(t("규칙을 걸었어요", "Rule set"));
          }}
        />
      )}
      {pack && (
        <PackSheet
          pack={pack}
          onClose={() => setPack(null)}
          onDone={(n) => {
            setPack(null);
            toast(t(`규칙 ${n}개를 걸었어요`, `${n} rules set`));
          }}
        />
      )}
      {open && <RuleSheet rule={s.rules.find((r) => r.id === open.id) ?? open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/**
 * Whether the visitor's own vault on the testnet holds the rules listed here. A change made on this
 * page asks the wallet straight away; one made elsewhere waits for a tap. A queued change whose day
 * is over is applied with the agent key, so the owner signs nothing for it.
 */
function ChainChip() {
  const s = useStore();
  const mine = useMyVault();
  const { toast } = useApp();
  const w = wanted(s.rules, s.vault);
  const key = JSON.stringify({ ...w, paused: undefined });
  const [sync, setSync] = useState<Sync | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const seen = useRef<string | null>(null);
  const applied = useRef<string | null>(null);

  const run = async (kind: "sign" | "apply") => {
    setBusy(true);
    try {
      const m = await import("./onchain");
      const hashes = kind === "sign" ? await m.signRules(w) : await m.applyQueued(w);
      if (hashes.length) s.log({ kind: "rule", title: ["금고에 규칙 기록", "Rules written to the vault"], hash: hashes[hashes.length - 1] });
      setSync(await m.vaultSync(w));
    } catch (e) {
      toast(walletMessage(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!mine) return;
    let alive = true;
    import("./onchain")
      .then((m) => m.vaultSync(w))
      .then((x) => {
        if (!alive) return;
        setSync(x);
        const changed = seen.current !== null && seen.current !== key;
        seen.current = key;
        if (x.kind === "sign" && changed) void run("sign");
        if (x.kind === "apply" && applied.current !== key) {
          applied.current = key;
          void run("apply");
        }
      })
      .catch(() => alive && setSync(null));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine?.vault, key, tick]);

  // Look again when a queued change's day is over.
  useEffect(() => {
    if (sync?.kind !== "waiting") return;
    const id = window.setTimeout(() => setTick((n) => n + 1), Math.max(1000, sync.at - Date.now() + 5000));
    return () => window.clearTimeout(id);
  }, [sync]);

  if (!mine || !sync) return null;
  if (sync.kind === "synced")
    return (
      <span className="status is-up">
        <IconCheck size={12} /> {t("체인", "On chain")}
      </span>
    );
  if (sync.kind === "waiting")
    return (
      <span className="status is-warn">
        <IconClock size={12} /> {wait(sync.at - s.now)}
      </span>
    );
  return (
    <button className="status is-warn" disabled={busy} onClick={() => run(sync.kind === "sign" ? "sign" : "apply")}>
      {busy ? <span className="spin" aria-hidden style={{ width: 10, height: 10 }} /> : <IconLock size={12} />} {sync.kind === "sign" ? t("서명", "Sign") : t("적용", "Apply")}
    </button>
  );
}

function FreezeSheet({ onClose, on, confirm, linked }: { onClose: () => void; on: boolean; confirm: () => void; linked: boolean }) {
  return (
    <Sheet label={on ? t("정지 해제", "Lift the freeze") : t("긴급 정지", "Emergency freeze")} onClose={onClose}>
      <SheetHead lead={<span className={`rule-icon${on ? "" : " is-danger"}`}><IconSnow size={20} /></span>} title={on ? t("정지 해제", "Lift the freeze") : t("긴급 정지", "Emergency freeze")} onClose={onClose} />
      <dl className="kv">
        <div>
          <dt>{on ? t("다시 되는 것", "Resumes") : t("멈추는 것", "Stops")}</dt>
          <dd>{linked ? t("테스트넷 금고만 · 지갑 서명 필요", "Testnet vault only · signature required") : t("모의 송금 · 스왑 · 주문", "Simulated transfers, swaps and orders")}</dd>
        </div>
        <div>
          <dt>{t("그대로인 것", "Unchanged")}</dt>
          <dd>{t("내 자산, 걸어둔 규칙", "Your assets and rules")}</dd>
        </div>
      </dl>
      <HoldButton
        tone={on ? undefined : "danger"}
        icon={false}
        label={on ? t("길게 눌러 해제", "Hold to lift") : t("길게 눌러 정지", "Hold to freeze")}
        onDone={confirm}
      />
    </Sheet>
  );
}

type Pack = { id: string; name: string; prompts: string[] };

/** Rules that belong together, signed in one go. Each line goes through the same parser as typed rules. */
const rulePacks = (): Pack[] => [
  {
    id: "starter",
    name: t("입문", "Starter"),
    prompts: [t("레버리지는 5배까지만", "Cap leverage at 5x"), t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss"), t("새벽 1시 이후에는 주문 막아줘", "Block orders after 1 AM")],
  },
  {
    id: "perp",
    name: t("선물 트레이더", "Futures trader"),
    prompts: [t("레버리지는 10배까지만", "Cap leverage at 10x"), t("손실 나면 60분 동안 주문 막아줘", "Block orders for 60 minutes after a loss"), t("하루 손실 300 USDC 넘으면 멈춰줘", "Stop me after losing 300 USDC in a day")],
  },
  {
    id: "sleep",
    name: t("야간 보호", "Night guard"),
    prompts: [t("새벽 1시 이후에는 주문 막아줘", "Block orders after 1 AM"), t("하루 손실 200 USDC 넘으면 멈춰줘", "Stop me after losing 200 USDC in a day")],
  },
];

function PackSheet({ pack, onClose, onDone }: { pack: Pack; onClose: () => void; onDone: (n: number) => void }) {
  const s = useStore();
  const [step, setStep] = useState(-1);
  const drafts = pack.prompts.map(parseRule).filter((d): d is RuleDraft => !!d);
  const steps = [t("기기 키로 한 번에 서명", "One signature from your device key"), t(`금고에 규칙 ${drafts.length}개 저장`, `${drafts.length} rules stored in the vault`), t("BNB Chain에 기록", "Recorded on BNB Chain")];

  useEffect(() => {
    if (step < 0) return;
    const id = window.setTimeout(() => {
      if (step === 2) {
        drafts.forEach((d) => s.addRule(d));
        onDone(drafts.length);
      } else setStep(step + 1);
    }, 620);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  return (
    <Sheet label={pack.name} onClose={onClose} tall>
      <SheetHead lead={<span className="rule-icon">{<IconShield size={19} />}</span>} title={pack.name} onClose={onClose} />
      <ul className="rule-list">
        {drafts.map((d) => (
          <li key={d.kind}>
            <div className="rule">
              <span className="rule-icon">{ruleIcon(d.kind)}</span>
              <span className="rule-text">
                <b>{tx(d.title)}</b>
              </span>
            </div>
          </li>
        ))}
      </ul>
      {step < 0 ? (
        <HoldButton label={t(`길게 눌러 ${drafts.length}개 서명`, `Hold to sign all ${drafts.length}`)} onDone={() => setStep(0)} />
      ) : (
        <ol className="approval-steps">
          {steps.map((label, i) => (
            <li key={label} className={i < step ? "is-done" : i === step ? "is-now" : ""}>
              <i>{i < step ? <IconCheck size={13} /> : null}</i>
              {label}
            </li>
          ))}
        </ol>
      )}
    </Sheet>
  );
}

function NewRuleSheet({ draft, onClose, onDone }: { draft: RuleDraft; onClose: () => void; onDone: () => void }) {
  const s = useStore();
  const [step, setStep] = useState(-1);
  const steps = [t("기기 키로 서명", "Signed with your device key"), t("금고에 규칙 저장", "Rule stored in the vault"), t("BNB Chain에 기록", "Recorded on BNB Chain")];
  const replaces = s.rules.find((r) => r.kind === draft.kind && !r.builtin);

  useEffect(() => {
    if (step < 0) return;
    const id = window.setTimeout(() => {
      if (step === 2) {
        if (draft.kind === "daily-limit" && draft.value) s.changeLimit(draft.value);
        else s.addRule(draft);
        onDone();
      } else setStep(step + 1);
    }, 620);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  return (
    <Sheet label={t("새 규칙", "New rule")} onClose={onClose}>
      <SheetHead lead={<span className="rule-icon">{ruleIcon(draft.kind)}</span>} title={t("새 규칙", "New rule")} onClose={onClose} />
      <div className="rule-preview">
        <b>
          {tx(draft.title)}
          {draft.kind === "daily-limit" && draft.value ? ` ${num(draft.value)} USDC` : ""}
        </b>
      </div>
      <dl className="kv">
        <div>
          <dt>{t("해제", "Removal")}</dt>
          <dd>{t("24시간 뒤", "After 24 hours")}</dd>
        </div>
        {replaces && (
          <div>
            <dt>{t("바뀌는 규칙", "Replaces")}</dt>
            <dd>{tx(replaces.title)}</dd>
          </div>
        )}
      </dl>
      {step < 0 ? (
        <HoldButton label={t("길게 눌러 서명", "Hold to sign")} onDone={() => setStep(0)} />
      ) : (
        <ol className="approval-steps">
          {steps.map((label, i) => (
            <li key={label} className={i < step ? "is-done" : i === step ? "is-now" : ""}>
              <i>{i < step ? <IconCheck size={13} /> : null}</i>
              {label}
            </li>
          ))}
        </ol>
      )}
    </Sheet>
  );
}

function RuleSheet({ rule: r, onClose }: { rule: Rule; onClose: () => void }) {
  const s = useStore();
  const { toast } = useApp();
  const [limit, setLimit] = useState(r.value ?? 0);
  const unlocking = r.status === "unlocking" && r.unlockAt;
  const pending = r.kind === "daily-limit" ? s.vault.pendingLimit : undefined;
  return (
    <Sheet label={tx(r.title)} onClose={onClose}>
      <SheetHead lead={<span className="rule-icon">{ruleIcon(r.kind)}</span>} title={tx(r.title)} onClose={onClose} />
      {r.kind === "daily-limit" && (
        <div className="limit-edit">
          <button aria-label={t("줄이기", "Lower")} onClick={() => setLimit((v) => Math.max(100, v - 100))}>
            −
          </button>
          <b>
            {num(limit)} <span>USDC</span>
          </b>
          <button aria-label={t("늘리기", "Raise")} onClick={() => setLimit((v) => v + 100)}>
            +
          </button>
        </div>
      )}
      <dl className="kv">
        <div>
          <dt>{t("막은 횟수", "Times refused")}</dt>
          <dd>{r.blocked}</dd>
        </div>
        <div>
          <dt>{unlocking ? t("해제", "Unlocks") : t("거래 해시", "Tx hash")}</dt>
          <dd>
            {unlocking ? (
              wait(r.unlockAt! - s.now)
            ) : (
              <button
                className="mono-link"
                onClick={() => {
                  copyAnd(r.tx, toast);
                }}
              >
                {short(r.tx, 8, 6)} <IconCopy size={13} />
              </button>
            )}
          </dd>
        </div>
      </dl>
      {pending && (
        <div className="banner is-warn in-sheet">
          <IconClock size={18} />
          <div>
            <b>{t(`${wait(pending.at - s.now)} 뒤 ${num(pending.value)} USDC`, `${num(pending.value)} USDC in ${wait(pending.at - s.now)}`)}</b>
          </div>
          <button
            className="banner-act"
            onClick={() => {
              s.cancelLimitChange();
              toast(t("취소했어요", "Cancelled"));
            }}
          >
            {t("취소", "Cancel")}
          </button>
        </div>
      )}
      {r.kind === "daily-limit" && limit !== r.value && (
        <>
          <p className="hint">
            {limit > (r.value ?? 0)
              ? t("24시간 뒤 적용", "Applies in 24 hours")
              : t("바로 적용", "Applies at once")}
          </p>
          <HoldButton
            label={t(`길게 눌러 ${num(limit)} USDC로 변경`, `Hold to set ${num(limit)} USDC`)}
            onDone={() => {
              const when = s.changeLimit(limit);
              toast(when === "later" ? t("24시간 뒤 적용돼요", "Applies in 24 hours") : t("하루 한도를 낮췄어요", "Daily limit lowered"));
              onClose();
            }}
          />
        </>
      )}
      {r.builtin ? (
        <p className="fine">{t("기본 규칙 · 해제 불가", "Built-in · cannot be removed")}</p>
      ) : unlocking ? (
        <button
          className="btn is-yellow"
          onClick={() => {
            s.cancelUnlock(r.id);
            toast(t("해제를 취소했어요", "Removal cancelled"));
            onClose();
          }}
        >
          {t("해제 취소", "Cancel removal")}
        </button>
      ) : r.kind !== "daily-limit" ? (
        <>
          <HoldButton
            tone="danger"
            icon={false}
            label={t("길게 눌러 해제 · 24시간 뒤", "Hold to remove · in 24 hours")}
            onDone={() => {
              s.requestUnlock(r.id);
              toast(t("24시간 뒤 해제돼요", "Unlocks in 24 hours"));
              onClose();
            }}
          />
        </>
      ) : null}
    </Sheet>
  );
}
