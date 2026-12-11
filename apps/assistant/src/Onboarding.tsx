import { useEffect, useRef, useState, type ReactNode } from "react";
import { Character } from "./Character";
import { IconArrowUp, IconCheck, IconChevronLeft, IconFinger, IconShield } from "./icons";

export type Profile = {
  name: string;
  email: string;
  experience: string;
  assets: string[];
  risk: string;
  briefing: string;
  dailyLimit: number;
};

const DEFAULT: Profile = {
  name: "",
  email: "",
  experience: "",
  assets: [],
  risk: "",
  briefing: "오전 8:00",
  dailyLimit: 500,
};

type Step = "splash" | "welcome" | "email" | "code" | "name" | "experience" | "assets" | "risk" | "briefing" | "limit" | "done";
const SETUP: Step[] = ["name", "experience", "assets", "risk", "briefing", "limit"];

export function Onboarding({ onDone }: { onDone: (p: Profile) => void }) {
  const [step, setStep] = useState<Step>("splash");
  const [history, setHistory] = useState<Step[]>([]);
  const [p, setP] = useState<Profile>(DEFAULT);
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    if (step !== "splash") return;
    const t = window.setTimeout(() => setStep("welcome"), 1100);
    return () => clearTimeout(t);
  }, [step]);

  const go = (next: Step) => {
    setHistory((h) => [...h, step]);
    setStep(next);
  };
  const back = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setStep(prev);
  };
  const skip = () => onDone({ ...p, name: p.name || "게스트" });

  if (step === "splash") {
    return (
      <div className="ob ob-splash" aria-label="Banns 시작 중">
        <div className="logo-mark big" aria-hidden="true">
          <span />
        </div>
      </div>
    );
  }

  const setupIdx = SETUP.indexOf(step);

  return (
    <div className="ob">
      <header className="ob-top">
        {history.length > 0 && step !== "done" ? (
          <button className="round-btn" aria-label="뒤로" onClick={back}>
            <IconChevronLeft />
          </button>
        ) : (
          <span />
        )}
        {setupIdx < 0 ? (
          <span />
        ) : (
          <div className="ob-progress" aria-label={`${SETUP.length}단계 중 ${setupIdx + 1}단계`}>
            {SETUP.map((s, i) => (
              <i key={s} className={i <= setupIdx ? "on" : ""} />
            ))}
          </div>
        )}
        {step !== "done" ? (
          <button className="ob-skip" onClick={skip}>
            건너뛰기
          </button>
        ) : (
          <span />
        )}
      </header>

      <main className="ob-body" key={step}>
        {step === "welcome" && <Welcome onEmail={() => go("email")} onSocial={() => go("name")} />}
        {step === "email" && (
          <EmailStep
            value={p.email}
            onChange={(v) => set("email", v)}
            onNext={() => go("code")}
            onBack={back}
          />
        )}
        {step === "code" && <CodeStep email={p.email} onNext={() => go("name")} onBack={back} />}
        {step === "name" && (
          <Ask title="어떻게 불러드릴까요?" sub="대화할 때 이 이름으로 불러요.">
            <form
              className="ob-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (p.name.trim()) go("experience");
              }}
            >
              <input
                className="ob-input"
                autoFocus
                value={p.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder="이름"
                aria-label="이름"
                maxLength={20}
              />
              <button className="btn-dark wide" disabled={!p.name.trim()}>
                다음
              </button>
            </form>
          </Ask>
        )}
        {step === "experience" && (
          <Ask title="투자는 얼마나 해보셨어요?" sub="설명을 얼마나 쉽게 할지 정하는 데 써요.">
            <Choices
              options={[
                ["처음이에요", "용어부터 쉽게 알려드릴게요"],
                ["1~3년", "핵심만 짚어드릴게요"],
                ["3년 이상", "숫자와 근거 위주로 말할게요"],
              ]}
              value={p.experience}
              onPick={(v) => {
                set("experience", v);
                window.setTimeout(() => go("assets"), 180);
              }}
            />
          </Ask>
        )}
        {step === "assets" && (
          <Ask title="주로 무엇에 투자하세요?" sub="여러 개 골라도 돼요. 브리핑에 이 종목들을 넣어요.">
            <div className="ob-chips">
              {["국내 주식", "미국 주식", "코인 현물", "선물·레버리지", "ETF", "예금·채권"].map((a) => {
                const on = p.assets.includes(a);
                return (
                  <button
                    key={a}
                    className={`ob-chip${on ? " is-on" : ""}`}
                    aria-pressed={on}
                    onClick={() => set("assets", on ? p.assets.filter((x) => x !== a) : [...p.assets, a])}
                  >
                    {on && <IconCheck size={16} />}
                    {a}
                  </button>
                );
              })}
            </div>
            <button className="btn-dark wide" disabled={!p.assets.length} onClick={() => go("risk")}>
              다음
            </button>
          </Ask>
        )}
        {step === "risk" && (
          <Ask title="한 달에 10%가 빠지면 어떻게 하세요?" sub="정답은 없어요. 경고를 얼마나 자주 할지 정해요.">
            <Choices
              options={[
                ["바로 팔아요", "작은 변동에도 미리 알려드릴게요"],
                ["지켜봐요", "큰 변동만 알려드릴게요"],
                ["더 사요", "기회일 때 알려드릴게요"],
              ]}
              value={p.risk}
              onPick={(v) => {
                set("risk", v);
                window.setTimeout(() => go("briefing"), 180);
              }}
            />
          </Ask>
        )}
        {step === "briefing" && (
          <Ask title="언제 먼저 말을 걸까요?" sub="그날 중요한 경제 일정을 쉬운 말로 정리해서 알려드려요.">
            <div className="ob-times">
              {["오전 7:00", "오전 8:00", "오전 9:00", "점심 12:00", "저녁 9:00"].map((t) => (
                <button key={t} className={`ob-chip${p.briefing === t ? " is-on" : ""}`} onClick={() => set("briefing", t)}>
                  {t}
                </button>
              ))}
            </div>
            <div className="ob-preview">
              <div className="ob-preview-head">
                <span className="logo-dot" /> Banns · {p.briefing}
              </div>
              {p.name || "회원"}님, 오늘 밤 10시 30분에 미국 물가 발표가 있어요. 결과에 따라 코인과 주식이 크게 움직일 수 있어요.
            </div>
            <button className="btn-dark wide" onClick={() => go("limit")}>
              다음
            </button>
          </Ask>
        )}
        {step === "limit" && (
          <Ask title="돈이 움직이는 일은 꼭 물어볼게요" sub="송금과 주문은 승인 전에는 실행되지 않아요. 하루 한도를 넘으면 승인해도 막혀요.">
            <div className="ob-limits" role="radiogroup" aria-label="하루 한도">
              {[100, 500, 1000, 3000].map((n) => (
                <button
                  key={n}
                  role="radio"
                  aria-checked={p.dailyLimit === n}
                  className={`ob-limit${p.dailyLimit === n ? " is-on" : ""}`}
                  onClick={() => set("dailyLimit", n)}
                >
                  <b>{n.toLocaleString()}</b>
                  <span>USDC / 하루</span>
                </button>
              ))}
            </div>
            <ul className="ob-rules">
              <li>
                <IconShield size={18} /> 처음 보내는 주소는 한도 안이어도 물어봐요
              </li>
              <li>
                <IconFinger size={18} /> 승인은 지문이나 얼굴 인식으로 해요
              </li>
            </ul>
            <button className="btn-dark wide" onClick={() => go("done")}>
              설정 마치기
            </button>
          </Ask>
        )}
        {step === "done" && (
          <div className="ob-done">
            <div className="ob-check">
              <IconCheck size={30} />
            </div>
            <h1>준비됐어요, {p.name || "회원"}님</h1>
            <p className="muted">
              {p.briefing}에 첫 브리핑을 보내드릴게요.
              <br />
              하루 한도 {p.dailyLimit.toLocaleString()} USDC, 설정에서 언제든 바꿀 수 있어요.
            </p>
            <button className="btn-dark wide" autoFocus onClick={() => onDone(p)}>
              시작하기
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

function Welcome({ onEmail, onSocial }: { onEmail: () => void; onSocial: () => void }) {
  return (
    <div className="ob-welcome">
      <div className="ob-hero">
        <Character color="#f3ba2f" size={168} listening />
        <h1>Banns</h1>
        <p>먼저 알려주고, 실행 전엔 꼭 물어보는 AI 비서</p>
      </div>
      <div className="ob-actions">
        <button className="btn-outline wide" onClick={onSocial}>
          <span className="ob-social">G</span> Google로 계속하기
        </button>
        <button className="btn-outline wide" onClick={onSocial}>
          <span className="ob-social">A</span> Apple로 계속하기
        </button>
        <button className="btn-dark wide" onClick={onEmail}>
          이메일로 계속하기
        </button>
        <p className="ob-terms">
          계속하면 <u>이용약관</u>과 <u>개인정보 처리방침</u>에 동의하게 돼요.
        </p>
      </div>
    </div>
  );
}

function EmailStep({
  value,
  onChange,
  onNext,
  onBack,
}: {
  value: string;
  onChange: (v: string) => void;
  onNext: () => void;
  onBack: () => void;
}) {
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  const [touched, setTouched] = useState(false);
  return (
    <Ask title="이메일로 시작하기" sub="로그인 코드를 보내드릴게요. 비밀번호는 필요 없어요.">
      <form
        className="ob-form"
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (valid) onNext();
        }}
      >
        <label className="ob-label" htmlFor="ob-email">
          이메일
        </label>
        <input
          id="ob-email"
          className={`ob-input${touched && !valid ? " is-error" : ""}`}
          type="email"
          inputMode="email"
          autoComplete="email"
          autoFocus
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => setTouched(true)}
          placeholder="name@example.com"
        />
        {touched && !valid && <p className="ob-error">이메일 주소를 다시 확인해 주세요.</p>}
        <button className="btn-dark wide" disabled={!value}>
          코드 받기
        </button>
        <button type="button" className="btn-outline wide" onClick={onBack}>
          뒤로
        </button>
      </form>
    </Ask>
  );
}

function CodeStep({ email, onNext, onBack }: { email: string; onNext: () => void; onBack: () => void }) {
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [wait, setWait] = useState(30);
  const [checking, setChecking] = useState(false);
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    refs.current[0]?.focus();
  }, []);
  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const full = digits.every((d) => d);
  useEffect(() => {
    if (!full) return;
    setChecking(true);
    const t = window.setTimeout(onNext, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full]);

  const put = (i: number, raw: string) => {
    const nums = raw.replace(/\D/g, "");
    if (!nums) {
      setDigits((d) => d.map((x, j) => (j === i ? "" : x)));
      return;
    }
    setDigits((d) => {
      const next = [...d];
      for (let k = 0; k < nums.length && i + k < 6; k++) next[i + k] = nums[k];
      return next;
    });
    refs.current[Math.min(5, i + nums.length)]?.focus();
  };

  const box = (i: number) => (
    <input
      key={i}
      ref={(el) => {
        refs.current[i] = el;
      }}
      className="ob-digit"
      inputMode="numeric"
      autoComplete={i === 0 ? "one-time-code" : "off"}
      maxLength={6}
      value={digits[i]}
      aria-label={`${i + 1}번째 숫자`}
      onChange={(e) => put(i, e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Backspace" && !digits[i] && i > 0) refs.current[i - 1]?.focus();
      }}
      onFocus={(e) => e.target.select()}
    />
  );

  return (
    <Ask
      title="메일함을 확인해 주세요"
      sub={
        <>
          <b>{email}</b>로 6자리 코드를 보냈어요. 몇 분 안에 오지 않으면 스팸함도 확인해 주세요.
        </>
      }
    >
      <div className="ob-code">
        {[0, 1, 2].map(box)}
        <span className="ob-dash" aria-hidden="true" />
        {[3, 4, 5].map(box)}
      </div>
      <p className="ob-hint">데모에서는 아무 숫자 6자리나 넣으면 돼요.</p>
      <button className="btn-dark wide" disabled={!full || checking} onClick={onNext}>
        {checking ? "확인 중…" : "확인"}
      </button>
      <button className="btn-outline wide" disabled={wait > 0} onClick={() => setWait(30)}>
        {wait > 0 ? `${wait}초 후 다시 보내기` : "코드 다시 보내기"}
      </button>
      <button className="ob-link" onClick={onBack}>
        이메일 바꾸기
      </button>
    </Ask>
  );
}

function Ask({ title, sub, children }: { title: string; sub: ReactNode; children: ReactNode }) {
  return (
    <div className="ob-ask">
      <h1>{title}</h1>
      <p className="ob-sub">{sub}</p>
      {children}
    </div>
  );
}

function Choices({
  options,
  value,
  onPick,
}: {
  options: [string, string][];
  value: string;
  onPick: (v: string) => void;
}) {
  return (
    <div className="ob-choices" role="radiogroup">
      {options.map(([label, note]) => (
        <button
          key={label}
          role="radio"
          aria-checked={value === label}
          className={`ob-choice${value === label ? " is-on" : ""}`}
          onClick={() => onPick(label)}
        >
          <span>
            <b>{label}</b>
            <small>{note}</small>
          </span>
          <span className="ob-radio">{value === label && <IconArrowUp size={14} style={{ transform: "rotate(90deg)" }} />}</span>
        </button>
      ))}
    </div>
  );
}
