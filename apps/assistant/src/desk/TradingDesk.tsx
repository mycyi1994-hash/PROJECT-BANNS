import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Box,
  BriefcaseBusiness,
  ArrowRight,
  ChartCandlestick,
  ChevronRight,
  House,
  LayoutTemplate,
  ListChecks,
  MessageSquareText,
  Moon,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { Rail, TopBar, PersonHeader, Roster } from "./floor/frame";
import { InTray } from "./floor/tray";
import { compareTopic } from "./impact";
import { ImpactCurve } from "./ImpactCurve";
import { NotebookText } from "lucide-react";
import { clearOfficeShortcut } from "./floor/entry";
import { estimate } from "./bsc";
import { useBack } from "../back";
import { locale, t, tx, setLang, useLang } from "../i18n";
import type { View } from "../app-context";
import type { Conversation } from "../model";
import type { Book, Decision } from "../DecisionReview";
import { remote } from "../night/client";
import { CREW_KEY, defaults, labels, tools, type Person, type Preferences } from "./crew";
import { PoolPanel, VaultPanel, useEvidence, number } from "./Evidence";

const PixelOffice = lazy(() =>
  import("./floor/office").then(({ PixelOffice }) => ({ default: PixelOffice })),
);
const PixelMeeting = lazy(() =>
  import("./floor/meeting").then(({ PixelMeeting }) => ({ default: PixelMeeting })),
);

type Panel = "directory" | "pool" | "vault" | "edit" | "search" | "meeting" | "team" | "about";
type Props = {
  open: (view: View) => void;
  settings: Preferences;
  save: (p: Preferences) => void;
  chat: (prompt: string, team: Person[]) => void;
  resume: (id: string) => void;
  book: Book;
  recent: Conversation[];
  canSave: boolean;
  ready: boolean;
};
const officeTitle = () => t("픽셀 오피스", "Pixel office");
const wardrobe = [
  "#af8aff",
  "#ff9670",
  "#50cabc",
  "#64bafa",
  "#ff88bc",
  "#f7c762",
  "#9caafc",
  "#88ce70",
  "#ef7358",
  "#d0cced",
];
const home = () => t("팀 홈", "Team home");
import { PortraitArt } from "./floor/portrait";
function Face({ face, size = 32 }: { face: number; size?: number }) {
  return (
    <span className="ds-face" aria-hidden style={{ width: size, height: size }}>
      <PortraitArt face={face} size={size} />
    </span>
  );
}
function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useBack(true, close);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="ds-modal">
        <header>
          <h2>{title}</h2>
          <button aria-label={t("닫기", "Close")} onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

function Edit({ p, onSave }: { p: Person; onSave: (p: Person) => void }) {
  const [form, set] = useState(p);
  return (
    <form
      onSubmit={(ev) => {
        ev.preventDefault();
        onSave({ ...form, name: form.name.trim(), role: form.role.trim(), prompt: form.prompt.trim() });
      }}
    >
      <div className="ds-faces">
        {defaults().map((person, i) => (
          <button
            type="button"
            key={i}
            aria-label={t("외형 ", "Portrait ") + (i + 1)}
            aria-pressed={form.face === i}
            onClick={() => set({ ...form, face: i })}
          >
            <Face face={person.face} size={44} />
          </button>
        ))}
      </div>
      <label>
        {t("이름", "Name")}
        <input
          required
          value={form.name}
          maxLength={20}
          onChange={(e) => set({ ...form, name: e.target.value })}
        />
      </label>
      <label>
        {t("역할", "Role")}
        <input
          required
          value={form.role}
          maxLength={30}
          onChange={(e) => set({ ...form, role: e.target.value })}
        />
      </label>
      <label>
        {t("담당 업무", "Assigned tool")}
        <select value={form.job} onChange={(e) => set({ ...form, job: e.target.value as Person["job"] })}>
          {tools.map((k) => (
            <option key={k} value={k}>
              {labels()[k]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("말투와 검토 지침", "Tone and review instructions")}
        <textarea
          rows={3}
          maxLength={300}
          required
          value={form.prompt}
          onChange={(e) => set({ ...form, prompt: e.target.value })}
        />
      </label>
      <small>
        {remote
          ? t("팀 설정은 이 세션에만 유지됩니다.", "Team settings last for this session.")
          : t(
              "이 브라우저에 저장합니다. 비밀 정보는 입력하지 마세요.",
              "Saved in this browser. Leave out secrets.",
            )}
      </small>
      <button
        className="ds-btn gold"
        disabled={!form.name.trim() || !form.role.trim() || !form.prompt.trim()}
      >
        {t("저장", "Save")}
      </button>
    </form>
  );
}
export function TradingDesk({ settings, save, open, chat, resume, book, recent, canSave, ready }: Props) {
  const lang = useLang();
  const [panel, setPanel] = useState<Panel>();
  const [floor, setFloor] = useState(() => new URLSearchParams(location.search).get("office") === "1");
  const [workspace, visit] = useState<number>();
  const personal = workspace !== undefined && workspace < settings.count;
  const [focus, setFocus] = useState(0);
  const [nav, showNav] = useState(false);

  const [storageError, failed] = useState(false);
  const [who, pick] = useState(0);
  const [find, query] = useState("");
  const [topic, write] = useState("");
  const [attend, invite] = useState<number[]>([0, 1, 3]);
  const [attach, include] = useState(true);
  const [plan, propose] = useState<number>();
  const [editingRoster, editRoster] = useState(false);
  const [picture, showPicture] = useState(false);
  const [recordTab, seeRecords] = useState(false);

  const e = useEvidence();
  const preset = defaults();
  const team = preset.slice(0, settings.count).map((p, i) => ({ ...p, ...settings.overrides[i] }));
  const p = team[who] ?? preset[who];
  const label = labels();
  const seats = settings.seats ?? preset.map((_, i) => i);
  const active = team[focus] ? focus : 0;
  const assignee = team[active];
  const occupants = team.map((a, i) => ({
    id: String(i),
    name: a.name,
    role: a.role,
    face: a.face,
    seat: seats[i],
    hair: a.face % 6,
    color: wardrobe[a.face],
  }));
  const toggleAttendee = (i: number) =>
    invite(attend.includes(i) ? attend.filter((j) => j !== i) : [...attend, i]);
  const mode = ready
    ? t("AI 연결", "AI connected")
    : remote
      ? t("연결 대기", "AI pending")
      : t("대화 체험", "Practice chat");
  const shortTime = (time: number) =>
    new Date(time).toLocaleString(locale(), {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  const jump = (to: View | Panel) => {
    showNav(false);
    if (
      to === "directory" ||
      to === "pool" ||
      to === "vault" ||
      to === "search" ||
      to === "team" ||
      to === "meeting" ||
      to === "about" ||
      to === "edit"
    ) {
      if (to === "search") query("");
      if (to === "meeting") {
        showPicture(false);
        editRoster(false);
        if (personal && workspace !== undefined && !attend.includes(workspace))
          invite([...attend, workspace]);
      }
      if (to === "team") propose(undefined);
      if (to === "meeting" && !e.line) include(false);
      setPanel(to);
    } else open(to);
  };
  const profile = (i: number) => {
    pick(i);
    visit(i);
    setPanel(undefined);
    showNav(false);
    document.querySelector(".ds-scroll")?.scrollTo(0, 0);
  };
  const start = () => {
    pick(team.length);
    jump("edit");
  };
  const configure = (next: Preferences) => {
    save(next);
    setPanel(undefined);
    if (!remote)
      try {
        localStorage.setItem(CREW_KEY, JSON.stringify(next));
        failed(false);
      } catch {
        failed(true);
      }
  };
  const log = (thesis: string, item?: Decision) => {
    setPanel(undefined);
    if (!canSave) return open("connect");
    book.edit({ thesis, item });
  };
  useEffect(clearOfficeShortcut, []);
  useBack(floor, () => setFloor(false));
  useBack(personal, () => visit(undefined));
  useBack(nav, () => showNav(false));
  useEffect(() => {
    function shortcuts(ev: KeyboardEvent) {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k" && !panel && !book.seed) {
        ev.preventDefault();
        showNav(false);
        query("");
        setPanel("search");
      }
      if (ev.key === "Escape") showNav(false);
    }
    window.addEventListener("keydown", shortcuts);
    return () => {
      window.removeEventListener("keydown", shortcuts);
    };
  }, [panel, book.seed]);
  const actions: [LucideIcon, string, () => void][] = [
    [
      House,
      home(),
      () => {
        setPanel(undefined);
        showNav(false);
        visit(undefined);
        setFloor(false);
        document.querySelector(".ds-scroll")?.scrollTo(0, 0);
      },
    ],
    [MessageSquareText, t("대화", "Talk"), () => open("chat")],
    [ChartCandlestick, label.pool, () => jump("pool")],
    [BookOpen, label.records, () => open("records")],
    [Moon, label.watch, () => open("watch")],
    [ShieldCheck, label.vault, () => jump("vault")],
    [Activity, label.overview, () => open("overview")],
  ];
  const enterOffice = () => {
    setPanel(undefined);
    showNav(false);
    visit(undefined);
    setFloor(true);
    document.querySelector(".ds-scroll")?.scrollTo(0, 0);
  };
  const titles: Record<Panel, string> = {
    directory: t("팀 관리", "Manage team"),
    pool: label.pool,
    vault: label.vault,
    search: t("검색", "Search"),
    meeting: t("팀 회의", "Team review"),

    team: t("조직 템플릿", "Team templates"),
    edit: t("팀원 설정", "Edit teammate"),
    about: t("연결과 데이터", "Connections and data"),
  };
  const self = team[workspace ?? 0] ?? team[0] ?? preset[0];
  const prompt = (a: Person) => a.name + " · " + a.role + "\n" + a.prompt;
  const one = (a: Person) => chat(prompt(a) + (a.job === "pool" && e.line ? "\n" + e.line : ""), [a]);
  const related = recent.filter((c) =>
    c.messages.some((m) => m.role === "user" && m.text.startsWith(self.name + " · " + self.role + "\n")),
  );
  const source = e.error.pool
    ? t("이전 조회 · 갱신 실패", "Refresh failed · prior read")
    : e.readAt.pool
      ? t("직접 조회", "RPC read")
      : t("저장된 조회", "Saved read");
  const blockTime = new Date(e.pool.at).toISOString().slice(5, 16).replace("T", " ") + " UTC";
  const members = team.filter((_, i) => attend.includes(i));
  const comparison = attach && e.quote ? compareTopic(e.pool, topic) : undefined;
  const pairText = comparison
    ? [comparison.a, comparison.b]
        .map((r) => r.size + " WBNB · " + number(r.impact, 6) + "% · " + number(r.avg, 5) + " USDT/WBNB")
        .join(" → ") +
      " · Δ " +
      (comparison.delta > 0 ? "+" : "") +
      number(comparison.delta, 6) +
      "%p"
    : "";
  const evidenceText = attach
    ? comparison
      ? [
          e.line.split(" · PancakeSwap")[0],
          "PancakeSwap V2 · " +
            t(
              "가격 영향 (수수료 제외) · 평균 단가 (수수료 0.25% 가정)",
              "Price impact excl. fee · average assuming 0.25%",
            ),
          pairText,
        ].join("\n")
      : e.line
    : "";

  const review = members.map((a) => {
    if (comparison) {
      const { avgChange, delta } = comparison;
      if (a.job === "pool")
        return t(
          "평균 매도 단가는 WBNB당 " +
            number(Math.abs(avgChange), 5) +
            " USDT " +
            (avgChange < 0 ? "낮아집니다." : "높아집니다."),
          "Average changes by " + number(avgChange, 5) + " USDT per WBNB.",
        );
      if (a.job === "rules")
        return t(
          "가격 영향이 약 " +
            number(Math.abs(delta), 4) +
            "%p " +
            (delta < 0 ? "줄어듭니다." : "커집니다.") +
            " 허용 범위를 정해 주세요.",
          "Impact changes by about " + number(delta, 4) + " percentage points. Set a limit for review.",
        );
      if (a.job === "vault")
        return t(
          "같은 블록의 풀 준비금으로 계산했습니다. 주문 전에는 다시 조회하세요.",
          "Both estimates use one block. Read the pool again before acting.",
        );
    }
    if (!attach || !e.quote) return a.prompt;
    const average = number(e.quote.out / Number(e.size), 5);
    const baseline = number(estimate(e.pool, "1")!.impact, 6);
    switch (a.job) {
      case "pool":
        return t(
          `예상 평균 단가는 ${average} USDT입니다. 거래 전 풀의 현물 단가는 ${number(e.quote.spot, 5)} USDT입니다.`,
          `Estimated average is ${average} USDT per WBNB against a pool spot ratio of ${number(e.quote.spot, 5)}.`,
        );
      case "rules":
        return t(
          `1 WBNB 기준 가격 영향은 ${baseline}%입니다. 선택 수량은 ${number(e.quote.impact, 6)}%입니다. 어떤 조건에서 다시 검토할까요?`,
          `Impact at 1 WBNB is ${baseline}%. At this size it is ${number(e.quote.impact, 6)}%. What would make you reconsider?`,
        );
      case "vault":
        return t(
          `BSC 56의 #${e.pool.block} 기준입니다. 지급 권한은 별도 테스트넷 97에서 확인합니다.`,
          `Based on BSC 56 at #${e.pool.block}. Payout permissions are checked separately on testnet 97.`,
        );
      case "watch":
        return t(
          "이 풀의 현물 가격만으로 선물 청산 거리를 판정할 수 없습니다.",
          "A spot pool cannot establish a futures liquidation distance.",
        );
      default:
        return a.prompt;
    }
  });
  const agenda = [
    t("주문 없이 다음 판단을 검토해 줘.", "Review the following decision without placing orders."),
    topic.trim(),
    evidenceText,
    ...members.map((a) => a.name + " · " + a.role + " — " + a.prompt),
    t(
      "의견이 갈리는 지점과 생각을 바꿀 조건을 정리해 줘.",
      "Summarize disagreements and what would invalidate my thesis.",
    ),
  ]
    .filter(Boolean)
    .join("\n");
  const match = (x: string) => x.toLowerCase().includes(find.trim().toLowerCase());
  const commands: [string, () => void][] = [
    [officeTitle(), enterOffice],
    [titles.directory, () => jump("directory")],
    [titles.meeting, () => jump("meeting")],
    ...actions.slice(1).map(([, name, run]): [string, () => void] => [name, run]),
    ...team.map((a, i): [string, () => void] => [a.name + " · " + a.role, () => profile(i)]),
    ...book.items.map((d): [string, () => void] => [
      d.thesis,
      () => (d.reviewed ? open("records") : log(d.thesis, d)),
    ]),
    ...recent.map((c): [string, () => void] => [tx(c.title), () => resume(c.id)]),
  ];
  const results = commands.filter(([name]) => match(name)).slice(0, 18);
  const records = [...book.items]
    .sort((a, b) => Number(!b.reviewed && b.due <= book.now) - Number(!a.reviewed && a.due <= book.now))
    .slice(0, recordTab ? 15 : 3);
  const rows: {
    text: string;
    icon: LucideIcon;
    owner: number;
    state: string;
    detail: string;
    run: () => void;
    active?: boolean;
  }[] = [
    ...records.map((d) => ({
      text: d.thesis,
      icon: BookOpen,
      owner: 4,
      state: d.reviewed
        ? t("복기 완료", "Reviewed")
        : d.due <= book.now
          ? t("복기 필요", "Review due")
          : t("복기 예정", "Scheduled"),
      detail: shortTime(d.reviewed || d.due),
      run: () => (d.reviewed ? open("records") : log(d.thesis, d)),
      active: !d.reviewed && d.due <= book.now,
    })),
    {
      text: t("WBNB / USDT 풀 유동성", "WBNB / USDT pool depth"),
      icon: ChartCandlestick,
      owner: 0,
      state: e.error.pool
        ? t("갱신 실패", "Refresh failed")
        : e.readAt.pool
          ? t("직접 조회", "RPC read")
          : t("저장된 조회", "Saved read"),
      detail: "BSC · " + e.pool.chain,
      run: () => jump("pool"),
      active: !e.error.pool && !!e.readAt.pool,
    },
    {
      text: t("금고 지급 권한 대조", "Vault permission checks"),
      icon: ShieldCheck,
      owner: 3,
      state: e.error.vault
        ? t("갱신 실패", "Refresh failed")
        : e.readAt.vault
          ? t("직접 조회", "RPC read")
          : t("저장된 조회", "Saved read"),
      detail: "Testnet · 97",
      run: () => jump("vault"),
      active: !e.error.vault && !!e.readAt.vault,
    },
    {
      text: t("청산 거리와 야간 알림", "Liquidation alerts"),
      icon: Moon,
      owner: 2,
      state: t("감시 설정", "Watch settings"),
      detail: remote ? "Binance" : t("모의 포지션", "Demo position"),
      run: () => open("watch"),
    },
  ];
  return (
    <div className="bnb ink" inert={!!book.seed} data-nav={nav}>
      {nav && (
        <button
          className="ds-shade"
          aria-label={t("메뉴 닫기", "Dismiss menu")}
          onClick={() => showNav(false)}
        />
      )}
      <Rail
        market
        english={lang === "en"}
        drawer={nav}
        close={() => showNav(false)}
        home={actions[0][2]}
        search={() => jump("search")}
        account={() => open("settings")}
        manage={() => jump("directory")}
        add={start}
        floor={floor && !personal}
        saved={remote ? t("서버 모드", "Server mode") : t("이 기기 저장", "On this device")}
        links={[
          { icon: House, title: home(), open: actions[0][2], current: !floor && !personal },
          { icon: Box, title: officeTitle(), open: enterOffice, current: floor && !personal },
          ...[3, 4, 1, 2, 5, 6].map((i) => ({
            icon: actions[i][0],
            title: actions[i][1],
            open: actions[i][2],
            count: i === 3 ? book.due.length : 0,
          })),
          {
            icon: BriefcaseBusiness,
            title: t("Aster 모의 거래", "Aster testnet"),
            open: () => open("trade"),
          },
        ]}
        team={team.map((a, i) => ({
          id: String(i),
          name: a.name,
          role: a.role,
          face: <Face face={a.face} size={34} />,
          active: personal ? workspace === i : floor && i === active,
          chat: () => one(a),
          select: () => {
            if (floor && !personal) {
              setFocus(i);
              showNav(false);
            } else profile(i);
          },
        }))}
        personal={personal}
        toggle={() => showNav(true)}
        tools={
          <TopBar
            market
            english={lang === "en"}
            workspace="BNB Chain"
            configure={() => jump("about")}
            mode={mode}
            onMode={() => jump("about")}
            live={ready}
            search={() => jump("search")}
            onLang={() => setLang(lang === "ko" ? "en" : "ko")}
          />
        }
      >
        <main inert={nav}>
          <div className="ds-scroll">
            <div className="ds-body">
              {storageError && (
                <p role="alert">
                  {t(
                    "이 브라우저에서 팀 설정을 저장할 수 없습니다.",
                    "Team settings could not be saved on this device.",
                  )}
                </p>
              )}

              {personal ? (
                <div className="studioProfile">
                  <section className="resume">
                    <PersonHeader
                      english={lang === "en"}
                      back={floor ? officeTitle() : home()}
                      onBack={() => visit(undefined)}
                      avatar={<Face face={self.face} size={78} />}
                      name={self.name}
                      role={self.role}
                      description={t("담당 도구", "Assigned tool") + " · " + label[self.job]}
                      edit={() => {
                        pick(workspace!);
                        jump("edit");
                      }}
                      actions={
                        <>
                          <button className="studioMain" onClick={() => one(self)}>
                            <MessageSquareText />
                            {t("1:1 대화", "Chat")}
                          </button>
                          <button className="studioSoft" onClick={() => jump("meeting")}>
                            <UsersRound />
                            {titles.meeting}
                          </button>
                        </>
                      }
                    />
                    <details className="ink-bio">
                      <summary>
                        <NotebookText />
                        {t("검토 지침과 역할", "Role and instructions")}
                        <span>{mode}</span>
                        <ChevronRight />
                      </summary>
                      <div className="bioLines">
                        <p>{self.prompt}</p>
                        <button
                          className="ink-link"
                          onClick={() => {
                            pick(workspace!);
                            jump("edit");
                          }}
                        >
                          <Settings2 />
                          {titles.edit}
                        </button>
                      </div>
                    </details>
                  </section>
                  <section className="folio">
                    <article className="leadReport reviewDesk">
                      <div className="reportLabel">
                        <span>
                          {self.role}　/　{t("담당 업무", "Assignment")}
                        </span>
                        {self.job === "pool" && (
                          <time>
                            {source} · {blockTime}
                          </time>
                        )}
                      </div>
                      <h2>{self.job === "pool" ? "WBNB / USDT" : label[self.job]}</h2>
                      <p>{self.prompt}</p>
                      {self.job === "pool" && (
                        <div className="personalBook">
                          <div>
                            <label>
                              {t("매도 수량", "Sell size")} · WBNB
                              <input
                                inputMode="decimal"
                                aria-label={t("매도 수량", "Sell size")}
                                value={e.size}
                                onChange={(ev) => e.amount(ev.target.value)}
                                maxLength={16}
                              />
                            </label>
                            <small>{t("예상 수령액", "Estimated output")} · USDT</small>
                            <b>{e.quote ? number(e.quote.out, e.quote.out < 0.01 ? 8 : 4) : "—"}</b>
                            <small>
                              {e.quote
                                ? t("가격 영향", "Impact") + " " + number(e.quote.impact, 6) + "%"
                                : t("유효한 수량을 입력하세요.", "Enter a valid size.")}
                            </small>
                          </div>
                          <ImpactCurve e={e} />
                        </div>
                      )}
                      {self.job === "pool" && (
                        <p className="marketProof">
                          PancakeSwap V2 · BSC #{e.pool.block} ·{" "}
                          {t("수령액은 수수료 0.25% 가정", "0.25% output fee assumed")}
                        </p>
                      )}
                      <button className="fineLink" onClick={() => jump(self.job)}>
                        {self.job === "pool"
                          ? t("단가와 산출 근거 보기", "Prices and sources")
                          : label[self.job]}{" "}
                        <ArrowRight />
                      </button>
                    </article>
                    <div className="personalHistory">
                      <h3>{t("함께 검토한 기록", "Shared reviews")}</h3>
                      {related.map((c) => (
                        <button key={c.id} onClick={() => resume(c.id)}>
                          {tx(c.title)} <ChevronRight />
                        </button>
                      ))}
                      {book.items
                        .filter((d) => d.thesis.split("\n").at(-1)?.split(", ").includes(self.name))
                        .map((d) => (
                          <button
                            key={d.thesis + d.due}
                            onClick={() => (d.reviewed ? open("records") : log(d.thesis, d))}
                          >
                            {d.thesis.split("\n")[0]} <ChevronRight />
                          </button>
                        ))}
                      {!related.length &&
                        !book.items.some((d) =>
                          d.thesis.split("\n").at(-1)?.split(", ").includes(self.name),
                        ) && (
                          <p>
                            {t(
                              "이 역할로 시작한 대화와 저장한 회의 기록이 없습니다.",
                              "No saved conversations or decisions for this role yet.",
                            )}
                          </p>
                        )}
                    </div>
                    <button className="fineLink" onClick={() => one(self)}>
                      {self.job === "pool" && e.line
                        ? t(
                            e.size + " WBNB 조회를 담아 대화 초안 열기",
                            "Draft with " + e.size + " WBNB read",
                          )
                        : t("검토 지침으로 대화 시작", "Draft with these instructions")}
                      <ArrowRight />
                    </button>
                  </section>
                </div>
              ) : floor ? (
                <Suspense fallback={<p role="status">{officeTitle()}…</p>}>
                  <PixelOffice
                    team={occupants}
                    selected={String(active)}
                    onSelect={(id) => setFocus(Number(id))}
                    onMove={(a, b) =>
                      configure({ ...settings, seats: seats.map((n) => (n === a ? b : n === b ? a : n)) })
                    }
                    onHome={actions[0][2]}
                    onAdd={start}
                    onMeeting={() => jump("meeting")}
                    onChat={() =>
                      chat(assignee.name + " · " + assignee.role + "\n" + assignee.prompt, [assignee])
                    }
                    onProfile={() => profile(active)}
                    context={assignee.prompt}
                    renderFace={(a, size) => <Face face={a.face} size={size} />}
                    market
                    english={lang === "en"}
                    paused={!!panel || !!book.seed || nav}
                    light={settings.light ?? 0}
                    onLight={(light) => configure({ ...settings, light })}
                    quiet={!!settings.quiet}
                    onQuiet={(quiet) => configure({ ...settings, quiet })}
                    assignment={
                      <button onClick={() => jump(assignee.job)}>
                        <small>
                          {assignee.job === "pool"
                            ? "BSC · " +
                              (e.error.pool
                                ? t("갱신 실패", "Read failed")
                                : e.readAt.pool
                                  ? t("직접 조회", "RPC read")
                                  : t("저장된 조회", "Saved read"))
                            : t("담당 업무", "Assigned tool")}
                        </small>
                        <b>
                          {label[assignee.job]} <ArrowUpRight />
                        </b>
                      </button>
                    }
                  >
                    {assignee.job === "pool" && (
                      <label className="seatSize">
                        {t("회의에 첨부할 수량", "Review size")} · WBNB
                        <select
                          aria-label={t("검토 수량", "Size for review")}
                          value={e.size}
                          onChange={(ev) => e.amount(ev.target.value)}
                        >
                          {Array.from(new Set(["0.1", "1", "10", "100", e.size])).map((q) => (
                            <option key={q} value={q}>
                              {q}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <button
                      className="studioMain pf-openTool"
                      onClick={() => {
                        if (!attend.includes(active)) invite([...attend, active]);
                        if (assignee.job === "pool" && e.line) include(true);
                        jump("meeting");
                      }}
                    >
                      <UsersRound />
                      {t(
                        assignee.name +
                          ((assignee.name.charCodeAt(assignee.name.length - 1) - 44032) % 28 ? "과" : "와") +
                          " 검토하기",
                        "Review with " + assignee.name,
                      )}
                    </button>
                  </PixelOffice>
                  <section className="floorMarket">
                    <h2>
                      {t("풀 유동성", "Pool depth")}{" "}
                      <small>
                        WBNB / USDT · {source} · #{e.pool.block}
                      </small>
                    </h2>
                    <div>
                      {["0.1", "1", "10", "100"].map((size) => {
                        const sample = estimate(e.pool, size)!;
                        return (
                          <button
                            key={size}
                            aria-current={Number(e.size) === Number(size) ? "true" : undefined}
                            onClick={() => {
                              e.amount(size);
                              jump("pool");
                            }}
                            aria-label={size + " WBNB " + t("분석", "analysis")}
                          >
                            <span>
                              {size} WBNB
                              <ArrowUpRight />
                            </span>
                            <b>
                              {sample.out.toLocaleString(locale(), {
                                minimumFractionDigits: 4,
                                maximumFractionDigits: 4,
                              })}{" "}
                              <small>USDT</small>
                            </b>
                            <small>
                              {t("가격 영향", "Impact")} {number(sample.impact, 6)}%
                            </small>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                </Suspense>
              ) : (
                <div className="newsGrid">
                  <div className="columnMain">
                    <div className="ink-mast studioTitle">
                      <div>
                        <h1>{t("트레이딩 데스크", "Trading desk")}</h1>
                        <p>
                          {t("BNB 스마트 체인", "BNB Smart Chain")}{"　/　"}
                          {t("매도 시뮬레이션", "Sell simulation")}
                        </p>
                      </div>
                      <InTray market />
                    </div>
                    <section className="ink-brief ink-market">
                      <div className="instrumentLine">
                        <b>WBNB / USDT</b>
                        <span>PancakeSwap V2</span>
                        <span>#{e.pool.block}</span>
                      </div>
                      <div className="priceGrid">
                        <div className="ink-quote">
                          <label>
                            <small>{t("매도 가정", "Sell estimate")}</small>
                            <span>
                              <input
                                aria-label={t("매도 수량", "Sell size")}
                                aria-invalid={!e.quote}
                                inputMode="decimal"
                                maxLength={16}
                                value={e.size}
                                onChange={(ev) => e.amount(ev.target.value)}
                                onKeyDown={(ev) => {
                                  if (ev.key === "Enter" && e.quote) jump("pool");
                                }}
                              />
                              <b>WBNB</b>
                            </span>
                          </label>
                          <div aria-live="polite" className="quoteValue">
                            <small>{t("예상 수령액", "Estimated output")}</small>
                            <span>
                              {e.quote ? number(e.quote.out, e.quote.out < 0.001 ? 8 : 4) : "—"} <b>USDT</b>
                            </span>
                          </div>
                        </div>
                        <ImpactCurve e={e} />
                      </div>
                      <div className="feeStrip">
                        {e.quote && (
                          <b>
                            {t("가격 영향", "Impact")} {number(e.quote.impact, 6)}%
                          </b>
                        )}{" "}
                        <span>
                          {t(
                            "수령액은 수수료 0.25% 가정 · 가격 영향은 수수료 제외",
                            "Output assumes 0.25% fee · Impact excludes fee",
                          )}
                        </span>
                      </div>
                      {!e.quote && (
                        <small role="alert">
                          {t(
                            "0보다 큰 수량을 입력하세요. 정수 7자리, 소수 8자리까지 가능합니다.",
                            "Use a positive amount with up to 7 whole digits and 8 decimals.",
                          )}
                        </small>
                      )}
                      <div className="ink-options">
                        <span className="ink-origin" role="status">
                          {e.error.pool
                            ? t("이전 조회 · 갱신 실패", "Refresh failed · prior read")
                            : e.readAt.pool
                              ? t("직접 조회", "RPC read")
                              : t("저장된 조회", "Saved read")}
                          <time
                            dateTime={new Date(e.pool.at).toISOString()}
                            title={new Date(e.pool.at).toISOString()}
                          >
                            {blockTime}
                          </time>
                        </span>
                        <button className="ink-secondary" onClick={() => jump("meeting")}>
                          <UsersRound />
                          {titles.meeting}
                        </button>
                        <button className="ink-cta" onClick={() => jump("pool")}>
                          {t("가격 영향 비교", "Compare impact")}
                          <ArrowUpRight />
                        </button>
                      </div>
                    </section>
                    <div className="ink-work ink-view">
                      <div className="ink-tabs">
                        <button
                          aria-label={t("전체", "All")}
                          aria-pressed={!recordTab}
                          onClick={() => seeRecords(false)}
                        >
                          {records.length ? t("전체", "All") : t("검토 도구", "Review tools")}
                        </button>
                        <button aria-pressed={recordTab} onClick={() => seeRecords(true)}>
                          {t("판단 기록", "Decisions")}
                          {book.due.length > 0 && <b>{book.due.length}</b>}
                        </button>
                      </div>
                      <button className="ink-link" onClick={() => log("")}>
                        <Plus />
                        {t("새 기록", "Log decision")}
                      </button>
                    </div>
                    {book.error && (
                      <button onClick={() => void book.update()}>
                        {t("기록 다시 불러오기", "Reload decisions")}
                      </button>
                    )}
                    <section className="ds-board">
                      {recordTab && !records.length && (
                        <p className="ink-empty">
                          {t("저장한 판단이 여기에 표시됩니다.", "Saved decisions will appear here.")}
                        </p>
                      )}
                      {(recordTab ? rows.slice(0, records.length) : rows).map((r, i) => {
                        const owner = team.find((a) => a.job === preset[r.owner].job);
                        return (
                          <button key={i} onClick={r.run}>
                            <span title={r.text}>
                              <r.icon />
                              {r.text}
                            </span>
                            <span>{owner ? <>{owner.name}</> : t("미지정", "Unassigned")}</span>
                            <span>
                              <em data-active={r.active}>{r.state}</em>
                            </span>
                            <span>{r.detail}</span>
                            <ChevronRight />
                          </button>
                        );
                      })}
                    </section>
                  </div>
                  <Roster />
                </div>
              )}
            </div>
          </div>
        </main>
      </Rail>
      {panel && (
        <Modal key={panel} title={titles[panel]} close={() => setPanel(undefined)}>
          {panel === "directory" && (
            <div className="directory">
              <div className="ds-actions">
                <button className="ds-btn" onClick={() => jump("team")}>
                  <LayoutTemplate />
                  {titles.team}
                </button>
                <button className="ds-btn gold" disabled={team.length >= 10} onClick={start}>
                  <Plus />
                  {t("팀원 추가", "Add member")}
                </button>
              </div>
              {team.map((a, i) => (
                <article key={i}>
                  <button className="rowName" onClick={() => profile(i)}>
                    <Face face={a.face} />
                    <b>{a.name}</b>
                    <small>{a.role}</small>
                  </button>
                  <button
                    onClick={() => chat(a.name + " · " + a.role + "\n" + a.prompt, [a])}
                    aria-label={a.name + t(" 대화", " chat")}
                    title={t("대화", "Chat")}
                  >
                    <MessageSquareText />
                  </button>
                  <button
                    onClick={() => jump(a.job)}
                    aria-label={a.name + " " + label[a.job]}
                    title={label[a.job]}
                  >
                    <ListChecks />
                  </button>
                  <button
                    onClick={() => {
                      pick(i);
                      jump("edit");
                    }}
                    aria-label={a.name + " " + titles.edit}
                    title={titles.edit}
                  >
                    <Settings2 />
                  </button>
                </article>
              ))}
            </div>
          )}
          {panel === "pool" && (
            <PoolPanel
              e={e}
              meet={() => {
                include(true);
                jump("meeting");
              }}
              log={() => log(e.line)}
            />
          )}
          {panel === "vault" && <VaultPanel e={e} lab={() => open("lab")} />}
          {panel === "edit" && (
            <Edit
              p={p}
              onSave={(next) =>
                configure({
                  ...settings,
                  count: Math.max(settings.count, who + 1),
                  overrides: { ...settings.overrides, [who]: next },
                })
              }
            />
          )}
          {panel === "team" && (
            <>
              <p>
                {t(
                  "기본 구성으로 바꾸면 맞춤 팀원 설정이 초기화됩니다. 판단과 대화 기록은 유지됩니다.",
                  "Applying a template resets custom team settings. Decisions and chats stay intact.",
                )}
              </p>
              {[3, 5, 10].map((n, i) => (
                <button key={n} className="ds-receipt" aria-pressed={plan === n} onClick={() => propose(n)}>
                  <LayoutTemplate />
                  {
                    [
                      t("시장·리스크·감시", "Market, risk and watch"),
                      t("기본 데스크", "Core desk"),
                      t("전체 데스크", "Full desk"),
                    ][i]
                  }{" "}
                  · {n}
                </button>
              ))}
              <button
                disabled={!plan}
                className="ds-btn gold"
                onClick={() => {
                  if (plan) {
                    invite(plan === 3 ? [0, 1, 2] : [0, 1, 3]);
                    setFocus(0);
                    configure({ ...settings, count: plan, overrides: {}, seats: undefined });
                  }
                }}
              >
                {t("템플릿 적용", "Apply template")}
              </button>
            </>
          )}
          {panel === "search" && (
            <>
              <input
                type="search"
                autoFocus
                aria-label={titles.search}
                placeholder={t("팀원, 도구, 판단, 대화", "Team, tools, decisions, chats")}
                value={find}
                onChange={(ev) => query(ev.target.value)}
              />
              {results.length ? (
                results.map(([name, run], i) => (
                  <button className="ds-result" key={i} onClick={run}>
                    {name}
                    <ChevronRight />
                  </button>
                ))
              ) : (
                <p>{t("검색 결과가 없습니다.", "No results.")}</p>
              )}
            </>
          )}
          {panel === "meeting" && (
            <>
              <label>
                {t("회의 안건", "Thesis to review")}
                <textarea
                  rows={2}
                  maxLength={180}
                  value={topic}
                  onChange={(ev) => write(ev.target.value)}
                  placeholder={t(
                    "수량을 늘리면 예상 비용이 어떻게 달라질까?",
                    "How would a larger size change the cost?",
                  )}
                />
              </label>

              <div className="ink-participants">
                <b>
                  {t("참석자", "Participants")} · {members.length}/{team.length}
                </b>
                <button
                  aria-pressed={picture}
                  onClick={() => {
                    showPicture(!picture);
                    editRoster(false);
                  }}
                >
                  <Box />
                  {picture ? t("목록 보기", "List view") : t("픽셀 보기", "Pixel view")}
                </button>
                {!picture && (
                  <button
                    className="rosterEdit"
                    aria-expanded={editingRoster}
                    onClick={() => editRoster(!editingRoster)}
                  >
                    {editingRoster ? t("완료", "Done") : t("참석자 변경", "Edit attendees")}
                  </button>
                )}
              </div>
              {picture ? (
                <Suspense fallback={<p role="status">{officeTitle()}…</p>}>
                  <PixelMeeting
                    market
                    english={lang === "en"}
                    team={occupants}
                    light={settings.light ?? 0}
                    selected={attend.map(String)}
                    onPick={(id) => toggleAttendee(Number(id))}
                  />
                </Suspense>
              ) : (
                <div className="ds-chips" hidden={!editingRoster}>
                  {team.map((a, i) => (
                    <button key={i} aria-pressed={attend.includes(i)} onClick={() => toggleAttendee(i)}>
                      <Face face={a.face} size={23} />
                      {a.name}
                    </button>
                  ))}
                </div>
              )}
              {members.length < 2 && (
                <small role="alert">
                  {t("참석자를 두 명 이상 선택하세요.", "Choose at least two participants.")}
                </small>
              )}
              <div className="evidenceSwitch">
                <label className="ds-include">
                  <input
                    type="checkbox"
                    disabled={!e.line}
                    checked={attach}
                    onChange={(ev) => include(ev.target.checked)}
                  />
                  {t("풀 조회 결과 포함", "Include pool evidence")}
                </label>
                {comparison && (
                  <div className="readingPair">
                    <header>
                      <span>WBNB</span>
                      <span>{t("평균 단가", "Avg price")} · USDT</span>
                      <span>{t("가격 영향", "Price impact")}</span>
                    </header>
                    {[comparison.a, comparison.b].map((r) => (
                      <div key={r.size}>
                        <b>{r.size}</b>
                        <span>{number(r.avg, 5)}</span>
                        <b>{number(r.impact, 6)}%</b>
                      </div>
                    ))}
                    <small>
                      {t(
                        "평균 단가는 수수료 0.25% 가정 · 영향은 수수료 제외",
                        "Avg assumes 0.25% fee · Impact excludes fees",
                      )}
                    </small>
                  </div>
                )}
                {attach && e.line && (
                  <details className="ink-source">
                    <summary>
                      {e.error.pool
                        ? t("이전 기록 · 갱신 실패", "Prior read · refresh failed")
                        : e.readAt.pool
                          ? t("직접 조회", "RPC read")
                          : t("저장된 조회", "Saved read")}{" "}
                      ·{" "}
                      {comparison
                        ? "BSC #" + e.pool.block + " · " + blockTime
                        : e.size +
                          " WBNB · " +
                          t("가격 영향", "Impact") +
                          " " +
                          number(e.quote!.impact, 6) +
                          "%"}
                    </summary>
                    <small>{evidenceText}</small>
                  </details>
                )}
              </div>
              {!!members.length && !picture && !editingRoster && (
                <section className="ds-review reviewOutline">
                  <small>
                    {t("역할별 검토 · 계산과 설정 지침", "Role checks · Calculations and instructions")}
                  </small>
                  {members.map((member, i) => (
                    <div key={i}>
                      <Face face={member.face} size={32} />
                      <p>
                        <strong>
                          {member.name} <span>{member.role}</span>
                        </strong>
                        {review[i]}
                      </p>
                    </div>
                  ))}
                </section>
              )}
              <small>
                {t(
                  "초안은 직접 전송합니다. 주문은 실행되지 않습니다.",
                  "Review the draft before sending. No orders are placed.",
                )}
              </small>
              {agenda.length > 2000 && (
                <p role="alert">
                  {t(
                    "대화 초안이 2,000자를 넘었습니다. 지침이나 참석자를 줄여 주세요.",
                    "Draft exceeds 2,000 characters. Shorten the instructions or select fewer participants.",
                  )}
                </p>
              )}
              <div className="ds-actions ink-fixed">
                <button
                  className="ds-btn"
                  disabled={members.length < 2 || !topic.trim()}
                  onClick={() =>
                    log(
                      [topic, evidenceText, members.map((a) => a.name).join(", ")].filter(Boolean).join("\n"),
                    )
                  }
                >
                  {t("판단 기록", "Log decision")}
                </button>
                <button
                  className="ds-btn gold"
                  disabled={members.length < 2 || !topic.trim() || agenda.length > 2000}
                  onClick={() => chat(agenda, members)}
                >
                  {t("대화 초안 열기", "Open draft")}
                </button>
              </div>
            </>
          )}
          {panel === "about" && (
            <>
              <h3>{t("왜 BNB Chain인가요?", "Why BNB Chain?")}</h3>
              <p>
                {t(
                  "PancakeSwap에서 거래할 때는 이 체인의 실제 준비금이 가격을 결정합니다. BSC 금고는 허용된 지급처와 실행 한도를 계약에서 검사합니다. 판단은 기록하고 실행 권한은 따로 검증할 수 있습니다.",
                  "On PancakeSwap, the reserves on this chain determine the swap price. The BSC vault checks payees and limits in its contract. Record the thesis and verify execution permissions separately.",
                )}
              </p>
              <button className="ds-btn gold" onClick={() => jump("pool")}>
                BSC 56 · {label.pool}
              </button>
              <button className="ds-btn" onClick={() => jump("vault")}>
                BSC 97 · {label.vault}
              </button>
              <p>
                {mode} ·{" "}
                {t(
                  "팀원은 한 어시스턴트의 검토 역할입니다. 공개 페이지는 예시 답변을 제공합니다. 공개 RPC 조회에는 지갑이나 거래소 키가 필요 없습니다. Aster 모의 주문은 별도 테스트넷을 사용합니다.",
                  "The team represents roles for one assistant. Public chat uses sample replies. Public RPC reads need no wallet or exchange keys. Aster practice orders use a separate testnet.",
                )}
              </p>
              <button className="ds-btn" onClick={() => open("settings")}>
                {t("설정", "Settings")}
              </button>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
