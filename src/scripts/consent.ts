// The cookie banner. Base.astro denies analytics cookies by default and reads the
// saved choice before the Google tag loads; this asks once, saves the answer and
// tells the tag. "Cookie settings" in the footer opens the banner again.
const KEY = "bench.consent";
type Choice = "granted" | "denied";

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

const banner = document.getElementById("consent");
const open = document.getElementById("consent-open");

function saved(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Remove Google Analytics' cookies (_ga and _ga_<id>), which it sets on the widest domain it can. */
function clearCookies(): void {
  const parts = location.hostname.split(".");
  const domains = ["", ...parts.map((_, i) => `; domain=.${parts.slice(i).join(".")}`)];
  for (const cookie of document.cookie.split("; ")) {
    const name = cookie.split("=")[0];
    if (!/^_ga(_|$)/.test(name)) continue;
    for (const domain of domains) document.cookie = `${name}=; path=/; max-age=0${domain}`;
  }
}

if (banner) {
  const choice = saved();
  banner.hidden = choice === "granted" || choice === "denied";

  for (const button of banner.querySelectorAll<HTMLButtonElement>("[data-consent]")) {
    button.addEventListener("click", () => {
      const value = button.dataset.consent as Choice;
      try {
        localStorage.setItem(KEY, value);
      } catch {
        // Storage is blocked: the choice lasts for this page.
      }
      window.gtag?.("consent", "update", { analytics_storage: value });
      if (value === "denied") clearCookies();
      banner.hidden = true;
      open?.focus({ preventScroll: true });
    });
  }

  open?.addEventListener("click", () => {
    banner.hidden = false;
    banner.focus();
  });
}

export {};
