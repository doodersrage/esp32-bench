// The "Extra openings" list in the part maker. The list itself is one text value in
// a hidden field (src/lib/print/openings.ts), so it goes into the address with the
// other settings; this draws a row of fields for each opening and writes it back.
import { MAX_OPENINGS, fitOpening, formatOpenings, meetsBoard, parseOpenings, startAt, type CaseShell, type Opening, type Side } from "../lib/print/openings";

export class OpeningsList {
  private list: Opening[] = [];
  private rows: HTMLElement;
  private field: HTMLInputElement;
  private add: HTMLButtonElement;

  /** `shell` gives the case as it is now; `changed` rebuilds it; `look` turns the view to a side. */
  constructor(
    private box: HTMLElement,
    private shell: () => CaseShell | undefined,
    changed: () => void,
    look: (side: Side) => void,
  ) {
    this.rows = box.querySelector("[data-op-rows]")!;
    this.field = box.querySelector("input[name=openings]")!;
    this.add = box.querySelector("[data-op-add]")!;
    const save = () => {
      this.field.value = formatOpenings(this.list);
      changed();
    };
    this.add.addEventListener("click", () => {
      const c = this.shell();
      if (!c || this.list.length >= MAX_OPENINGS) return;
      const side: Side = this.list.at(-1)?.side ?? "left";
      const size = { side, round: true, w: 8, h: 8 };
      this.list.push({ ...size, ...startAt(c, size) });
      save();
      this.draw();
      look(side);
      this.rows.lastElementChild?.querySelector<HTMLElement>("[data-op=side]")?.focus();
    });
    this.rows.addEventListener("click", (e) => {
      if (!(e.target as HTMLElement).closest("[data-op-remove]")) return;
      this.list.splice(this.index(e), 1);
      save();
      this.draw();
      this.add.focus();
    });
    // The form's own listeners would rebuild from the old value first, so this handles its fields alone.
    const edit = (e: Event) => {
      const el = e.target as HTMLInputElement | HTMLSelectElement;
      const o = this.list[this.index(e)];
      const what = el.dataset.op;
      if (!o || !what) return;
      e.stopPropagation();
      if (what === "side") {
        if (e.type !== "change") return;
        o.side = el.value as Side;
        const c = this.shell();
        if (c) Object.assign(o, startAt(c, o));
        look(o.side);
      } else if (what === "shape") {
        if (e.type !== "change") return;
        o.round = el.value === "o";
      } else {
        const n = Number(el.value);
        if (el.value === "" || !Number.isFinite(n)) return;
        o[what as "across" | "up" | "w" | "h"] = n;
      }
      save();
      if (what === "side" || what === "shape") this.fill();
      else this.notes();
    };
    this.rows.addEventListener("input", edit);
    this.rows.addEventListener("change", edit);
    this.rows.addEventListener("focusin", (e) => {
      const o = this.list[this.index(e)];
      const from = (e as FocusEvent).relatedTarget as Node | null;
      if (o && !(e.target as HTMLElement).closest("[data-op-row]")!.contains(from)) look(o.side);
    });
  }

  /** Read the hidden field again: after a link, a reset or another part. */
  load(): void {
    this.list = parseOpenings(this.field.value);
    this.draw();
  }

  private index(e: Event): number {
    return [...this.rows.children].indexOf((e.target as HTMLElement).closest("[data-op-row]")!);
  }

  private draw(): void {
    const row = this.box.querySelector<HTMLTemplateElement>("template")!;
    this.rows.replaceChildren(...this.list.map(() => row.content.cloneNode(true)));
    this.fill();
  }

  private fill(): void {
    this.list.forEach((o, i) => {
      const row = this.rows.children[i] as HTMLElement;
      const flat = o.side === "lid" || o.side === "floor";
      row.querySelector("[data-op-n]")!.textContent = String(i + 1);
      const set = (k: string, v: string | number) => ((row.querySelector(`[data-op=${k}]`) as HTMLInputElement).value = String(v));
      set("side", o.side);
      set("shape", o.round ? "o" : "r");
      for (const k of ["across", "up", "w", "h"] as const) set(k, o[k]);
      for (const el of row.querySelectorAll<HTMLElement>("[data-on]")) el.hidden = !el.dataset.on!.split(" ").includes(flat ? "flat" : "wall") && !el.dataset.on!.split(" ").includes(o.round ? "round" : "rect");
    });
    this.notes();
  }

  /** Say so when an opening does not fit where it was put, or meets the board. Also after the case changes size. */
  notes(): void {
    const c = this.shell();
    this.list.forEach((o, i) => {
      const show = (what: string, on: boolean) => ((this.rows.children[i].querySelector(`[data-op-${what}]`) as HTMLElement).hidden = !on);
      const meets = c && meetsBoard(c, o);
      show("moved", Boolean(c && fitOpening(c, o).moved));
      show("board", meets === "board");
      show("rest", meets === "rest");
    });
    this.add.disabled = this.list.length >= MAX_OPENINGS;
  }
}
