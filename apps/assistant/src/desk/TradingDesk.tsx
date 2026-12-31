import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Box,
  BriefcaseBusiness,
  CalendarDays,
  ChartCandlestick,
  ChevronRight,
  CircleUserRound,
  Ellipsis,
  Globe2,
  House,
  LayoutTemplate,
  ListChecks,
  MessageSquareText,
  Moon,
  PanelLeft,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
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

type Panel = "pool" | "vault" | "profile" | "edit" | "search" | "meeting" | "team" | "about";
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
function Face({ face, size = 32 }: { face: number; size?: number }) {
  return (
    <span
      className="ds-face"
      aria-hidden
      style={{
        width: size,
        height: size,
        backgroundPosition: (face % 5) * 25 + "% " + (face >= 5 ? 100 : 0) + "%",
      }}
    />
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
  const [focus, setFocus] = useState(0);
  const [nav, showNav] = useState(false);
  const [narrow, collapse] = useState(false);

  const [storageError, failed] = useState(false);
  const [who, pick] = useState(0);
  const [find, query] = useState("");
  const [topic, write] = useState("");
  const [attend, invite] = useState<number[]>([0, 1, 3]);
  const [attach, include] = useState(true);
  const [plan, propose] = useState<number>();
  const [clock, update] = useState(Date.now);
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
      to === "pool" ||
      to === "vault" ||
      to === "search" ||
      to === "team" ||
      to === "meeting" ||
      to === "about" ||
      to === "edit" ||
      to === "profile"
    ) {
      if (to === "search") query("");
      if (to === "team") propose(undefined);
      if (to === "meeting" && !e.line) include(false);
      setPanel(to);
    } else open(to);
  };
  const profile = (i: number) => {
    pick(i);
    jump("profile");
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
  useBack(nav, () => showNav(false));
  useEffect(() => {
    const timer = window.setInterval(() => update(Date.now()), 60000);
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
      window.clearInterval(timer);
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
  const titles: Record<Panel, string> = {
    pool: label.pool,
    vault: label.vault,
    search: t("검색", "Search"),
    meeting: t("팀 회의", "Team review"),
    profile: p.name,
    team: t("조직 템플릿", "Team templates"),
    edit: t("팀원 설정", "Edit teammate"),
    about: t("연결과 데이터", "Connections and data"),
  };
  const members = team.filter((_, i) => attend.includes(i));
  const review = members.map((a) => {
    if (!attach || !e.quote) return a.prompt;
    const average = number(e.quote.out / Number(e.size), 5);
    const baseline = number(estimate(e.pool, "1")!.impact, 6);
    switch (a.job) {
      case "pool":
        return t(
          `수량을 반영한 평균 비율은 WBNB당 ${average} USDT입니다. 풀의 현물 비율은 ${number(e.quote.spot, 5)}입니다.`,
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
    attach ? e.line : "",
    ...members.map((a) => a.name + " · " + a.role + " — " + a.prompt),
    t(
      "의견이 갈리는 지점과 생각을 바꿀 조건을 정리해 줘.",
      "Summarize disagreements and what would invalidate my thesis.",
    ),
  ]
    .filter(Boolean)
    .join("\n");
  const match = (x: string) => x.toLowerCase().includes(find.trim().toLowerCase());
  const results: [string, () => void][] = [
    ...actions.slice(1).map(([, name, run]): [string, () => void] => [name, run]),
    ...team.map((a, i): [string, () => void] => [a.name + " · " + a.role, () => profile(i)]),
    ...book.items.map((d): [string, () => void] => [
      d.thesis,
      () => (d.reviewed ? open("records") : log(d.thesis, d)),
    ]),
    ...recent.map((c): [string, () => void] => [tx(c.title), () => resume(c.id)]),
  ]
    .filter(([name]) => match(name))
    .slice(0, 18);
  const records = book.items.slice(0, 3);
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
    <div className="bnb" inert={!!book.seed} data-nav={nav} data-collapsed={narrow}>
      {nav && (
        <button
          className="ds-shade"
          aria-label={t("메뉴 닫기", "Dismiss menu")}
          onClick={() => showNav(false)}
        />
      )}
      <aside>
        <button className="ds-brand" onClick={actions[0][2]}>
          <i />
          Banns
        </button>
        <div className="ds-nav">
          <button className="ds-find" onClick={() => jump("search")}>
            <Search />
            {titles.search}
            <kbd>Ctrl K</kbd>
          </button>
          <nav>
            {actions.map(([Icon, name, run], i) => (
              <button key={name} onClick={run} aria-current={!i && !floor ? "page" : undefined}>
                <Icon />
                {name}
                {i === 3 && !!book.due.length && <b>{book.due.length}</b>}
              </button>
            ))}
          </nav>
          <div className="ds-teamhead">
            {t("AI 팀", "AI team")}　{team.length}/10
            <button disabled={team.length === 10} aria-label={t("팀원 채용", "Add teammate")} onClick={start}>
              <Plus />
            </button>
          </div>
          {team.map((a, i) => (
            <button
              key={i}
              className="ds-person"
              aria-pressed={floor ? i === active : undefined}
              onClick={() => {
                if (floor) {
                  setFocus(i);
                  showNav(false);
                } else profile(i);
              }}
            >
              <Face face={a.face} />
              <b>{a.name}</b>
              <small>{a.role}</small>
            </button>
          ))}
        </div>
        <footer>
          <button onClick={() => open("trade")}>
            <BriefcaseBusiness />
            {t("Aster 모의 거래", "Aster testnet")}
            <ArrowUpRight />
          </button>
          <button onClick={() => open("settings")}>
            <CircleUserRound />
            <span>
              {t("내 설정", "Settings")}
              <small>{remote ? t("서버 모드", "Server mode") : t("이 기기 저장", "On this device")}</small>
            </span>
            <Settings2 />
          </button>
        </footer>
      </aside>
      <main>
        <header className="ds-top">
          <div>
            <button
              aria-label={t("메뉴", "Menu")}
              onClick={() => (matchMedia("(max-width:860px)").matches ? showNav(!nav) : collapse(!narrow))}
            >
              <PanelLeft />
            </button>
            <i />
            <button className="ds-net" onClick={() => jump("about")}>
              <span />
              BNB Chain
            </button>
            <ChevronRight />
            <b>{floor ? officeTitle() : home()}</b>
          </div>
          <div>
            <button aria-label={t("English", "한국어")} onClick={() => setLang(lang === "ko" ? "en" : "ko")}>
              <Globe2 />
              {lang === "ko" ? "EN" : "한국어"}
            </button>
            <i />
            <button className="ds-mode" onClick={() => jump("about")}>
              <span />
              {mode}
            </button>
          </div>
        </header>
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

            {floor ? (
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
                      <small>{t("담당 업무", "Assigned tool")}</small>
                      <b>
                        {label[assignee.job]} <ArrowUpRight />
                      </b>
                    </button>
                  }
                >
                  <div className="ds-office-actions">
                    <button onClick={() => jump("pool")}>
                      <ChartCandlestick />
                      BSC <span>#{e.pool.block} · </span>
                      {e.error.pool
                        ? t("갱신 실패", "Read failed")
                        : e.readAt.pool
                          ? t("직접 조회", "RPC read")
                          : t("저장된 조회", "Saved read")}
                    </button>
                    <button onClick={() => jump("vault")}>
                      <ShieldCheck />
                      {label.vault}
                    </button>
                    <button
                      onClick={() => {
                        pick(active);
                        jump("edit");
                      }}
                    >
                      <Settings2 />
                      {titles.edit}
                    </button>
                  </div>
                </PixelOffice>
              </Suspense>
            ) : (
              <>
                <section className="ds-hero">
                  <div>
                    <CalendarDays />
                    {new Date(clock).toLocaleDateString(locale(), { dateStyle: "full" })}
                  </div>
                  <h1>{t("트레이딩 데스크", "Trading desk")}</h1>
                  <div>
                    <button className="ds-btn gold" onClick={() => jump("pool")}>
                      <ChartCandlestick />
                      {label.pool}
                    </button>
                    <button className="ds-btn" onClick={() => jump("meeting")}>
                      <UsersRound />
                      {titles.meeting}
                    </button>
                  </div>
                  <button
                    className="ds-floor"
                    onClick={() => {
                      setFloor(true);
                      document.querySelector(".ds-scroll")?.scrollTo(0, 0);
                    }}
                  >
                    <Box />
                    {officeTitle()}
                    <ArrowUpRight />
                  </button>
                  <button className="ds-more" onClick={() => jump("vault")}>
                    <ShieldCheck />
                    {label.vault}
                    <ArrowUpRight />
                  </button>
                </section>
                <div className="ds-heading">
                  <h2>
                    {t("AI 팀", "AI team")} <span>{team.length}</span>
                  </h2>
                  <button onClick={() => jump("team")}>
                    <LayoutTemplate />
                    {titles.team}
                  </button>
                  <i />
                  <button disabled={team.length >= 10} onClick={start}>
                    <Plus />
                    {t("팀원 추가", "Add member")}
                  </button>
                </div>
                <section className="ds-team">
                  {team.map((person, i) => (
                    <article key={i}>
                      <button
                        className="ds-dots"
                        aria-label={person.name + " " + titles.edit}
                        onClick={() => {
                          pick(i);
                          jump("edit");
                        }}
                      >
                        <Ellipsis />
                      </button>
                      <button className="ds-bio" onClick={() => profile(i)}>
                        <Face face={person.face} size={64} />
                        <b>{person.name}</b>
                        <small>{person.role}</small>
                      </button>
                      <div>
                        <button
                          onClick={() =>
                            chat(person.name + " · " + person.role + "\n" + person.prompt, [person])
                          }
                          aria-label={person.name + t(" 대화", " chat")}
                        >
                          <MessageSquareText />
                          {t("1:1 대화", "Chat")}
                        </button>
                        <button
                          title={label[person.job]}
                          aria-label={person.name + " " + label[person.job]}
                          onClick={() => jump(person.job)}
                        >
                          <ListChecks />
                        </button>
                      </div>
                    </article>
                  ))}
                </section>
                <div className="ds-heading">
                  <h2>{t("업무 보드", "Work board")}</h2>
                  <button onClick={() => open("records")}>
                    {label.records}
                    <ChevronRight />
                  </button>
                  <i />
                  <button onClick={() => log("")}>
                    <Plus />
                    {t("판단 기록", "Log decision")}
                  </button>
                </div>
                {book.error && (
                  <button onClick={() => void book.update()}>
                    {t("기록 다시 불러오기", "Reload decisions")}
                  </button>
                )}
                <section className="ds-board">
                  <div>
                    <span>{t("업무명", "Task")}</span>
                    <span>{t("담당자", "Owner")}</span>
                    <span>{t("상태", "Status")}</span>
                    <span>{t("출처 / 복기 시각", "Source / review time")}</span>
                  </div>
                  {rows.map((r, i) => {
                    const owner = team.find((a) => a.job === preset[r.owner].job);
                    return (
                      <button key={i} onClick={r.run}>
                        <span>
                          <r.icon />
                          {r.text}
                        </span>
                        <span>
                          {owner ? (
                            <>
                              <Face face={owner.face} size={26} />
                              {owner.name}
                            </>
                          ) : (
                            t("미지정", "Unassigned")
                          )}
                        </span>
                        <span>
                          <em data-active={r.active}>{r.state}</em>
                        </span>
                        <span>{r.detail}</span>
                        <ChevronRight />
                      </button>
                    );
                  })}
                </section>
              </>
            )}
          </div>
        </div>
      </main>
      {panel && (
        <Modal key={panel} title={titles[panel]} close={() => setPanel(undefined)}>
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
          {panel === "profile" && (
            <>
              <div className="ds-person">
                <Face face={p.face} size={68} />
                <h3>{p.role}</h3>
              </div>
              <p>{p.prompt}</p>
              <small>
                {t(
                  "대화 지침을 입력창에 준비합니다. 내용을 확인한 다음 직접 보내세요.",
                  "Review the role instructions in the composer before sending.",
                )}
              </small>
              <button className="ds-btn gold" onClick={() => jump(p.job)}>
                <ListChecks />
                {label[p.job]}
              </button>
              <div className="ds-actions">
                <button
                  className="ds-btn"
                  onClick={() => chat(p.name + " · " + p.role + "\n" + p.prompt, [p])}
                >
                  <MessageSquareText />
                  {t("대화", "Chat")}
                </button>
                <button className="ds-btn" onClick={() => jump("edit")}>
                  <Settings2 />
                  {titles.edit}
                </button>
              </div>
            </>
          )}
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
              <p>
                {t(
                  "참석자의 검토 지침과 근거를 모아 한 대화에서 다룰 안건을 만듭니다. 자동으로 전송하거나 주문하지 않습니다.",
                  "Combine role instructions and evidence in one conversation draft. Sending and trading are never automatic.",
                )}
              </p>
              {floor ? (
                <>
                  <small>
                    {t("이름을 눌러 참석자를 선택하세요", "Select participants by name")} · {members.length}/
                    {team.length}
                  </small>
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
                </>
              ) : (
                <div className="ds-chips">
                  {team.map((a, i) => (
                    <button key={i} aria-pressed={attend.includes(i)} onClick={() => toggleAttendee(i)}>
                      <Face face={a.face} size={23} />
                      {a.name}
                    </button>
                  ))}
                </div>
              )}
              <label>
                {t("검토할 가설", "Thesis to review")}
                <textarea
                  rows={3}
                  maxLength={180}
                  value={topic}
                  onChange={(ev) => write(ev.target.value)}
                  placeholder={t(
                    "수량을 늘리면 예상 비용이 어떻게 달라질까?",
                    "How would a larger size change the cost?",
                  )}
                />
              </label>
              <label className="ds-include">
                <input
                  type="checkbox"
                  disabled={!e.line}
                  checked={attach}
                  onChange={(ev) => include(ev.target.checked)}
                />
                {t("풀 조회 결과 포함", "Include pool evidence")}
              </label>
              {attach && <small>{e.line}</small>}
              {members.length > 0 && (
                <section className="ds-review">
                  <small>
                    {t("역할별 점검 · 계산과 설정 지침", "Role checks · Calculations and instructions")}
                  </small>
                  {members.map((member, i) => (
                    <div key={i}>
                      <Face face={member.face} />
                      <p>
                        <strong>
                          {member.name} · {member.role}
                        </strong>
                        {review[i]}
                      </p>
                    </div>
                  ))}
                </section>
              )}
              <small>
                {t(
                  "두 명 이상을 선택하세요. 체험 대화는 예시 답변을 제공합니다.",
                  "Choose at least two roles. Practice chat uses sample responses.",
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
              <div className="ds-actions">
                <button
                  className="ds-btn"
                  disabled={members.length < 2 || !topic.trim()}
                  onClick={() =>
                    log(
                      [topic, attach ? e.line : "", members.map((a) => a.name).join(", ")]
                        .filter(Boolean)
                        .join("\n"),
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
