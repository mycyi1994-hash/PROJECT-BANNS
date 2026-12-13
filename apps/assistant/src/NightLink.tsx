import { t } from "./i18n";
import { IconChevronRight, IconMoon } from "./icons";
export function NightLink() {
  const params = new URLSearchParams(location.search);
  return (
    <a
      className="night-link"
      href={
        "?view=watch" +
        (params.get("server") === "1" ? "&server=1" : "") +
        (params.get("ref") === "nano" ? "&ref=nano" : "")
      }
    >
      <IconMoon size={19} />
      <span>Night Watch</span>
      <small>{t("야간 감시", "Watch a position")}</small>
      <IconChevronRight size={16} />
    </a>
  );
}
