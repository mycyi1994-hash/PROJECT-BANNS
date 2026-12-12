import { useEffect, useState } from "react";
import { parseRule, ruleTemplates, type RuleDraft } from "./api";
import { useApp } from "./app-context";
import { IconArrowUp, IconBolt, IconCheck, IconChevronRight, IconClock, IconCopy, IconLock, IconMoon, IconShield, IconSnow, IconTrend, IconUser, IconWallet } from "./icons";
import { ago, mmss, num, wait, t, tx } from "./i18n";
import { short, type Rule } from "./model";
import { cooldownLeft, useStore, vaultStatus } from "./store";
import { Gem, HoldButton, Ring, Sheet, SheetHead } from "./ui";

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
  const { go, toast } = useApp();
  const [draftText, setDraftText] = useState("");
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const [miss, setMiss] = useState(false);
  const [open, setOpen] = useState<Rule | null>(null);
  const [freeze, setFreeze] = useState(false);
  const [pack, setPack] = useState<Pack | null>(null);
  const left = cooldownLeft(s);
  const blockedTotal = s.activity.filter((a) => a.kind === "blocked").length;
  const used = s.vault.usedToday / s.vault.dailyLimit;

  const submit = (text: string) => {
    const d = parseRule(text);
    if (d) {
      setDraft(d);
      setMiss(false);
    } else setMiss(true);
  };

  return (
    <div className="page">
      <section className={`vault-card${s.vault.paused ? " is-frozen" : ""}`}>
        <div className="vault-card-top">
          <span className="vault-badge">
            <Gem size={20} />
          </span>
          <div>
            <b>{t("Banns 금고", "Banns Vault")}</b>
            <button
              className="mono-link"
              onClick={() => {
                navigator.clipboard?.writeText(s.vault.address).catch(() => {});
                toast(t("금고 주소를 복사했어요", "Vault address copied"));
              }}
            >
              {short(s.vault.address)} <IconCopy size={12} />
            </button>
          </div>
          <span className={`status ${s.vault.paused ? "is-down" : left ? "is-warn" : "is-up"}`}>
            <i /> {vaultStatus(s).label}
          </span>
        </div>
        <div className="vault-card-mid">
          <Ring value={used} size={76} tone={used > 0.9 ? "down" : "gold"}>
            <b>{Math.round(used * 100)}%</b>
          </Ring>
          <div className="vault-limit">
            <small>{t("오늘 보낸 금액", "Sent today")}</small>
            <b>
              {num(s.vault.usedToday)} <span>/ {num(s.vault.dailyLimit)} USDC</span>
            </b>
          </div>
        </div>
        <div className="vault-card-stats">
          <div>
            <b>{s.rules.length}</b>
            <span>{t("규칙", "Rules")}</span>
          </div>
          <div>
            <b>{blockedTotal}</b>
            <span>{t("차단", "Refused")}</span>
          </div>
        </div>
        <button className={`freeze-btn${s.vault.paused ? " is-on" : ""}`} onClick={() => setFreeze(true)}>
          <IconSnow size={17} />
          <span>{s.vault.paused ? t("정지 해제", "Lift the freeze") : t("긴급 정지", "Emergency freeze")}</span>
        </button>
      </section>
      {freeze && <FreezeSheet onClose={() => setFreeze(false)} />}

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
              <b>{x.prompt}</b>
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
              <em>{t(`규칙 ${p.prompts.length}개`, `${p.prompts.length} rules`)}</em>
            </button>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-row">
          <h2 className="section-title">{t("적용 중", "In force")}</h2>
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
                  {r.kind === "daily-limit" && s.vault.pendingLimit ? (
                    <small>{t(`${wait(s.vault.pendingLimit.at - s.now)} 뒤 ${num(s.vault.pendingLimit.value)} USDC`, `${num(s.vault.pendingLimit.value)} USDC in ${wait(s.vault.pendingLimit.at - s.now)}`)}</small>
                  ) : r.status === "unlocking" && r.unlockAt ? (
                    <small>{t(`${wait(r.unlockAt - s.now)} 뒤 해제`, `Unlocks in ${wait(r.unlockAt - s.now)}`)}</small>
                  ) : r.blocked ? (
                    <small>{t(`차단 ${r.blocked}번`, `Refused ${r.blocked}`)}</small>
                  ) : null}
                </span>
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

function FreezeSheet({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const { toast } = useApp();
  const on = s.vault.paused;
  return (
    <Sheet label={on ? t("정지 해제", "Lift the freeze") : t("긴급 정지", "Emergency freeze")} onClose={onClose}>
      <SheetHead lead={<span className={`rule-icon${on ? "" : " is-danger"}`}><IconSnow size={20} /></span>} title={on ? t("정지 해제", "Lift the freeze") : t("긴급 정지", "Emergency freeze")} onClose={onClose} />
      <dl className="kv">
        <div>
          <dt>{on ? t("다시 되는 것", "Resumes") : t("멈추는 것", "Stops")}</dt>
          <dd>{t("송금 · 스왑 · 주문", "Transfers · swaps · orders")}</dd>
        </div>
        <div>
          <dt>{t("그대로인 것", "Unchanged")}</dt>
          <dd>{t("내 자산, 걸어둔 규칙", "Your assets and rules")}</dd>
        </div>
        <div>
          <dt>{t("컨트랙트 호출", "Contract call")}</dt>
          <dd>
            <code>setPaused({on ? "false" : "true"})</code>
          </dd>
        </div>
      </dl>
      <HoldButton
        tone={on ? undefined : "danger"}
        icon={false}
        label={on ? t("길게 눌러 해제", "Hold to lift") : t("길게 눌러 정지", "Hold to freeze")}
        onDone={() => {
          s.setPaused(!on);
          toast(on ? t("정지를 풀었어요", "Freeze lifted") : t("금고를 멈췄어요", "Vault frozen"));
          onClose();
        }}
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
        {drafts.map((d) => {
          const has = s.rules.find((r) => r.kind === d.kind && !r.builtin);
          return (
            <li key={d.kind}>
              <div className="rule">
                <span className="rule-icon">{ruleIcon(d.kind)}</span>
                <span className="rule-text">
                  <b>{tx(d.title)}</b>
                  {has && <small>{t(`교체: ${tx(has.title)}`, `Replaces: ${tx(has.title)}`)}</small>}
                </span>
              </div>
            </li>
          );
        })}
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
          <dt>{t("저장 위치", "Stored in")}</dt>
          <dd>{t("BNB Chain 금고", "Vault on BNB Chain")}</dd>
        </div>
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
          <div>
            <b>{num(limit)}</b>
            <span>{t("USDC / 하루", "USDC / day")}</span>
          </div>
          <button aria-label={t("늘리기", "Raise")} onClick={() => setLimit((v) => v + 100)}>
            +
          </button>
        </div>
      )}
      <dl className="kv">
        <div>
          <dt>{t("상태", "Status")}</dt>
          <dd>{unlocking ? t(`해제 대기 · ${wait(r.unlockAt! - s.now)}`, `Unlocking · ${wait(r.unlockAt! - s.now)}`) : t("지키는 중", "In force")}</dd>
        </div>
        <div>
          <dt>{t("막은 횟수", "Times refused")}</dt>
          <dd>{r.blocked}</dd>
        </div>
        <div>
          <dt>{t("서명", "Signed")}</dt>
          <dd>{ago(r.createdAt, s.now)}</dd>
        </div>
        <div>
          <dt>{t("거래 해시", "Tx hash")}</dt>
          <dd>
            <button
              className="mono-link"
              onClick={() => {
                navigator.clipboard?.writeText(r.tx).catch(() => {});
                toast(t("해시를 복사했어요", "Hash copied"));
              }}
            >
              {short(r.tx, 8, 6)} <IconCopy size={13} />
            </button>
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
