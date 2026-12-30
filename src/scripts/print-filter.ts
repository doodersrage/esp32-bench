// The filter bar on /prints/: search, type, board and feature. The choice is kept
// in the address (?type=&board=&feature=&q=), so a filtered list can be shared and
// survives a reload. A link to one part (/prints/#case-xiao) always shows that part, opened.
const bar = document.querySelector<HTMLElement>("[data-print-filters]");

if (bar) {
  const q = bar.querySelector<HTMLInputElement>("input")!;
  const board = bar.querySelector<HTMLSelectElement>("[data-by=board]")!;
  const feature = bar.querySelector<HTMLSelectElement>("[data-by=feature]")!;
  const chips = [...bar.querySelectorAll<HTMLButtonElement>("[data-type]")];
  const clear = bar.querySelector<HTMLButtonElement>("[data-clear]")!;
  const count = bar.querySelector<HTMLElement>("[data-count]")!;
  const empty = document.querySelector<HTMLElement>("[data-print-empty]")!;
  const sections = [...document.querySelectorAll<HTMLElement>("[data-print-group]")];
  // Accents do not matter: "camera" finds "câmera".
  const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const cards = [...document.querySelectorAll<HTMLElement>(".prcard")].map((el) => ({
    el,
    type: el.closest<HTMLElement>("[data-print-group]")!.dataset.printGroup!,
    boards: (el.dataset.boards ?? "").split(" "),
    features: (el.dataset.features ?? "").split(" "),
    text: plain([el.id, ...[...el.querySelectorAll(".prname, .prsum, .prfor")].map((x) => x.textContent ?? "")].join(" ")),
  }));
  let type = "all";

  const apply = () => {
    const words = plain(q.value).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const c of cards) {
      const show =
        (type === "all" || c.type === type) &&
        (board.value === "all" || c.boards.includes(board.value)) &&
        (feature.value === "all" || c.features.includes(feature.value)) &&
        words.every((w) => c.text.includes(w));
      c.el.hidden = !show;
      if (show) shown++;
    }
    for (const s of sections) s.hidden = !s.querySelector(".prcard:not([hidden])");
    for (const c of chips) c.setAttribute("aria-pressed", String(c.dataset.type === type));
    const text = (count.dataset.text ?? "").replace("{n}", String(shown)).replace("{total}", String(cards.length));
    if (count.textContent !== text) count.textContent = text;
    empty.hidden = shown > 0;
    clear.hidden = type === "all" && board.value === "all" && feature.value === "all" && !words.length;
  };

  const set = (p: URLSearchParams) => {
    const pick = (el: HTMLSelectElement, v: string | null) => (el.value = [...el.options].some((o) => o.value === v) ? v! : "all");
    type = chips.some((c) => c.dataset.type === p.get("type")) ? p.get("type")! : "all";
    pick(board, p.get("board"));
    pick(feature, p.get("feature"));
    q.value = p.get("q") ?? "";
    apply();
  };

  const changed = () => {
    apply();
    const p = new URLSearchParams();
    if (type !== "all") p.set("type", type);
    if (board.value !== "all") p.set("board", board.value);
    if (feature.value !== "all") p.set("feature", feature.value);
    if (q.value.trim()) p.set("q", q.value.trim());
    history.replaceState(history.state, "", location.pathname + (p.size ? `?${p}` : ""));
  };

  q.addEventListener("input", changed);
  board.addEventListener("change", changed);
  feature.addEventListener("change", changed);
  for (const c of chips) c.addEventListener("click", () => { type = c.dataset.type!; changed(); });
  clear.addEventListener("click", () => { set(new URLSearchParams()); changed(); q.focus(); });

  // A linked part must not be hidden by a filter.
  const showLinked = () => {
    const card = cards.find((c) => c.el.id === decodeURIComponent(location.hash.slice(1)));
    if (!card) return;
    const more = card.el.querySelector<HTMLDetailsElement>("details.prmore");
    if (more) more.open = true;
    if (card.el.hidden) set(new URLSearchParams());
    card.el.scrollIntoView();
  };
  set(new URLSearchParams(location.search));
  showLinked();
  addEventListener("hashchange", showLinked);
}
