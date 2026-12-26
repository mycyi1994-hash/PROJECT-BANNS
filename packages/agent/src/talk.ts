/* No imports, so the demo app can use the same words. */
/**
 * Whether this message weighs a trade or sounds heated. Words only: asking about a position's risk is not
 * weighing a trade. The turn then gets a short system note so the talking-through rules come first.
 */
export function talk(text: string): { plan: boolean; heated: boolean } {
  const plan =
    /들어가|들어갈|진입|살까|사볼까|사도 ?(?:돼|될까|되나|괜찮)|사야 ?(?:돼|하나|할까)|팔아도 ?(?:돼|될까|되나)|팔아야 ?(?:돼|하나|할까)|팔까|매수|매도|더\s*넣을까|추매|물타|불타|손절할|익절할|정리할까|청산할까|탈까|타볼까|잡을까|잡아볼까|풀시드|올인|몰빵|레버(리지)?.{0,6}(올|높|키우)|배율.{0,6}(올|높|키우)/.test(
      text,
    ) ||
    /\b(should i|thinking (of|about)|going to|gonna|i('ll| will| want to| wanna))\b.{0,40}\b(long|short|buy|sell|enter|add|average down|close|cut|lever|size up|trade|position)/i.test(
      text,
    ) ||
    /\b(all[- ]in|average down|size up)\b/i.test(text);
  const heated =
    /복구|만회|본전|화나|화가|짜증|열받|미치겠|멘탈|털렸|물렸|억울|한방|몰빵|다 날|망했|올인/.test(text) ||
    /\b(win it back|make it back|get even|tilt(ed)?|angry|pissed|furious|fomo|rekt|wiped out|all[- ]in)\b/i.test(text);
  return { plan, heated };
}
