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
            <small>{t(`${num(s.remaining)} USDC 남음 · 자정에 초기화`, `${num(s.remaining)} USDC left · resets at midnight`)}</small>
          </div>
        </div>
        <div className="vault-card-stats">
          <div>
            <b>{s.rules.length}</b>
            <span>{t("걸린 규칙", "Rules")}</span>
          </div>
          <div>
            <b>{blockedTotal}</b>
            <span>{t("막은 요청", "Refused")}</span>
          </div>
          <div>
            <b>$0</b>
            <span>{t("잃은 돈", "Lost")}</span>
          </div>
        </div>
        <button className={`freeze-btn${s.vault.paused ? " is-on" : ""}`} onClick={() => setFreeze(true)}>
          <IconSnow size={17} />
          <span>{s.vault.paused ? t("정지 상태예요. 눌러서 해제하기", "Frozen. Tap to lift") : t("긴급 정지", "Emergency freeze")}</span>
          <small>{s.vault.paused ? "" : t("전부 멈추기", "Stop everything")}</small>
        </button>
      </section>
      {freeze && <FreezeSheet onClose={() => setFreeze(false)} />}

      {left > 0 && (
        <div className="banner is-warn">
          <IconClock size={18} />
          <div>
            <b>{t(`새 주문은 ${mmss(left)} 뒤에 열려요`, `New orders reopen in ${mmss(left)}`)}</b>
            <small>{t("손실 직후 멈춤 규칙이 작동 중이에요. 포지션 정리는 지금도 돼요.", "Your pause-after-loss rule is running. Closing positions still works.")}</small>
          </div>
        </div>
      )}

      <section className="section">
        <h2 className="section-title">{t("말로 규칙 만들기", "Make a rule in your own words")}</h2>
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
        {miss && <p className="hint is-error">{t("아직 이 문장은 규칙으로 바꾸지 못했어요. 아래 예시처럼 말해 보세요.", "I could not turn that into a rule yet. Try one of the examples below.")}</p>}
        <div className="templates">
          {ruleTemplates().map((x) => (
            <button key={x.prompt} onClick={() => submit(x.prompt)}>
              <b>{x.prompt}</b>
              <small>{x.hint}</small>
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
              <small>{p.sub}</small>
              <em>{t(`규칙 ${p.prompts.length}개`, `${p.prompts.length} rules`)}</em>
            </button>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-row">
          <h2 className="section-title">{t("지키고 있는 규칙", "Rules in force")}</h2>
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
                  <small>
                    {r.kind === "daily-limit" && s.vault.pendingLimit
                      ? t(`${wait(s.vault.pendingLimit.at - s.now)} 뒤 ${num(s.vault.pendingLimit.value)} USDC로 올라가요`, `Rises to ${num(s.vault.pendingLimit.value)} USDC in ${wait(s.vault.pendingLimit.at - s.now)}`)
                      : r.status === "unlocking" && r.unlockAt
                      ? t(`${wait(r.unlockAt - s.now)} 뒤에 풀려요`, `Unlocks in ${wait(r.unlockAt - s.now)}`)
                      : r.blocked
                        ? t(`${r.blocked}번 막음 · ${ago(r.createdAt, s.now)} 서명`, `Refused ${r.blocked} · signed ${ago(r.createdAt, s.now)}`)
                        : t(`${ago(r.createdAt, s.now)} 서명`, `Signed ${ago(r.createdAt, s.now)}`)}
                  </small>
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
          <span>
            <b>{t("방어 테스트", "Attack lab")}</b>
            <small>{t("AI가 속거나 키가 털리면 어떻게 될까요? 직접 공격해 보세요.", "What if the AI is fooled or a key is stolen? Attack it yourself.")}</small>
          </span>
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
            toast(t("규칙을 걸었어요. 이제 금고가 직접 지켜요.", "Rule set. The vault enforces it from now on."));
          }}
        />
      )}
      {pack && (
        <PackSheet
          pack={pack}
          onClose={() => setPack(null)}
          onDone={(n) => {
            setPack(null);
            toast(t(`규칙 ${n}개를 걸었어요. 이제 금고가 직접 지켜요.`, `${n} rules set. The vault enforces them from now on.`));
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
      <SheetHead lead={<span className={`rule-icon${on ? "" : " is-danger"}`}><IconSnow size={20} /></span>} title={on ? t("정지를 풀까요?", "Lift the freeze?") : t("금고를 통째로 멈출까요?", "Freeze the whole vault?")} onClose={onClose} />
      <p className="sheet-sub">
        {on
          ? t("풀고 나면 규칙과 한도 안에서 송금과 주문이 다시 돼요. 정지한 이유가 해결됐는지 먼저 확인해 주세요.", "After lifting, transfers and orders work again inside your rules and limit. Check that the reason you froze it is resolved.")
          : t("기기를 잃어버렸거나 이상한 승인 요청이 뜰 때 쓰세요. 멈춘 동안에는 AI의 요청도, 내 승인도 금고가 전부 거절해요.", "Use it when a device is lost or an approval looks wrong. While frozen, the vault refuses everything: the AI's requests and your own approvals.")}
      </p>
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
          toast(on ? t("정지를 풀었어요", "Freeze lifted") : t("금고를 멈췄어요. 아무것도 나가지 않아요.", "Vault frozen. Nothing leaves."));
          onClose();
        }}
      />
      <p className="fine">{t("정지와 해제는 소유자인 내 기기만 할 수 있어요.", "Only your device, the owner, can freeze or lift.")}</p>
    </Sheet>
  );
}

type Pack = { id: string; name: string; sub: string; prompts: string[] };

/** Rules that belong together, signed in one go. Each line goes through the same parser as typed rules. */
const rulePacks = (): Pack[] => [
  {
    id: "starter",
    name: t("처음이라면", "Starter"),
    sub: t("과한 레버리지와 충동 매매부터 막아요", "Stops heavy leverage and impulse trades first"),
    prompts: [t("레버리지는 5배까지만", "Cap leverage at 5x"), t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss"), t("새벽 1시 이후에는 주문 막아줘", "Block orders after 1 AM")],
  },
  {
    id: "perp",
    name: t("선물 트레이더", "Futures trader"),
    sub: t("크게 잃는 날을 없애는 조합이에요", "Built to take away the big losing day"),
    prompts: [t("레버리지는 10배까지만", "Cap leverage at 10x"), t("손실 나면 60분 동안 주문 막아줘", "Block orders for 60 minutes after a loss"), t("하루 손실 300 USDC 넘으면 멈춰줘", "Stop me after losing 300 USDC in a day")],
  },
  {
    id: "sleep",
    name: t("잠은 자야죠", "Sleep first"),
    sub: t("밤과 연속 손실에서 나를 떼어놔요", "Keeps you away from nights and losing streaks"),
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
      <p className="sheet-sub">{pack.sub}</p>
      <ul className="rule-list">
        {drafts.map((d) => {
          const has = s.rules.find((r) => r.kind === d.kind && !r.builtin);
          return (
            <li key={d.kind}>
              <div className="rule">
                <span className="rule-icon">{ruleIcon(d.kind)}</span>
                <span className="rule-text">
                  <b>{tx(d.title)}</b>
                  <small>{has ? t(`지금 규칙을 바꿔요: ${tx(has.title)}`, `Replaces: ${tx(has.title)}`) : tx(d.desc)}</small>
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
      <p className="fine">{t("하나씩 풀 수 있어요. 푸는 데는 규칙마다 24시간이 걸려요.", "Each can be removed on its own. Removing one takes 24 hours.")}</p>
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
      <SheetHead lead={<span className="rule-icon">{ruleIcon(draft.kind)}</span>} title={t("이렇게 이해했어요", "Here is what I understood")} onClose={onClose} />
      <div className="rule-preview">
        <b>
          {tx(draft.title)}
          {draft.kind === "daily-limit" && draft.value ? ` ${num(draft.value)} USDC` : ""}
        </b>
        <p>{tx(draft.desc)}</p>
      </div>
      <dl className="kv">
        <div>
          <dt>{t("누가 지키나", "Enforced by")}</dt>
          <dd>{t("BNB Chain 금고 (AI 아님)", "Vault on BNB Chain, not the AI")}</dd>
        </div>
        <div>
          <dt>{t("풀려면", "To remove")}</dt>
          <dd>{t("24시간 대기 후 재서명", "Wait 24 hours, then sign again")}</dd>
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
      <p className="fine">{t("서명한 뒤에는 Banns도 이 규칙을 풀 수 없어요.", "After you sign, not even Banns can lift this rule.")}</p>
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
      <p className="sheet-sub">{tx(r.desc)}</p>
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
            <b>{t(`${wait(pending.at - s.now)} 뒤 ${num(pending.value)} USDC로 올라가요`, `Rises to ${num(pending.value)} USDC in ${wait(pending.at - s.now)}`)}</b>
            <small>{t("그 전에는 지금 한도를 그대로 지켜요.", "The current limit holds until then.")}</small>
          </div>
          <button
            className="banner-act"
            onClick={() => {
              s.cancelLimitChange();
              toast(t("한도 올리기를 취소했어요", "The increase was cancelled"));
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
              ? t("한도를 올리는 건 규칙을 느슨하게 하는 일이라 24시간 뒤에 적용돼요.", "Raising the limit loosens a rule, so it applies after 24 hours.")
              : t("한도를 낮추는 건 바로 적용돼요.", "Lowering the limit applies at once.")}
          </p>
          <HoldButton
            label={t(`길게 눌러 ${num(limit)} USDC로 변경`, `Hold to set ${num(limit)} USDC`)}
            onDone={() => {
              const when = s.changeLimit(limit);
              toast(when === "later" ? t("24시간 뒤에 올라가요. 그 전에는 지금 한도를 지켜요.", "It rises in 24 hours. The current limit holds until then.") : t("하루 한도를 낮췄어요", "Daily limit lowered"));
              onClose();
            }}
          />
        </>
      )}
      {r.builtin ? (
        <p className="fine">{t("기본 보호 규칙이라 풀 수 없어요.", "This is a built-in protection and cannot be removed.")}</p>
      ) : unlocking ? (
        <button
          className="btn is-yellow"
          onClick={() => {
            s.cancelUnlock(r.id);
            toast(t("해제를 취소했어요. 규칙은 그대로예요.", "Removal cancelled. The rule stays."));
            onClose();
          }}
        >
          {t("해제 취소하고 계속 지키기", "Cancel removal and keep it")}
        </button>
      ) : r.kind !== "daily-limit" ? (
        <>
          <HoldButton
            tone="danger"
            icon={false}
            label={t("길게 눌러 해제 요청", "Hold to request removal")}
            onDone={() => {
              s.requestUnlock(r.id);
              toast(t("24시간 뒤에 풀려요. 그 전에는 계속 지켜요.", "It unlocks in 24 hours and keeps holding until then."));
              onClose();
            }}
          />
          <p className="fine">{t("바로 풀리지 않아요. 흥분한 순간의 나를 막기 위해 24시간을 기다려요.", "It does not lift right away. The 24-hour wait protects you from yourself in the heat of the moment.")}</p>
        </>
      ) : null}
    </Sheet>
  );
}
