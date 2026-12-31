import type { Msg } from "./model";
import { talk } from "@banns/agent/talk";
import { t } from "./i18n";

/** A limited exercise for offline demos. It never asks the same thing twice in one conversation:
 * once a prepared question was asked, it moves on, and when it runs out it says so. */
export function reflection(input: string, history: Msg[] = [], notes: string[] = []) {
  const said = history.filter(m => m.role === "assistant").map(m => m.text).join("\n");
  const fresh = (x: string) => !said.includes(x.match(/[^.!?]+\?(?=[^?]*$)/)?.[0].trim() ?? x);
  const first = reflect(input, history, notes);
  if (!first || !/\?/.test(first) || fresh(first)) return first;
  return [
    t("그럼 반대로 가 봐요. 이 생각이 틀렸다면 제일 먼저 어디서 티가 날까요?", "Flip it around. If this idea is wrong, where would it show first?"),
    t("오늘 결정하지 않고 내일로 미루면 정말로 잃는 게 뭐예요?", "If you left this decision until tomorrow, what would you actually lose?"),
    t("친한 동료가 똑같은 얘기를 했다면 뭐라고 해 줬을 것 같아요?", "If a friend told you exactly this, what would you say to them?"),
  ].find(fresh) ?? t("연습 모드는 준비된 질문만 해요. 여기까지 정리한 생각은 ‘판단 기록’에 남겨 두면 나중에 비교할 수 있어요.",
    "Practice mode only has prepared questions. Log this decision to compare it with what happens later.");
}

/** Rebuild the context exclusively from this thread's own words: no global interview state, no sample fills. */
function reflect(input: string, history: Msg[], notes: string[]) {
  const words = history.filter(m => m.role === "user").map(m => m.text.trim());
  const previous = words.at(-1);
  const substantive = words.filter(x => !/반론은 뭐야|반대 근거를 찾아줘|요약해 줘|challenge my investment|strongest counterargument|summarize my evidence/i.test(x));
  const idea = substantive.at(-1);
  const find = (re: RegExp) => words.slice().reverse().find(x => re.test(x));
  const quote = (x: string) => "“" + (x.length > 95 ? x.slice(0, 94) + "…" : x) + "”";
  const breakout = /돌파|저항|거래량|윗꼬리|전고점|breakout|broke (through|above)|resistance|volume/i;
  const urgent = /놓칠|조급|불안|급해|추격|뒤처|fomo|miss out|chase|chasing/i;
  const review = /복기|되짚|review (a|my|the)|post.mortem/i;
  const pushback = /반대|반박|반론|허점|틀린 점|challenge|counter|devil.s advocate|bear case/i;
  const mood = talk(input);
  const thesis = find(breakout);
  const rule = notes.slice().reverse().find(n => /마감|종가|확인|추격|close|confirm|chas/i.test(n));
  const logged = input.match(/^(?:매매 결정을 함께 복기해 줘|Review my decision)[\s\S]+?“([^”]+)”[^“]+“([^”]+)”[^“]+“([^”]+)”/);
  if (logged) {
    const [, reason, test, observed] = logged;
    const reminder = notes.length ? t(" 저장한 기준 " + quote(notes.at(-1)!) + "도 함께 비교해 보세요.",
      " Compare this with your saved principle " + quote(notes.at(-1)!) + ".") : "";
    return t("그때 근거는 " + quote(reason) + "였고, 나중에 확인한 건 " + quote(observed) + "였어요. 처음 정한 " +
      quote(test) + " 조건이 실제로 충족됐나요?", "At the time you had " + quote(reason) + ". Later you observed " +
      quote(observed) + ". Did that meet your original test of " + quote(test) + "?") + reminder;
  }
  if (/내 (원칙|기준)|기억한|기억해 둔|my (rule|principle)|what do you remember/i.test(input)) {
    return notes.length ? t("직접 남긴 기준이에요.", "Here are your saved principles.") + "\n" + notes.slice(-4).map(quote).join("\n")
      : t("아직 저장한 기준이 없어요. 내 기록에서 직접 추가할 수 있어요.", "No saved principles yet. Add one in Records.");
  }
  if (/잠깐 쉴|오늘은 쉴|기다려 볼|기다려볼|그만할|take a break|sit this one out|i.ll wait/i.test(input))
    return t("여기서 잠깐 멈춰요. 나중에 돌아오면 그때 새로 확인한 사실부터 얘기해요.", "Let’s pause here. When you return, we can start with what changed.");
  if (/요약|정리해 (줘|봐)|summari[sz]e|recap/i.test(input) && substantive.length)
    return t("직접 말한 내용을 순서대로 모았어요.", "Here’s how your thinking unfolded.") + "\n" + substantive.slice(-4).map(quote).join("\n") +
      t("\n다음에도 지키고 싶은 문장이 있으면 “기준으로 남겨 줘”라고 말해 주세요.", "\nIf one of these is worth keeping, just say “save this”.");
  if (urgent.test(input) || mood.heated) {
    const echo = rule && urgent.test(input) ? t("남겨 둔 기준부터 볼게요. " + quote(rule) + " ", "You saved " + quote(rule) + ". ")
      : thesis ? t("아까 이렇게 말씀하셨죠. " + quote(thesis) + " ", "Your earlier evidence was " + quote(thesis) + ". ") : "";
    return echo + (urgent.test(input)
      ? t("기회를 놓칠까 봐 마음이 급해질 수 있어요. 가격을 잠시 가리고 본다면, 처음 판단을 바꿀 새 근거가 있나요?", "It can feel urgent when a move might pass you by. If you hid the price for a moment, what new evidence would change your original view?")
      : t("만회하고 싶은 마음이 큰 것 같아요. 잠깐 숨을 돌려요. 직전 손익을 모른다고 해도 이번 거래를 생각했을까요?", "It sounds like there’s pressure to recover a loss. Let’s pause. Would this trade still interest you if you couldn’t see your last result?"));
  }
  if (review.test(input))
    return t("결과는 잠시 빼고 그때로 돌아가 봐요. 결정 직전에 알고 있던 사실과 기대했던 결과가 각각 뭐였어요?", "Set the outcome aside. What did you know at the time, and what did you expect would happen?");
  if (thesis && /마감|종가|꼬리|closed|close |wick/i.test(input))
    return t("앞서 말씀하신 " + quote(thesis) + "와 이번 마감을 구분해 볼게요. 한 번의 종가와 돌파한 가격대가 지지로 바뀌는 건 별개예요. 다시 그 가격에 왔을 때 무엇을 보면 생각이 달라질까요?",
      "You mentioned " + quote(thesis) + ". One close and a level holding as support are different observations. What would change your view on a retest?");
  if (breakout.test(input) || (thesis && pushback.test(input)))
    return (thesis && pushback.test(input) ? quote(thesis) + " — " : "") + t(
      "거래량이 늘어도 매수세를 매도 물량이 흡수할 수 있어요. 돌파가 이어지는지 보려면 장중 고점과 종가를 구분해야 해요. 보신 봉이 저항선 위에서 마감했나요?",
      "High volume can also mean sellers absorbed the buying. A push through resistance and a close above it are different evidence. Did the candle finish above that level?");
  if (pushback.test(input))
    return idea ? t("이 생각을 검토해 볼게요. " + quote(idea) + " 같은 신호가 나왔지만 반대 결과가 난 사례도 있었나요? 그때와 지금의 차이가 가설을 검증할 단서예요.",
      "Consider " + quote(idea) + ". Has the same signal ever been followed by the opposite outcome? The difference between those situations may be a useful test.")
      : t("가장 확신하는 투자 가설과 근거를 한 문장으로 들려주세요. 같은 사실에서 다른 결론이 나오는지 볼게요.", "Tell me your thesis and strongest evidence. Let’s look for another explanation.");
  if (/고민|같이 생각|함께 생각|매매 이유|think through|talk through|weighing/i.test(input) || mood.plan)
    return (notes.length ? t("저장한 기준 중 " + quote(notes.at(-1)!) + "가 있어요. ", "One of your principles is " + quote(notes.at(-1)!) + ". ") : "") +
      t("지금 가장 마음이 기우는 쪽과 그렇게 생각한 근거를 들려주세요.", "Which way are you leaning, and what makes you think so?");
  if (previous && review.test(previous))
    return t(quote(input) + "에서 결과를 알고 나서야 보이는 부분은 뭘까요? 당시 알 수 있었던 신호만 남겨 봐요.",
      "Looking at " + quote(input) + ", which parts are hindsight? Let’s keep only signals you could have seen then.");
  if (previous && pushback.test(previous))
    return t(quote(input) + "에 대한 반례를 찾아봐요. 예전에도 그 조건이 맞았는데 예상과 다르게 움직인 적이 있나요?",
      "Let’s test " + quote(input) + " against a counterexample. When did the same signal lead to a different outcome?");
  return undefined;
}
