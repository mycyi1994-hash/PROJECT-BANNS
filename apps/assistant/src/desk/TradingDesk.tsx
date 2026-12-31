import { CommandList, MatchText } from "./commandList";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  ChevronDown,
  ArrowUpRight,
  BookOpen,
  BriefcaseBusiness,
  ArrowRight,
  ChartCandlestick,
  ChevronRight,
  House,
  LayoutTemplate,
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
import { RoleBrief, type Brief } from "./RoleBrief";
import { WorkspaceShell } from "./workspaceShell";
import { type ReviewSource, sellSizes, isBuyRequest } from "../reviewQuote";
import { RequestBox } from "./requestBox";
import { DotFace } from "./dotFaces";

import { Box, Video, Network } from "lucide-react";

import { compareTopic } from "./impact";
import { ImpactCurve } from "./ImpactCurve";
import { clearOfficeShortcut } from "./floor/entry";
import { estimate } from "./bsc";
import { useBack } from "../back";
import { locale, t, tx, setLang, useLang } from "../i18n";
import type { View } from "../app-context";
import type { Conversation } from "../model";
import type { Book, Decision } from "../DecisionReview";
import { remote } from "../night/client";
import { CREW_KEY, defaults, labels, tools, type Person, type Preferences } from "./crew";
import { PoolPanel, VaultPanel, RefreshRead, signed, useEvidence, number } from "./Evidence";

const loadOffice = () => import("./floor/office");
const PixelOffice = lazy(() => loadOffice().then(({ PixelOffice }) => ({ default: PixelOffice })));
const PixelMeeting = lazy(() =>
  import("./floor/meeting").then(({ PixelMeeting }) => ({ default: PixelMeeting })),
);

type Panel = "directory" | "pool" | "vault" | "edit" | "search" | "meeting" | "team" | "about";
// Keep the draft in the signed-in app instance, including when navigation
// unmounts this screen. No request text is written to browser storage.
export function useDeskDraft() {
  const [text, write] = useState("");
  const [recipient, select] = useState("0");
  const [source, attach] = useState<boolean>();
  const [briefs, setBriefs] = useState<Record<number, Brief>>({});
  return { text, write, recipient, select, source, attach, briefs, setBriefs };
}

type Props = {
  draft: ReturnType<typeof useDeskDraft>;
  open: (view: View) => void;
  settings: Preferences;
  save: (p: Preferences) => void;
  chat: (prompt: string, team: Person[], sendNow?: boolean, source?: ReviewSource) => void;
  directChat: boolean;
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
    <span className="ds-face" aria-hidden style={{ width: size, height: size }}>
      <DotFace face={face} />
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
        <select
          value={form.job}
          onChange={(e) => set({ ...form, job: e.target.value as Person["job"] })}
        >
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
export function TradingDesk({
  draft,
  settings,
  save,
  open,
  chat,
  directChat,
  resume,
  book,
  recent,
  canSave,
  ready,
}: Props) {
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
  const [board, showBoard] = useState<"all" | "decisions" | "due">("all");
  const {
    text: homeDraft,
    write: compose,
    recipient,
    select: setRecipient,
    source: withSource,
    attach: setSource,
    briefs,
    setBriefs,
  } = draft;
  const [showPrices, prices] = useState(false);
  const [showOutline, setShowOutline] = useState(true);
  const suggested = useRef("");

  const e = useEvidence();
  const preset = defaults();
  const team = preset.slice(0, settings.count).map((p, i) => ({ ...p, ...settings.overrides[i] }));
  const reviewerIndex = team[Number(recipient)] ? Number(recipient) : 0;
  const reviewer = team[reviewerIndex];
  const linking = withSource ?? reviewer.job === "pool";
  const homeSize = sellSizes(homeDraft)[0] ?? e.size;
  const homeLine = e.lineFor(homeSize);
  const withData = linking && !!homeLine && !isBuyRequest(homeDraft);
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
      if (to === "search" || to === "directory") query("");
      if (to === "meeting") {
        setShowOutline(true);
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
  const chooseRecipient = (id: string) => {
    if (id !== recipient) {
      setRecipient(id);
      setSource(undefined);
    }
  };
  const one = (index: number) => {
    actions[0][2]();
    chooseRecipient(String(index));
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>(".requestBox textarea")?.focus(),
    );
  };
  const related = recent.filter((c) =>
    c.messages.some((m) => m.role === "user" && m.text.startsWith(self.name + " · " + self.role + "\n")),
  );
  const source = e.error.pool
    ? t("이전 조회 · 갱신 실패", "Refresh failed · prior read")
    : e.readAt.pool
      ? t("직접 조회", "RPC read")
      : t("저장된 조회", "Saved read");
  const brief = briefs[workspace ?? 0] ?? { text: "", withPool: self.job === "pool" };
  const shared = [
    ...related.map((c) => ({
      key: "c" + c.id,
      at: c.at,
      name: tx(c.title),
      kind: t("대화", "Chat"),
      open: () => resume(c.id),
    })),
    ...book.items
      .filter((d) => d.thesis.split("\n").at(-1)?.split(", ").includes(self.name))
      .map((d) => ({
        key: "d" + d.id,
        at: d.reviewed ?? d.created,
        name: d.thesis.split("\n")[0],
        kind: t("회의", "Review"),
        open: () => (d.reviewed ? open("records") : log(d.thesis, d)),
      })),
  ].sort((a, b) => b.at - a.at);
  const drawdown = e.quote && e.quote.spot * Number(e.size) - e.quote.out;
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
      const { delta } = comparison;
      if (a.job === "pool")
        return t(
          `예상 수령액은 ${number(comparison.a.out, 4)} → ${number(comparison.b.out, 4)} USDT입니다.`,
          `Estimated outputs are ${number(comparison.a.out, 4)} and ${number(comparison.b.out, 4)} USDT.`,
        );
      if (a.job === "rules")
        return t(
          `${(delta > 0 ? comparison.b : comparison.a).size} WBNB의 가격 영향이 허용 범위인지 확인하세요.`,
          `Impact is greater at ${(delta > 0 ? comparison.b : comparison.a).size} WBNB. Set a limit for review.`,
        );
      if (a.job === "vault")
        return t(
          "같은 블록 기준입니다. 주문 전 다시 조회하세요.",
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
  type Command = [string, () => void, string?];
  const commands: Command[] = [
    [officeTitle(), enterOffice],
    [home(), actions[0][2]],
    [t("새 기록", "Log decision"), () => log("")],
    [titles.directory, () => jump("directory")],
    [titles.meeting, () => jump("meeting")],
    [t("설정", "Settings"), () => jump("settings")],
    ...actions.slice(1).map(([, name, run]): [string, () => void] => [name, run]),
    ...team.map((a, i): Command => [a.name + " · " + a.role, () => profile(i), t("팀원", "Team")]),
    ...book.items.map((d): Command => [
      d.thesis,
      () => (d.reviewed ? open("records") : log(d.thesis, d)),
      t("판단 기록", "Decisions"),
    ]),
    ...recent.map((c): Command => [tx(c.title), () => resume(c.id), t("대화", "Chats")]),
  ];
  const visibleStaff = team
    .map((person, index) => ({ person, index }))
    .filter(({ person }) => match([person.name, person.role, label[person.job]].join(" ")));
  const results = commands.filter(([name]) => match(name));
  const recordTab = board !== "all";
  const records = board === "due" ? book.due : recordTab ? book.items : book.items.slice(0, 3);
  const nextSize = ["0.1", "1", "10", "100"].find((v) => Number(v) > Number(e.size)) ?? "10";
  const sampleTopic = t(
    e.size + " WBNB와 " + nextSize + " WBNB의 단가와 가격 영향을 비교해 주세요.",
    "Compare price and impact at " + e.size + " WBNB versus " + nextSize + " WBNB.",
  );
  const suggestPair = () => {
    suggested.current = sampleTopic;
    write(sampleTopic);
    include(true);
  };
  const decisionText = [topic.trim(), evidenceText, members.map((a) => a.name).join(", ")]
    .filter(Boolean)
    .join("\n");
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
      <WorkspaceShell
        workspace={t("트레이딩 데스크", "Trading desk")}
        recent={recent.map((c) => ({ name: tx(c.title), open: () => resume(c.id) }))}
        enterOffice={enterOffice}
        english={lang === "en"}
        drawer={nav}
        menu={showNav}
        home={actions[0][2]}
        search={() => jump("search")}
        settings={() => jump("settings")}
        manage={() => jump("directory")}
        add={start}
        members={team.map((a, i) => ({
          ...a,
          selected: personal ? workspace === i : floor && i === active,
          chat: () => one(i),
          open: () => {
            if (floor && !personal) {
              setFocus(i);
              showNav(false);
            } else profile(i);
          },
        }))}
        links={[[BookOpen, label.records, () => jump("records"), book.due.length]]}
        tools={[actions[2], actions[4], actions[5]]}
        bottom={[Network, t("연결과 데이터", "Connections"), () => jump("about")]}
        extra={
          <>
            <span>{remote ? t("서버 모드", "Server mode") : t("이 기기 저장", "On this device")}</span>
            <button onClick={() => jump("chat")}>
              <MessageSquareText />
              {t("대화", "Talk")}
            </button>
            <button onClick={() => jump("overview")}>
              <Activity />
              {label.overview}
            </button>
            <button onClick={() => jump("trade")}>
              <BriefcaseBusiness />
              {t("Aster 모의 거래", "Aster testnet")}
            </button>
          </>
        }
        language={
          <button
            className="oh-language"
            aria-label={t("English", "한국어")}
            onClick={() => setLang(lang === "ko" ? "en" : "ko")}
          >
            {t("EN", "한국어")}
          </button>
        }
        status={mode}
        live={ready}
        connection={() => jump("about")}
        page={personal ? "person" : floor ? "office" : "home"}
        back={
          personal ? { name: floor ? officeTitle() : home(), run: () => visit(undefined) } : undefined
        }
        actions={
          <>
            {!personal && (
              <button
                className="oh-btn"
                aria-label={titles.meeting}
                disabled={!floor && homeDraft.trim().length > 180}
                title={
                  !floor && homeDraft.trim().length > 180
                    ? t("회의 안건은 180자까지 입력하세요", "Review agenda is limited to 180 characters")
                    : titles.meeting
                }
                onClick={() => {
                  if (!floor && homeDraft.trim()) {
                    write(homeDraft.trim());
                    if (!attend.includes(reviewerIndex)) invite([reviewerIndex, ...attend]);
                    include(withData && !!e.line);
                  }
                  jump("meeting");
                }}
              >
                <Video />
                <span>{titles.meeting}</span>
              </button>
            )}
            {personal && (
              <button
                className="logShortcut"
                aria-label={t("새 기록", "Log decision")}
                onClick={() => log("")}
              >
                <Plus />
                {t("새 기록", "Log decision")}
              </button>
            )}
          </>
        }
      >
        <div className="ds-scroll" key={personal ? "person" + workspace : floor ? "floor" : "desk"}>
          <div className={personal || floor ? "ds-body" : "entryDesk ds-hub"}>
            {storageError && (
              <p role="alert">
                {t(
                  "이 브라우저에서 팀 설정을 저장할 수 없습니다.",
                  "Team settings could not be saved on this device.",
                )}
              </p>
            )}

            {personal ? (
              <RoleBrief
                key={workspace}
                person={self}
                avatar={<Face face={self.face} size={78} />}
                english={lang === "en"}
                edit={() => {
                  pick(workspace!);
                  jump("edit");
                }}
                tool={label[self.job]}
                openTool={() => jump(self.job)}
                market={e}
                provenance={source}
                time={blockTime}
                draft={brief}
                change={(next) => setBriefs((prev) => ({ ...prev, [workspace!]: next }))}
                chat={() =>
                  chat(
                    [prompt(self), brief.text.trim(), brief.withPool ? e.line : ""]
                      .filter(Boolean)
                      .join("\n"),
                    [self],
                  )
                }
                meet={() => {
                  if (brief.text.trim()) write(brief.text.trim());
                  include(brief.withPool && !!e.line);
                  jump("meeting");
                }}
                history={shared}
                date={shortTime}
              />
            ) : floor ? (
              <Suspense fallback={<p role="status">{officeTitle()}…</p>}>
                <PixelOffice
                  market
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
                      {assignee.job === "pool" && (
                        <time dateTime={new Date(e.pool.at).toISOString()}>{blockTime}</time>
                      )}
                    </button>
                  }
                >
                  {assignee.job === "pool" && (
                    <div className="pf-estimate">
                      <label>
                        {t("검토 수량", "Review size")}
                        <select
                          aria-label={t("검토 수량", "Size for review")}
                          value={e.size}
                          onChange={(ev) => e.amount(ev.target.value)}
                        >
                          {Array.from(new Set(["0.1", "1", "10", "100", e.size])).map((q) => (
                            <option key={q} value={q}>
                              {q ? q + " WBNB" : t("수량 선택", "Select size")}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div role="status">
                        {e.quote ? (
                          <>
                            <div>
                              <span>{t("예상 수령액", "Est. output")}</span>
                              <strong>{number(e.quote.out, e.quote.out < 0.01 ? 8 : 4)} USDT</strong>
                            </div>
                            <div>
                              <span>{t("가격 영향", "Impact")}</span>
                              <strong>{number(e.quote.impact, 6)}%</strong>
                            </div>
                          </>
                        ) : (
                          t("유효한 수량을 선택하세요.", "Choose a valid size.")
                        )}
                      </div>
                    </div>
                  )}
                  <button
                    className="studioMain pf-openTool"
                    disabled={assignee.job === "pool" && !e.quote}
                    onClick={() => {
                      if (!attend.includes(active)) invite([...attend, active]);
                      if (assignee.job === "pool" && e.line) include(true);
                      jump("meeting");
                    }}
                  >
                    <UsersRound />
                    {t(
                      assignee.name +
                        ((assignee.name.charCodeAt(assignee.name.length - 1) - 44032) % 28
                          ? "과"
                          : "와") +
                        " 검토하기",
                      "Review with " + assignee.name,
                    )}
                  </button>
                </PixelOffice>
                <section className="pf-market-table" aria-label={t("풀 유동성", "Pool depth")}>
                  <header>
                    <h2>WBNB / USDT</h2>
                    <span>
                      {source} · BSC #{e.pool.block} · {blockTime}
                    </span>
                    <button onClick={() => jump("pool")}>
                      {t("가격 영향 비교", "Compare impact")} <ArrowUpRight />
                    </button>
                  </header>
                  <div className="pf-row-head">
                    <span>{t("매도 수량", "Sell size")}</span>
                    <span className="pf-unit-price">{t("평균 단가", "Avg. price")} · USDT</span>
                    <span>{t("예상 수령액", "Est. output")} · USDT</span>
                    <span>{t("가격 영향", "Impact")}</span>
                  </div>
                  <div role="group" aria-label={t("매도 수량별 시뮬레이션", "Sell size simulation")}>
                    {["0.1", "1", "10", "100"].map((size) => {
                      const sample = estimate(e.pool, size)!;
                      return (
                        <button
                          key={size}
                          className="pf-price-row"
                          style={
                            {
                              "--depth":
                                ((100 * sample.impact) / estimate(e.pool, "100")!.impact).toFixed(4) +
                                "%",
                            } as import("react").CSSProperties
                          }
                          aria-pressed={Number(e.size) === Number(size)}
                          onClick={() => e.amount(size)}
                        >
                          <span>
                            <i />
                            {size} WBNB
                          </span>
                          <span className="pf-unit-price">{number(sample.out / Number(size), 5)}</span>
                          <span>
                            {sample.out.toLocaleString(locale(), {
                              minimumFractionDigits: 4,
                              maximumFractionDigits: 4,
                            })}
                          </span>
                          <span>
                            <span className="depthTrack" aria-hidden="true" />
                            {number(sample.impact, 6)}%
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <p>
                    {t(
                      "PancakeSwap V2 · 예상 수령액에 수수료 0.25% 반영 · 가격 영향은 수수료 제외",
                      "PancakeSwap V2 · 0.25% fee included in output, excluded from impact",
                    )}
                  </p>
                </section>
              </Suspense>
            ) : (
              <>
                <RequestBox
                  english={lang === "en"}
                  people={team.map((a, i) => ({ ...a, id: String(i) }))}
                  draft={homeDraft}
                  write={compose}
                  confirmChat={!directChat}
                  add={() => jump("directory")}
                  recipient={String(reviewerIndex)}
                  onSelect={chooseRecipient}
                  accessory={
                    <label
                      className="linkQuote"
                      title={
                        isBuyRequest(homeDraft)
                          ? t("매도 계산만 지원합니다", "Sell estimates only")
                          : homeLine || t("유효한 수량을 입력하세요", "Enter a valid amount")
                      }
                    >
                      <input
                        type="checkbox"
                        checked={linking}
                        onChange={(ev) => setSource(ev.target.checked)}
                      />
                      {t("시세 첨부", "Attach quote")}
                    </label>
                  }
                  send={(request) => {
                    const text = [prompt(reviewer), request, withData ? homeLine : ""]
                      .filter(Boolean)
                      .join("\n");
                    if (directChat || ready) compose("");
                    chat(
                      text,
                      [reviewer],
                      directChat,
                      linking ? { pool: e.pool, size: homeSize } : undefined,
                    );
                  }}
                />
                <div className="columnMain">
                  {homeDraft.trim().length > 180 && (
                    <small className="limitNotice">
                      {t(
                        "회의 안건은 180자까지 사용할 수 있습니다.",
                        "Limit the agenda to 180 characters to start a team review.",
                      )}
                    </small>
                  )}
                  <div className="marketSwitch">
                    <button
                      aria-expanded={showPrices}
                      onClick={() => prices(!showPrices)}
                      aria-label={t("시세 비교", "Compare prices")}
                    >
                      <ChartCandlestick />
                      <strong>WBNB / USDT</strong>
                      <span className="readStamp">{source}</span>
                      <span>{t("시세 비교", "Compare prices")}</span>
                      <ChevronDown />
                    </button>
                  </div>
                  {showPrices && (
                    <section className="ink-brief ink-market tradeSheet">
                      <div className="instrumentLine">
                        <b>WBNB / USDT</b>
                        <span>PancakeSwap V2</span>
                        <span className="poolStamp" role="status">
                          {e.region === "pool" ? t("조회 중 · 기존 값", "Reading · prior data") : source}{" "}
                          · <time dateTime={new Date(e.pool.at).toISOString()}>{blockTime}</time>
                          <span>BSC #{e.pool.block}</span>
                        </span>
                        <RefreshRead e={e} kind="pool" />
                      </div>
                      <div className="priceGrid">
                        <div className="ink-quote">
                          <label>
                            <small>{t("매도 수량", "Sell size")}</small>
                            <span>
                              <input
                                aria-label={t("매도 수량", "Sell size")}
                                aria-invalid={!e.quote}
                                aria-describedby={e.quote ? undefined : "quote-error"}
                                inputMode="decimal"
                                maxLength={16}
                                value={e.size}
                                onChange={(ev) => e.amount(ev.target.value)}
                                onKeyDown={(ev) => {
                                  if (ev.key === "Enter" && !ev.nativeEvent.isComposing && e.quote)
                                    jump("pool");
                                }}
                              />
                              <b>WBNB</b>
                            </span>
                            {!e.quote && (
                              <small id="quote-error" role="alert">
                                {t(
                                  "양수만 입력하세요. 정수 7자리, 소수 8자리까지 가능합니다.",
                                  "Use a positive size. Up to 7 whole digits and 8 decimals.",
                                )}
                              </small>
                            )}
                          </label>
                          <div aria-live="polite" className="quoteValue">
                            <small>{t("예상 수령액", "Estimated output")}</small>
                            <span>
                              {e.quote ? number(e.quote.out, e.quote.out < 0.01 ? 8 : 4) : "—"}{" "}
                              <b>USDT</b>
                            </span>
                          </div>
                          <dl className="tradeFigures">
                            <div>
                              <dt>{t("평균 단가", "Avg price")}</dt>
                              <dd>{e.quote ? number(e.quote.out / Number(e.size), 5) : "—"} USDT</dd>
                            </div>
                            <div>
                              <dt>{t("현물가 대비 차액", "Net vs. spot")}</dt>
                              <dd>{drawdown === undefined ? "—" : signed(-drawdown, 4)} USDT</dd>
                            </div>
                            <div className="feeStrip">
                              <dt>{t("가격 영향", "Impact")}</dt>
                              <dd>
                                <b>{e.quote ? number(e.quote.impact, 6) + "%" : "—"}</b>
                              </dd>
                            </div>
                          </dl>
                        </div>
                        <ImpactCurve e={e} />
                      </div>
                      <div className="ink-options">
                        <div className="feeStrip">
                          <span>
                            {t(
                              "수령액에 수수료 0.25% 반영 · 가격 영향은 수수료 제외",
                              "Output includes the 0.25% fee. Price impact excludes fees.",
                            )}
                          </span>
                        </div>
                        <button className="ink-cta" onClick={() => jump("pool")}>
                          {t("가격 영향 비교", "Compare impact")}
                          <ArrowUpRight />
                        </button>
                      </div>
                    </section>
                  )}
                  <div className="ink-work ink-view">
                    <div className="ink-tabs">
                      <button
                        aria-label={t("전체", "All")}
                        aria-pressed={!recordTab}
                        onClick={() => showBoard("all")}
                      >
                        {records.length ? t("전체", "All") : t("검토 도구", "Review tools")}
                      </button>
                      <button
                        aria-pressed={board === "decisions"}
                        onClick={() => showBoard("decisions")}
                      >
                        {t("판단 기록", "Decisions")}
                      </button>
                      {(book.due.length > 0 || board === "due") && (
                        <button aria-pressed={board === "due"} onClick={() => showBoard("due")}>
                          {t("복기 필요", "Due")} <b>{book.due.length}</b>
                        </button>
                      )}
                      <button
                        className="logShortcut"
                        aria-label={t("새 기록", "Log decision")}
                        onClick={() => log("")}
                      >
                        <Plus />
                        {t("새 기록", "Log decision")}
                      </button>
                    </div>
                  </div>
                  {book.error && (
                    <button onClick={() => void book.update()}>
                      {t("기록 다시 불러오기", "Reload decisions")}
                    </button>
                  )}
                  <section className="ds-board tradeTools">
                    {recordTab && !records.length && (
                      <p className="ink-empty">
                        {board === "due"
                          ? t("복기할 판단이 없습니다.", "You’re all caught up.")
                          : t("저장한 판단이 없습니다.", "No decisions yet.")}
                        <button
                          type="button"
                          onClick={() => (board === "due" ? showBoard("all") : log(e.line))}
                        >
                          {board === "due"
                            ? t("전체 보기", "See all")
                            : t("첫 판단 기록하기", "Log your first decision")}{" "}
                          <ArrowRight size={14} />
                        </button>
                      </p>
                    )}
                    {(recordTab ? rows.slice(0, records.length) : rows).map((r, i) => {
                      const owner = team.find((a) => a.job === preset[r.owner].job);
                      return (
                        <button key={i} onClick={r.run}>
                          <span title={r.text}>
                            <r.icon />
                            {r.text.split("\n")[0]}
                          </span>
                          <span>
                            {owner ? (
                              <>
                                <Face face={owner.face} size={32} />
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
                </div>
              </>
            )}
          </div>
        </div>
      </WorkspaceShell>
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
              <div className="staffSearch">
                <label>
                  <Search aria-hidden />
                  <input
                    type="search"
                    aria-label={t("팀원 검색", "Find a teammate")}
                    placeholder={t("이름·역할·도구", "Name/role/tool")}
                    value={find}
                    onChange={(event) => query(event.target.value)}
                  />
                </label>
                <small role="status">
                  {find.trim()
                    ? t(visibleStaff.length + "명 일치", visibleStaff.length + " matches")
                    : t(team.length + " / 10명", team.length + " / 10 seats")}
                  <span>
                    {team.length === 10
                      ? t("정원 마감", "Full")
                      : t(10 - team.length + "명 추가 가능", 10 - team.length + " open")}
                  </span>
                </small>
              </div>
              {!visibleStaff.length && (
                <div className="noStaff">
                  <p>{t("일치하는 팀원이 없습니다.", "No matching teammates.")}</p>
                  <button onClick={() => query("")}>{t("전체 명부", "Show team")}</button>
                </div>
              )}
              {!!visibleStaff.length && (
                <div className="staffLabels" aria-hidden="true">
                  <span>{t("팀원", "Team")}</span>
                  <span>{t("담당 도구", "Assigned tool")}</span>
                </div>
              )}
              {visibleStaff.map(({ person: a, index: i }) => (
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
                    <span>{t("대화", "Chat")}</span>
                  </button>
                  <button
                    className="toolName"
                    onClick={() => jump(a.job)}
                    aria-label={a.name + " " + label[a.job]}
                    title={label[a.job]}
                  >
                    <span>{label[a.job]}</span>
                    <ArrowUpRight />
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
                    <span>{t("설정", "Edit")}</span>
                  </button>
                </article>
              ))}
            </div>
          )}
          {panel === "pool" && (
            <PoolPanel
              e={e}
              meet={() => {
                if (!topic.trim() || topic === suggested.current) suggestPair();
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
              onSave={(next) => {
                setBriefs((previous) => {
                  const next = { ...previous };
                  delete next[who];
                  return next;
                });
                configure({
                  ...settings,
                  count: Math.max(settings.count, who + 1),
                  overrides: { ...settings.overrides, [who]: next },
                });
              }}
            />
          )}
          {panel === "team" && (
            <>
              <div className="planOptions">
                {[3, 5, 10].map((n, i) => (
                  <button
                    key={n}
                    className="ds-receipt"
                    aria-pressed={plan === n}
                    onClick={() => propose(n)}
                  >
                    <span>
                      {
                        [
                          t("시장·리스크·감시", "Market, risk and watch"),
                          t("기본 데스크", "Core desk"),
                          t("전체 데스크", "Full desk"),
                        ][i]
                      }
                    </span>
                    <small>{t(n + "명", n + " people")}</small>
                  </button>
                ))}
              </div>
              <section className="staffPreview">
                <h3>
                  {plan ? t("변경 후 구성", "Proposed team") : t("현재 구성", "Current team")}
                  <small role="status">
                    {plan
                      ? t(team.length + "명 → " + plan + "명", team.length + " → " + plan + " people")
                      : t(team.length + "명", team.length + " people")}
                    {plan && plan !== team.length ? " (" + signed(plan - team.length, 0) + ")" : ""}
                  </small>
                </h3>
                <ul>
                  {(plan ? preset.slice(0, plan) : team).map((person, i) => (
                    <li key={i}>
                      <Face face={person.face} size={32} />
                      <div>
                        <b>{person.name}</b>
                        <small>{person.role}</small>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
              <p className="planWarning">
                <span>
                  <b>{t("초기화", "Reset")}</b>{" "}
                  {t(
                    "맞춤 팀원 설정, 좌석 배치, 직원별 질문 초안",
                    "Custom roles, seat assignments and draft questions",
                  )}
                </span>
                <span>
                  <b>{t("유지", "Kept")}</b> {t("판단과 대화 기록", "Decisions and chat history")}
                </span>
              </p>
              <button
                disabled={!plan}
                className="ds-btn gold"
                onClick={() => {
                  if (plan) {
                    setBriefs({});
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
            <CommandList
              english={lang === "en"}
              value={find}
              change={query}
              label={titles.search}
              placeholder={t("팀원, 도구, 판단, 대화", "Team, tools, decisions, chats")}
              items={results.map(([name, run, group], i) => ({
                group: group ?? t("바로가기", "Shortcuts"),
                id: String(i),
                name,
                run,
                content: (
                  <>
                    <span>
                      <MatchText text={name} value={find} />
                    </span>
                    <ChevronRight />
                  </>
                ),
              }))}
            />
          )}
          {panel === "meeting" && (
            <>
              <div className="agendaField">
                <div>
                  <label htmlFor="review-topic">{t("회의 안건", "Thesis to review")}</label>
                  {topic && <small data-full={topic.length === 180}>{topic.length} / 180</small>}
                  {e.quote && !topic.trim() && (
                    <button onClick={suggestPair}>
                      {t("수량 비교 안건 쓰기", "Draft size comparison")}
                    </button>
                  )}
                </div>
                <textarea
                  id="review-topic"
                  rows={2}
                  maxLength={180}
                  value={topic}
                  onChange={(ev) => write(ev.target.value)}
                  placeholder={t(
                    "수량을 늘리면 예상 비용이 어떻게 달라질까?",
                    "How would a larger size change the cost?",
                  )}
                />
              </div>
              <div className="ink-participants">
                <button
                  className="attendanceNames"
                  aria-expanded={editingRoster}
                  onClick={() => {
                    showPicture(false);
                    editRoster(!editingRoster);
                  }}
                  aria-label={editingRoster ? t("완료", "Done") : t("참석자 변경", "Edit attendees")}
                >
                  <UsersRound />
                  <b>{t("참석자 " + members.length + "명", members.length + " attending")}</b>
                  <span title={members.map((p) => p.name).join(", ")}>
                    {editingRoster
                      ? t("선택 완료", "Done")
                      : members.map((p) => p.name).join(", ") || t("참석자 선택", "Add participants")}
                  </span>
                  <ChevronDown />
                </button>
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
                  {comparison && (
                    <span>
                      {comparison.a.size} → {comparison.b.size} WBNB
                    </span>
                  )}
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
                    <footer aria-live="polite">
                      <span>
                        {comparison.b.size} − {comparison.a.size}
                      </span>
                      <span>
                        {signed(comparison.avgChange)} <small>USDT</small>
                      </span>
                      <span>{signed(comparison.delta, 6)}%p</span>
                    </footer>
                    <small>
                      {t(
                        "단가에만 수수료 0.25% 반영 · 계산 후 반올림",
                        "0.25% fee in price only · Rounded after calculation",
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
                  <button
                    className="outlineControl"
                    aria-expanded={showOutline}
                    onClick={() => setShowOutline(!showOutline)}
                  >
                    {t("담당자별 확인 사항", "Review checklist")}
                    <small>
                      {attach
                        ? t("추정치와 업무 지침", "Estimates and instructions")
                        : t("업무 지침", "Instructions")}
                    </small>
                    <ChevronDown size={15} />
                  </button>
                  {showOutline &&
                    members.map((member, i) => (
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
              {agenda.length > 2000 && (
                <p role="alert">
                  {t(
                    "대화 초안이 2,000자를 넘었습니다. 지침이나 참석자를 줄여 주세요.",
                    "Draft exceeds 2,000 characters. Shorten the instructions or select fewer participants.",
                  )}
                </p>
              )}
              {decisionText.length > 400 && (
                <small role="alert">
                  {t(
                    "판단 기록은 400자까지 저장할 수 있습니다. 안건이나 참석자를 줄여 주세요.",
                    "A decision can hold 400 characters. Shorten the topic or select fewer participants.",
                  )}
                </small>
              )}
              <div className="ds-actions ink-fixed reviewActions">
                <small>
                  {t(
                    "대화는 직접 전송합니다. 주문은 실행되지 않습니다.",
                    "You send the draft. No orders are placed.",
                  )}
                </small>
                <button
                  className="ds-btn"
                  disabled={members.length < 2 || !topic.trim() || decisionText.length > 400}
                  onClick={() => log(decisionText)}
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
